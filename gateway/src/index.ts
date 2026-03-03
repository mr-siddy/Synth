import { GATEWAY_PORT } from './config.js';
import { initDatabase } from './db.js';
import { startApi } from './api.js';

async function main(): Promise<void> {
  console.log(`Gateway starting on port ${GATEWAY_PORT}...`);
  initDatabase();
  startApi();
  console.log('Gateway ready');
}

main().catch((err) => {
  console.error('Failed to start Gateway:', err);
  process.exit(1);
});
