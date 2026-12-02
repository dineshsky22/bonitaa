// Vercel serverless entry: every /api/* request is rewritten here (see vercel.json)
// and handled by the same Express app used for local runs.
import { app, init } from '../server/src/app.js';

export default async function handler(req, res) {
  try {
    await init();
  } catch (e) {
    console.error(e);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ error: `Server is not set up: ${e.message}` }));
  }
  return app(req, res);
}
