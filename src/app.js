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
