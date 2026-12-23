import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { config } from './config.js';
import { AppError } from './lib/errors.js';
import { customer } from './routes/customer.js';
import { staff } from './routes/staff.js';

export const app = express();
app.set('trust proxy', config.trustProxy);
app.use(helmet());
app.use(cors({ origin: config.origins }));
app.use(express.json({ limit: '100kb' }));
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

app.get('/', (req, res) =>
  res
    .type('html')
    .send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Swarna Sanchay API</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center;
    font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
    background: #fdf4ec; color: #7a1540; }
  .card { text-align: center; padding: 2.5rem 3rem; background: #fff;
    border-radius: 20px; box-shadow: 0 10px 30px rgba(122,21,64,.08); }
  .dot { display: inline-block; width: 11px; height: 11px; border-radius: 50%;
    background: #1aa260; margin-right: 8px; vertical-align: middle; }
  h1 { margin: 0 0 .25rem; font-size: 1.6rem; }
  p { margin: .35rem 0; color: #9a5c74; }
  code { background: #fdf4ec; padding: 2px 7px; border-radius: 6px; color: #7a1540; }
</style>
</head>
<body>
  <div class="card">
    <h1><span class="dot"></span>Swarna Sanchay API is running</h1>
    <p>The backend is live and healthy.</p>
    <p>Health check: <code>/api/health</code></p>
  </div>
</body>
</html>`)
);

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/staff', staff);
app.use('/api', customer);

app.use((req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof AppError) return res.status(err.status).json({ error: err.message });
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Files must be under 10 MB.' : 'Upload failed.' });
  }
  if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'That request couldn’t be read.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

// The Express app is a (req, res) handler, so it works directly as a Vercel
// serverless function entrypoint as well. Exporting it as default keeps this
// module valid whether Vercel invokes it or api/index.js.
export default app;
