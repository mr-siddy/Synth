import { GATEWAY_PORT } from './config.js';
import { initDatabase, getUserByTelegramId, getUserById } from './db.js';
import { startApi } from './api.js';
import { startBot, setOnMessageCallback, sendTelegramMessage } from './bot.js';
import { forwardToContainer, initRouter } from './router.js';
import { cleanupStaleContainers } from './containers.js';
import { UserQueue } from './user-queue.js';

async function main(): Promise<void> {
  console.log(`Gateway starting on port ${GATEWAY_PORT}...`);
  cleanupStaleContainers();
  initDatabase();

  // Create UserQueue with output callback that sends to Telegram
  const userQueue = new UserQueue(async (userId, output) => {
    const user = getUserById(userId);
    if (!user?.telegram_user_id) return;

    if (output.status === 'error' && output.error) {
      await sendTelegramMessage(user.telegram_user_id, `Sorry, something went wrong: ${output.error}`);
    } else if (output.result) {
      await sendTelegramMessage(user.telegram_user_id, output.result);
    }
  });

  initRouter(userQueue);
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
