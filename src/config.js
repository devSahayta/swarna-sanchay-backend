import 'dotenv/config';

const need = (name) => {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`${name} is not set. See server/.env.example.`);
  return v;
};

const production = process.env.NODE_ENV === 'production';
const otpDelivery = process.env.OTP_DELIVERY || (production ? 'whatsapp' : 'console');
if (!['console', 'whatsapp'].includes(otpDelivery)) throw new Error('OTP_DELIVERY must be console or whatsapp.');
if (production && otpDelivery === 'console') throw new Error('OTP_DELIVERY=console is not allowed in production.');

const secret = need('APP_SECRET');
if (secret.length < 32) throw new Error('APP_SECRET must be at least 32 characters.');

export const config = {
  production,
  port: Number(process.env.PORT) || 4000,
  origins: (process.env.WEB_ORIGIN || 'http://localhost:5173').split(',').map((s) => s.trim()),
  trustProxy: Number(process.env.TRUST_PROXY) || 0,
  supabaseUrl: need('SUPABASE_URL'),
  supabaseKey: need('SUPABASE_SECRET_KEY'),
  secret,
  otpDelivery,
  otpLength: 6,
  otpTtlSeconds: 300,
  samvaadik:
    otpDelivery === 'whatsapp'
      ? {
          baseUrl: need('SAMVAADIK_BASE_URL').replace(/\/+$/, ''),
          apiKey: need('SAMVAADIK_API_KEY'),
          template: need('SAMVAADIK_OTP_TEMPLATE'),
          language: process.env.SAMVAADIK_OTP_LANGUAGE || 'en_US',
        }
      : null,
};
