// Vercel serverless entry point.
// The Express app is a (req, res) handler, so Vercel can invoke it directly.
// All requests are routed here via vercel.json rewrites; Express handles the
// original path (e.g. /api/health, /api/staff/...).
import { app } from '../src/app.js';

export default app;
