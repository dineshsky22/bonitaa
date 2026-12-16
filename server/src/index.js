import fs from 'node:fs';
import { app, init, dist } from './app.js';
import { startCallAi } from './services/callai.js';

const PORT = Number(process.env.PORT) || 4000;

await init();
await startCallAi();
app.listen(PORT, () => {
  console.log(`\n  Bonitaa CRM API running on http://localhost:${PORT}`);
  if (fs.existsSync(dist)) console.log(`  Open the app at http://localhost:${PORT}\n`);
});
