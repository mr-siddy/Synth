import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.join(__dirname, '..', '.env');

if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf-8').split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

export const GATEWAY_PORT = parseInt(process.env.GATEWAY_PORT || '4000', 10);
export const FRONTEND_PORT = parseInt(process.env.FRONTEND_PORT || '5174', 10);
export const FRONTEND_ORIGIN = `http://localhost:${FRONTEND_PORT}`;

export const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
export const NANOCLAW_IMAGE = process.env.NANOCLAW_IMAGE || 'nanoclaw:latest';

export const FRONTEND_BASE_PATH = process.env.FRONTEND_BASE_PATH || '';

export const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
export const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';

export const LINK_TOKEN_EXPIRY_MINUTES = 10;
export const CONTAINER_PORT_START = 3100;
export const HEALTH_CHECK_INTERVAL_MS = 30_000;
export const CONTAINER_TIMEOUT_MS = parseInt(process.env.CONTAINER_TIMEOUT_MS || '300000', 10);
export const CONTAINER_IDLE_TIMEOUT_MS = parseInt(process.env.CONTAINER_IDLE_TIMEOUT_MS || '1800000', 10);
