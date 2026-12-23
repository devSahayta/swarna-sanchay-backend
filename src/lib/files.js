import crypto from 'node:crypto';
import multer from 'multer';
import { db } from './db.js';
import { AppError, unwrap } from './errors.js';

const BUCKET = 'documents';
const LINK_SECONDS = 3600;
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

export const receiveFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
}).single('file');

/** Reads the type from the file's own bytes; the name and type the browser sends can't be trusted. */
export function sniff(buf) {
  if (buf.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

export async function signedLink(upload) {
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(upload.path, LINK_SECONDS);
  if (error) throw new Error(`Storage error: ${error.message}`);
  return { id: upload.id, url: data.signedUrl, pdf: upload.mime === 'application/pdf' };
}

export async function saveUpload(mobile, kind, file) {
  if (!file) throw new AppError('Choose a file to upload.');
  const mime = sniff(file.buffer);
  if (!mime || (mime === 'application/pdf' && kind !== 'id')) {
    throw new AppError(kind === 'id' ? 'Upload a JPG, PNG, WebP or PDF file.' : 'Upload a JPG, PNG or WebP photo.');
  }
  const since = new Date(Date.now() - 864e5).toISOString();
  const { count, error: countError } = await db
    .from('uploads').select('id', { count: 'exact', head: true }).eq('owner_mobile', mobile).gt('created_at', since);
  if (countError) throw new Error(`Database error: ${countError.message}`);
  if (count >= 20) throw new AppError('Too many uploads today. Try again tomorrow.', 429);

  const path = `${kind}/${crypto.randomUUID()}.${EXT[mime]}`;
  const { error } = await db.storage.from(BUCKET).upload(path, file.buffer, { contentType: mime });
  if (error) throw new Error(`Storage error: ${error.message}`);
  const row = unwrap(await db.from('uploads').insert({ owner_mobile: mobile, kind, path, mime }).select().single());
  return signedLink(row);
}

/** Makes sure an upload id sent by a customer is their own file, of the right kind. */
export async function assertOwnUpload(id, mobile, kind, message) {
  const row = unwrap(await db.from('uploads').select('id').eq('id', id).eq('owner_mobile', mobile).eq('kind', kind).maybeSingle());
  if (!row) throw new AppError(message);
}
