import crypto from 'node:crypto';
import { promisify } from 'node:util';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { AppError, unwrap } from './errors.js';
import { db, getMember } from './db.js';

const scrypt = promisify(crypto.scrypt);
const LIFETIME = { join: '2h', customer: '7d', staff: '12h' };

export const newOtp = () => String(crypto.randomInt(10 ** config.otpLength)).padStart(config.otpLength, '0');
export const hashOtp = (mobile, purpose, code) =>
  crypto.createHmac('sha256', config.secret).update(`${purpose}:${mobile}:${code}`).digest('hex');

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}
export async function checkPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  return crypto.timingSafeEqual(await scrypt(password, Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}

/** kind is join (mobile verified, no membership yet), customer or staff. */
export const issueToken = (kind, subject) =>
  jwt.sign({}, config.secret, { audience: kind, subject, expiresIn: LIFETIME[kind], algorithm: 'HS256' });

function readToken(req, audience) {
  const token = /^Bearer (.+)$/.exec(req.get('authorization') || '')?.[1];
  if (!token) return null;
  try {
    return jwt.verify(token, config.secret, { audience, algorithms: ['HS256'] });
  } catch {
    return null;
  }
}

export function requireJoin(req, res, next) {
  const t = readToken(req, 'join');
  if (!t) throw new AppError('Verify your mobile number again to continue.', 401);
  req.mobile = t.sub;
  next();
}

export async function requireCustomer(req, res, next) {
  const t = readToken(req, 'customer');
  const member = t && (await getMember(t.sub));
  if (!member) throw new AppError('Please open your passbook again with an OTP.', 401);
  req.member = member;
  req.mobile = member.mobile;
  next();
}

export async function requireJoinOrCustomer(req, res, next) {
  return readToken(req, 'join') ? requireJoin(req, res, next) : requireCustomer(req, res, next);
}

// The account is read on every request, so switching a staff member off works at once.
export async function requireStaff(req, res, next) {
  const t = readToken(req, 'staff');
  const staff = t && unwrap(await db.from('staff').select('id, name, role, active').eq('id', t.sub).maybeSingle());
  if (!staff?.active) throw new AppError('Please log in again.', 401);
  req.staff = staff;
  next();
}
