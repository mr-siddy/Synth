import { Bot } from 'grammy';
import { TELEGRAM_BOT_TOKEN } from './config.js';
import { consumeLinkToken, getUserByTelegramId, updateUser } from './db.js';

type OnLinked = (userId: string, telegramUserId: string) => void;
type OnTelegramMessage = (userId: string, telegramUserId: string, text: string) => void;

let onLinkedCallback: OnLinked | undefined;
let onMessageCallback: OnTelegramMessage | undefined;

export function setOnLinkedCallback(cb: OnLinked): void {
  onLinkedCallback = cb;
}

export function setOnMessageCallback(cb: OnTelegramMessage): void {
  onMessageCallback = cb;
}

let bot: Bot;

export async function startBot(): Promise<Bot> {
  if (!TELEGRAM_BOT_TOKEN) {
    throw new Error('TELEGRAM_BOT_TOKEN not set');
  }

  bot = new Bot(TELEGRAM_BOT_TOKEN);

  bot.command('start', async (ctx) => {
    const payload = ctx.match;
    if (!payload) {
      await ctx.reply('Welcome! Visit nanoclaw.com to get started.');
      return;
    }

    const user = consumeLinkToken(payload);
    if (!user) {
      await ctx.reply('This link has expired or is invalid. Please try again from the setup page.');
      return;
    }

    const telegramUserId = ctx.from?.id?.toString();
    if (!telegramUserId) {
      await ctx.reply('Could not identify your Telegram account. Please try again.');
      return;
    }

    updateUser(user.id, { telegram_user_id: telegramUserId });
    await ctx.reply("Connected! Setting up your assistant — you'll hear from me in a moment.");

    if (onLinkedCallback) {
      onLinkedCallback(user.id, telegramUserId);
    }
  });

  bot.on('message:text', async (ctx) => {
    const telegramUserId = ctx.from?.id?.toString();
    if (!telegramUserId) return;

    const user = getUserByTelegramId(telegramUserId);
    if (!user) {
      await ctx.reply('Your assistant is not set up yet. Visit nanoclaw.com to get started.');
      return;
    }

    if (user.status === 'paused') {
      await ctx.reply('Your assistant is currently paused.');
      return;
    }

    if (onMessageCallback) {
      onMessageCallback(user.id, telegramUserId, ctx.message.text);
    }
  });

  await bot.start();
  console.log('Telegram bot started (@SynthBot)');
  return bot;
}

export async function sendTelegramMessage(telegramUserId: string, text: string): Promise<void> {
  await bot.api.sendMessage(parseInt(telegramUserId), text);
}

export function stopBot(): void {
  bot?.stop();
}
