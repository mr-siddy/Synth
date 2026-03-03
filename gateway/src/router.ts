import { getUserById, type UserRow } from './db.js';
import { sendTelegramMessage } from './bot.js';

export async function forwardToContainer(user: UserRow, text: string): Promise<void> {
  if (!user.container_port) {
    console.warn(`No container for user ${user.id}, dropping message`);
    return;
  }

  const url = `http://localhost:${user.container_port}/api/inbound`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `tg:${user.telegram_user_id}`,
        text,
        timestamp: new Date().toISOString(),
      }),
    });
    if (!res.ok) {
      console.error(`Container returned ${res.status} for user ${user.id}`);
    }
  } catch (err) {
    console.error(`Failed to forward to container for user ${user.id}:`, err);
  }
}

export async function forwardToTelegram(userId: string, text: string): Promise<void> {
  const user = getUserById(userId);
  if (!user || !user.telegram_user_id) {
    console.warn(`No Telegram user for ${userId}, dropping outbound message`);
    return;
  }
  await sendTelegramMessage(user.telegram_user_id, text);
}
