import { type UserRow } from './db.js';
import { sendTelegramMessage } from './bot.js';
import { UserQueue } from './user-queue.js';

let userQueue: UserQueue | null = null;

export function initRouter(queue: UserQueue): void {
  userQueue = queue;
}

export async function forwardToContainer(user: UserRow, text: string): Promise<void> {
  if (user.status !== 'active') {
    console.warn(`User ${user.id.slice(0, 8)} not active (status: ${user.status}), dropping message`);
    return;
  }

  if (!userQueue) {
    console.error('Router not initialized — UserQueue is null');
    return;
  }

  console.log(`Forwarding message from user ${user.id.slice(0, 8)} to agent container`);

  // Send typing indicator only for new containers (cold start)
  if (!userQueue.isActive(user.id)) {
    await sendTelegramMessage(user.telegram_user_id!, '...');
  }

  userQueue.sendMessage(user.id, text);
}

export async function forwardToTelegram(userId: string, text: string): Promise<void> {
  const { getUserById } = await import('./db.js');
  const user = getUserById(userId);
  if (!user || !user.telegram_user_id) {
    console.warn(`No Telegram user for ${userId}, dropping outbound message`);
    return;
  }
  await sendTelegramMessage(user.telegram_user_id, text);
}
