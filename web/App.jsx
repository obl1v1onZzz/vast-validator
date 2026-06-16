import React, { useEffect, useMemo, useState } from 'react';

const SAMPLE = `<VAST version="3.0">
  <Ad id="20001">
    <InLine>
      <AdSystem>iabtechlab</AdSystem>
      <AdTitle>VAST example</AdTitle>
      <Impression>http://example.com/impression</Impression>
      <Creatives>
        <Creative>
          <Linear>
            <Duration>00:00:16</Duration>
            <MediaFiles>
              <MediaFile delivery="progressive" type="video/mp4" width="640" height="360">
                <![CDATA[https://example.com/ad.mp4]]>
              </MediaFile>
            </MediaFiles>
          </Linear>
        </Creative>
      </Creatives>
    </InLine>
  </Ad>
</VAST>`;

export default function App() {
  const [mode, setMode] = useState('text'); // 'text' | 'url'
  const [xml, setXml] = useState(SAMPLE);
  const [url, setUrl] = useState('');
  const [schemas, setSchemas] = useState([]);
  const [schema, setSchema] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [hoverLine, setHoverLine] = useState(null);

  useEffect(() => {
    fetch('/api/schemas')
      .then((r) => r.json())
      .then((d) => {
        const list = d.schemas || [];
        setSchemas(list);
        if (list.length) {
          const def = list.find((s) => /vast[_-]?3/i.test(s.file)) ?? list[0];
          setSchema(def.file);
        }
      })
      .catch(() => setSchemas([]));
  }, []);

  // line -> [errors] for in-preview annotations
  const errorsByLine = useMemo(() => {
    const m = new Map();
    result?.errors?.forEach((e) => {
      if (e.line == null) return;
      if (!m.has(e.line)) m.set(e.line, []);
      m.get(e.line).push(e);
    });
    return m;
  }, [result]);

  async function validate() {
    setLoading(true);
    setError(null);
    setResult(null);
    setHoverLine(null);
    try {
      const body = mode === 'url' ? { url, schema } : { xml, schema };
      const r = await fetch('/api/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok) setError(d.error || 'Ошибка валидации');
      else {
        setResult(d);
        if (d.xml && mode === 'url') setXml(d.xml);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  const lines = (result?.xml ?? xml).split('\n');

  return (
    <div className="app">
      <header className="head">
        <span className="title">VAST VALIDATOR</span>
        <span className="rule">XSD · IAB · libxml2</span>
      </header>

      <div className="cols">
        {/* ───────── INPUT ───────── */}
        <section className="panel">
          <div className="bar">═[ INPUT ]═</div>
          <div className="body">
            <div className="toolbar">
              <div className="seg">
                <button className={mode === 'text' ? 'on' : ''} onClick={() => setMode('text')}>
                  Текст
                </button>
                <button className={mode === 'url' ? 'on' : ''} onClick={() => setMode('url')}>
                  Ссылка
                </button>
              </div>
              <label className="schema">
                схема:
                <select value={schema} onChange={(e) => setSchema(e.target.value)}>
                  {schemas.length === 0 && <option value="">—</option>}
                  {schemas.map((s) => (
                    <option key={s.file} value={s.file}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {mode === 'url' ? (
              <input
                className="url"
                type="url"
                placeholder="https://ssp.example/vast?id=…"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && url && validate()}
              />
            ) : (
              <textarea
                className="xml"
                spellCheck={false}
                value={xml}
                onChange={(e) => setXml(e.target.value)}
                placeholder="Вставьте VAST XML…"
              />
            )}

            <button className="run" onClick={validate} disabled={loading || (mode === 'url' && !url)}>
              {loading ? '· проверяю ·' : '[ ПРОВЕРИТЬ ]'}
            </button>
          </div>
        </section>

        {/* ───────── OUTPUT (errors) ───────── */}
        <section className="panel">
          <div className="bar">═[ OUTPUT ]═</div>
          <div className="body">
            {error && <div className="banner err">!! {error}</div>}
            {!result && !error && <div className="placeholder">// результат появится здесь</div>}

            {result?.noAd && (
              <div className="banner warn">
                ⚠ НЕТ РЕКЛАМЫ — сервер вернул пустой ответ (HTTP {result.status})
                {result.fetchedFrom && <div className="from">{result.fetchedFrom}</div>}
              </div>
            )}

            {result && !result.noAd && (
              <>
                <div className={`status ${result.valid ? 'ok' : 'bad'}`}>
                  {result.valid ? <strong>* VALID *</strong> : <strong>! INVALID !</strong>}
                  <span>
                    {result.valid
                      ? `соответствует ${result.schema?.label}`
                      : `${result.errors.length} ${plural(result.errors.length, 'ошибка', 'ошибки', 'ошибок')} · ${result.schema?.label}`}
                  </span>
                  {result.fetchedFrom && <span className="from">{result.fetchedFrom}</span>}
                </div>

                {!result.valid && (
                  <ol className="errs">
                    {result.errors.map((e, i) => (
                      <li
                        key={i}
                        className={`kind-${e.kind || 'schema'} ${e.line === hoverLine ? 'active' : ''}`}
                        onMouseEnter={() => setHoverLine(e.line ?? null)}
                        onMouseLeave={() => setHoverLine(null)}
                      >
                        <a href={`#L${e.line}`} className="ln">
                          {e.line != null ? `L${e.line}` : '—'}
                        </a>
                        <span className={`tag ${e.kind || 'schema'}`}>{kindLabel(e.kind)}</span>
                        <span className="msg">{cleanMsg(e.message)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </>
            )}
          </div>
        </section>
      </div>

      {/* ───────── PREVIEW (full width strip) ───────── */}
      {result && !result.noAd && (
        <section className="panel preview">
          <div className="bar">═[ PREVIEW ]═</div>
          <div className="body">
            <div className="code">
              {lines.map((ln, i) => {
                const n = i + 1;
                const errs = errorsByLine.get(n);
                const indent = (ln.match(/^\s*/) || [''])[0].length;
                return (
                  <React.Fragment key={n}>
                    <div
                      id={`L${n}`}
                      className={`row ${errs ? 'hl' : ''} ${n === hoverLine ? 'cur' : ''}`}
                      onMouseEnter={() => errs && setHoverLine(n)}
                      onMouseLeave={() => errs && setHoverLine(null)}
                    >
                      <span className="gutter">
                        <span className="mark">{errs ? '▮' : ' '}</span>
                        {n}
                      </span>
                      <code>{ln || ' '}</code>
                    </div>
                    {errs &&
                      errs.map((e, j) => (
                        <div key={`a${j}`} className={`anno ${e.kind || 'schema'}`}>
                          <span className="gutter" />
                          <code>
                            {' '.repeat(indent)}
                            <span className="caret">^^^</span> [{kindLabel(e.kind)}] {cleanMsg(e.message)}
                          </code>
                        </div>
                      ))}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        </section>
      )}

      <footer className="foot">two-pass: strict + relaxed │ схемы из ./schemas</footer>
    </div>
  );
}

function kindLabel(kind) {
  if (kind === 'order') return 'порядок';
  if (kind === 'fatal') return 'parse';
  return 'схема';
}

function cleanMsg(m) {
  return (m || '')
    .replace(/^[^:]*\.xml:\d+:?\s*/, '')
    .replace(/Schemas validity error\s*:\s*/i, '')
    // collapse giant unbreakable tokens (long URLs) to keep the layout intact
    .replace(/\S{100,}/g, (t) => `${t.slice(0, 60)}…${t.slice(-12)}`)
    .trim();
}

function plural(n, one, few, many) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}
