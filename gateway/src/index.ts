import { GATEWAY_PORT } from './config.js';
import { initDatabase, getUserByTelegramId } from './db.js';
import { startApi } from './api.js';
import { startBot, setOnMessageCallback } from './bot.js';
import { forwardToContainer } from './router.js';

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

  // Wire Telegram message forwarding
  setOnMessageCallback((_userId, telegramUserId, text) => {
    const user = getUserByTelegramId(telegramUserId);
    if (user) {
      forwardToContainer(user, text).catch((err) => {
        console.error('Failed to forward message:', err);
      });
    }
  });

  console.log('Gateway ready');
}

main().catch((err) => {
  console.error('Failed to start Gateway:', err);
  process.exit(1);
});
