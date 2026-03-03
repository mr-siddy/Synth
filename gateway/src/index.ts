import { GATEWAY_PORT } from './config.js';

async function main(): Promise<void> {
  console.log(`Gateway starting on port ${GATEWAY_PORT}...`);
  // TODO: initialize db, api, bot, container manager
  console.log('Gateway ready');
}

main().catch((err) => {
  console.error('Failed to start Gateway:', err);
  process.exit(1);
});
