// Values the unit tests need so that config.js loads. Nothing connects to them.
process.env.APP_SECRET ||= 'test-secret-that-is-long-enough-123456';
process.env.SUPABASE_URL ||= 'http://127.0.0.1:1';
process.env.SUPABASE_SECRET_KEY ||= 'test';
