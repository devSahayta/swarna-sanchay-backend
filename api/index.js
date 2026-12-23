// Vercel serverless entry point.
// Wrap the Express app in a locally-defined handler so the default export is
// unambiguously a function. All requests are routed here via vercel.json
// rewrites; Express handles the original path (e.g. /api/health, /api/staff/...).
import { app } from '../src/app.js';

export default function handler(req, res) {
  return app(req, res);
}
