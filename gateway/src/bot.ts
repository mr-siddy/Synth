import { Bot } from 'grammy';
import { TELEGRAM_BOT_TOKEN } from './config.js';
import { consumeLinkToken, getUserByTelegramId, updateUser } from './db.js';

type OnLinked = (userId: string, telegramUserId: string) => void | Promise<void>;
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

    const firstName = ctx.from?.first_name || 'there';

    await ctx.reply(`Hey ${firstName}! I'm Synth, your personal assistant.`);
    await new Promise(r => setTimeout(r, 1000));
    await ctx.reply(
      `I'd love to get to know what you're building so I can actually be useful. ` +
      `Drop me your website or company URL and I'll take a look!`
    );

    if (onLinkedCallback) {
      await onLinkedCallback(user.id, telegramUserId);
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

  // Catch middleware errors so they don't crash the process
  bot.catch((err) => {
    console.error('Telegram bot middleware error:', err.message || err);
  });

  // Wait for bot.init() to verify the token is valid
  await bot.init();

  // bot.start() runs long-polling and never resolves — fire and forget.
  // Catch polling errors (e.g. 409 conflict from duplicate instances)
  // so they log instead of crashing the process.
  bot.start({
    onStart: () => console.log('Telegram bot started (@SynthAssistBot)'),
  }).catch((err) => {
    console.error('Telegram bot polling error:', err.message || err);
    console.error('Bot polling stopped — will not receive messages until restart');
  });

  return bot;
}

export async function sendTelegramMessage(telegramUserId: string, text: string): Promise<void> {
  await bot.api.sendMessage(parseInt(telegramUserId), text);
}

export function stopBot(): void {
  bot?.stop();
}
