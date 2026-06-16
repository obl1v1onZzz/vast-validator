import express from 'express';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { listSchemas, runValidate } from './lib/vast.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMAS_DIR = join(__dirname, 'schemas');
const PORT = process.env.PORT || 3001;
const isProd = process.env.NODE_ENV === 'production';

const app = express();
app.use(express.json({ limit: '8mb' }));

app.get('/api/schemas', async (_req, res) => {
  res.json({ schemas: await listSchemas(SCHEMAS_DIR) });
});

app.post('/api/validate', async (req, res) => {
  const { xml, url, schema } = req.body ?? {};
  const { status, body } = await runValidate({ xml, url, schema, schemasDir: SCHEMAS_DIR });
  res.status(status).json(body);
});

if (isProd) {
  const dist = join(__dirname, 'dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(join(dist, 'index.html')));
}

app.listen(PORT, () => console.log(`VAST validator API on http://localhost:${PORT}`));
