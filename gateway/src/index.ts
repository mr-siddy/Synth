import { GATEWAY_PORT } from './config.js';
import { initDatabase } from './db.js';
import { startApi } from './api.js';
import { startBot } from './bot.js';

async function main(): Promise<void> {
  console.log(`Gateway starting on port ${GATEWAY_PORT}...`);
  initDatabase();
  startApi();

  try {
    await startBot();
  } catch (err) {
    console.warn('Telegram bot failed to start:', err);
    console.warn('Telegram onboarding will not be available');
  }

  console.log('Gateway ready');
}

main().catch((err) => {
  console.error('Failed to start Gateway:', err);
  process.exit(1);
});
