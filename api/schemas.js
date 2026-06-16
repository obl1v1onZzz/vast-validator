import { join } from 'node:path';
import { listSchemas } from '../lib/vast.js';

const SCHEMAS_DIR = join(process.cwd(), 'schemas');

export default async function handler(_req, res) {
  res.status(200).json({ schemas: await listSchemas(SCHEMAS_DIR) });
}
