// Adds demo executives, leads and calls to the local database.
// Usage: npm run seed:demo   (demo users get the password demo123)
// On a deployed CRM use Team › Demo data instead.
import './env.js';
import { initDb } from './db.js';
import { initAuth } from './auth.js';
import { seedDemo } from './services/demo.js';

await initDb();
await initAuth();
try {
  const r = await seedDemo({ password: 'demo123' });
  console.log(`Demo data added: ${r.leads} leads. Logins (password demo123): ${[...r.executives, r.manager].join(', ')}`);
} catch (e) {
  console.log(e.message);
}
process.exit(0);
