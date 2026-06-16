import { readdir, readFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { validateXML } from 'xmllint-wasm';

/** Human label for a schema file: vast3.xsd -> "VAST 3.0" when possible. */
export function labelFor(file) {
  const m = /vast[_-]?(\d)(?:[._]?(\d))?/i.exec(file);
  if (m) return `VAST ${m[1]}.${m[2] ?? 0}`;
  return basename(file, '.xsd');
}

/** List *.xsd files in a directory as [{ file, label }]. */
export async function listSchemas(schemasDir) {
  let files = [];
  try {
    files = (await readdir(schemasDir)).filter((f) => f.toLowerCase().endsWith('.xsd'));
  } catch {
    /* schemas dir missing — return empty */
  }
  files.sort();
  return files.map((file) => ({ file, label: labelFor(file) }));
}

/** Pull a line number out of an xmllint error if loc is absent. */
export function lineFromMessage(msg) {
  const m = /:(\d+):/.exec(msg || '');
  return m ? Number(m[1]) : null;
}

/**
 * Pretty-print minified XML so each element gets its own line — otherwise a
 * single-line VAST means every error lands on "line 1" and the whole preview
 * lights up. Breaks only at tag↔tag boundaries (>< ), leaving text & CDATA
 * untouched, so it never alters schema validity.
 */
export function formatXml(xml) {
  const cdata = [];
  let s = xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, (m) => ` ${cdata.push(m) - 1} `);
  s = s.replace(/>\s+</g, '><').replace(/></g, '>\n<');
  let depth = 0;
  const out = [];
  for (let line of s.split('\n')) {
    line = line.trim();
    if (!line) continue;
    const isClose = /^<\//.test(line);
    const isDecl = /^<[?!]/.test(line);
    const selfClose = /\/>$/.test(line);
    const inlinePair = /^<([\w:.-]+)(\s[^>]*)?>.*<\/\1>$/.test(line); // <a>txt</a>
    if (isClose) depth = Math.max(0, depth - 1);
    out.push('  '.repeat(depth) + line);
    if (!isClose && !isDecl && !selfClose && !inlinePair && /^<[\w:.-]/.test(line)) depth++;
  }
  return out.join('\n').replace(/ (\d+) /g, (_, i) => cdata[+i]);
}

/** Format only when the document looks minified (one giant line). */
export function maybeFormat(xml) {
  const lines = xml.split('\n');
  const maxLen = lines.reduce((m, l) => Math.max(m, l.length), 0);
  if (lines.length >= 3 && maxLen <= 400) return xml; // already readable
  try {
    return formatXml(xml);
  } catch {
    return xml;
  }
}

/** Turn ordered <xs:sequence> into an unordered, unbounded <xs:choice>. */
export function relaxOrder(xsd) {
  return xsd
    .replaceAll('<xs:sequence>', '<xs:choice minOccurs="0" maxOccurs="unbounded">')
    .replaceAll('</xs:sequence>', '</xs:choice>');
}

/** Run one XSD pass, normalize errors to { line, message }. */
async function runValidation(xml, xsd) {
  const result = await validateXML({
    xml: [{ fileName: 'vast.xml', contents: xml }],
    schema: [xsd],
  });
  const errors = (result.errors || []).map((e) => ({
    line: e?.loc?.lineNumber ?? lineFromMessage(e?.rawMessage ?? e?.message ?? String(e)),
    message: (e?.message ?? e?.rawMessage ?? String(e)).trim(),
  }));
  return { valid: result.valid, errors };
}

const ORDER_RE = /not expected|Expected is one of|Missing child element|This element is not expected/i;

/** Merge strict + lenient error lists, dedupe, tag kind, sort by line. */
function mergeErrors(strict, lenient) {
  const byKey = new Map();
  const add = (e) => {
    const core = e.message.replace(/^[^:]*\.xml:\d+:?\s*/, '');
    const key = `${e.line ?? '?'}::${core}`;
    if (byKey.has(key)) return;
    byKey.set(key, { ...e, kind: ORDER_RE.test(e.message) ? 'order' : 'schema' });
  };
  strict.forEach(add);
  lenient.forEach(add);
  return [...byKey.values()].sort((a, b) => (a.line ?? 1e9) - (b.line ?? 1e9));
}

/**
 * Full request handling shared by the Express server and the Vercel function.
 * Returns { status, body } — caller just forwards it to the HTTP response.
 */
export async function runValidate({ xml, url, schema, schemasDir }) {
  // 1. Resolve the VAST source: inline text or fetched URL.
  let source = xml;
  let fetchedFrom = null;
  try {
    if (!source && url) {
      const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10000) });
      // 204 No Content (or 200 + empty body) is the ad server saying "no ad" — not an error.
      const body = r.status === 204 ? '' : await r.text();
      if (r.status === 204 || (r.ok && !body.trim())) {
        return { status: 200, body: { noAd: true, status: r.status, fetchedFrom: url } };
      }
      if (!r.ok) {
        const snippet = body.trim().slice(0, 300);
        console.error(`[fetch] ${url} -> HTTP ${r.status} ${r.statusText}${snippet ? `\n  body: ${snippet}` : ''}`);
        return {
          status: 400,
          body: { error: `HTTP ${r.status} ${r.statusText || ''}`.trim() + (snippet ? ` — ${snippet}` : '') },
        };
      }
      source = body;
      fetchedFrom = url;
    }
  } catch (e) {
    if (e.name === 'TimeoutError' || e.name === 'AbortError') {
      console.error(`[fetch] ${url} timed out (10s)`);
      return { status: 400, body: { error: 'Таймаут 10с: рекламный сервер не ответил.' } };
    }
    // Node's fetch throws "TypeError: fetch failed"; the real reason lives in e.cause.
    const cause = e.cause ?? {};
    const detail = [cause.code, cause.message].filter(Boolean).join(' ') || e.message;
    console.error(`[fetch] ${url} failed: ${e.message}`, e.cause ?? '');
    return { status: 400, body: { error: `Не удалось получить VAST: ${detail}` } };
  }
  if (!source || !source.trim()) {
    return { status: 400, body: { error: 'Пустой VAST: вставьте XML или укажите URL.' } };
  }

  // Pretty-print minified VAST so errors map to specific element lines, not "line 1".
  source = maybeFormat(source);

  // 2. Resolve schema.
  const schemas = await listSchemas(schemasDir);
  if (!schemas.length) return { status: 400, body: { error: `Нет схем в ${schemasDir}. Положите .xsd туда.` } };
  const chosen = schemas.find((s) => s.file === schema) ?? schemas[0];
  let xsd;
  try {
    xsd = await readFile(join(schemasDir, chosen.file), 'utf8');
  } catch (e) {
    return { status: 500, body: { error: `Не удалось прочитать схему ${chosen.file}: ${e.message}` } };
  }

  // 3. Validate against the XSD via libxml2 (wasm) — two passes:
  //   strict  — the real XSD: reports ordering & occurrence (cardinality);
  //   lenient — every <xs:sequence> relaxed to an unordered <xs:choice>, so a
  //             single ordering mistake no longer aborts the parse and we reach
  //             the element-content / attribute errors (Extension text, fileSize…).
  try {
    const lenientXsd = relaxOrder(xsd);
    const strict = await runValidation(source, xsd);
    const lenient = await runValidation(source, lenientXsd);
    const errors = mergeErrors(strict.errors, lenient.errors);
    return {
      status: 200,
      body: { valid: errors.length === 0, errors, schema: chosen, fetchedFrom, xml: source },
    };
  } catch (e) {
    // xmllint throws on malformed XML / broken schema — surface it as one error.
    return {
      status: 200,
      body: {
        valid: false,
        errors: [{ line: lineFromMessage(e.message), message: e.message, kind: 'fatal' }],
        schema: chosen,
        fetchedFrom,
        xml: source,
      },
    };
  }
}
