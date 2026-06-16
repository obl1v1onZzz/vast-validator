import { join } from 'node:path';
import { runValidate } from '../lib/vast.js';

const SCHEMAS_DIR = join(process.cwd(), 'schemas');

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'POST only' });
    return;
  }
  const { xml, url, schema } = req.body ?? {};
  const { status, body } = await runValidate({ xml, url, schema, schemasDir: SCHEMAS_DIR });
  res.status(status).json(body);
}
