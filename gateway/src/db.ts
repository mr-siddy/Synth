import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.join(__dirname, '..', 'data', 'gateway.db');

let db: Database.Database;

export function initDatabase(): void {
  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      google_access_token TEXT,
      google_refresh_token TEXT,
      messenger TEXT,
      telegram_user_id TEXT,
      container_id TEXT,
      container_port INTEGER,
      status TEXT NOT NULL DEFAULT 'onboarding',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS link_tokens (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0
    );
  `);
}

export interface UserRow {
  id: string;
  email: string;
  google_access_token: string | null;
  google_refresh_token: string | null;
  messenger: string | null;
  telegram_user_id: string | null;
  container_id: string | null;
  container_port: number | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export function createUser(id: string, email: string): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO users (id, email, status, created_at, updated_at) VALUES (?, ?, 'onboarding', ?, ?)`
  ).run(id, email, now, now);
}

export function getUserById(id: string): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
}

export function getUserByEmail(email: string): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
}

export function getUserByTelegramId(telegramUserId: string): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE telegram_user_id = ?').get(telegramUserId) as UserRow | undefined;
}

export function updateUser(id: string, fields: Partial<Omit<UserRow, 'id' | 'created_at'>>): void {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, value] of Object.entries(fields)) {
    sets.push(`${key} = ?`);
    values.push(value);
  }
  sets.push('updated_at = ?');
  values.push(new Date().toISOString());
  values.push(id);
  db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...values);
}

export function deleteUser(id: string): void {
  db.prepare('DELETE FROM link_tokens WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
}

export function createLinkToken(token: string, userId: string, expiresAt: string): void {
  db.prepare(
    'INSERT INTO link_tokens (token, user_id, expires_at) VALUES (?, ?, ?)'
  ).run(token, userId, expiresAt);
}

export function consumeLinkToken(token: string): UserRow | undefined {
  const row = db.prepare(
    `SELECT lt.user_id, lt.used, lt.expires_at FROM link_tokens lt WHERE lt.token = ?`
  ).get(token) as { user_id: string; used: number; expires_at: string } | undefined;

  if (!row) return undefined;
  if (row.used) return undefined;
  if (new Date(row.expires_at) < new Date()) return undefined;

  db.prepare('UPDATE link_tokens SET used = 1 WHERE token = ?').run(token);
  return getUserById(row.user_id);
}

export function getNextAvailablePort(startPort: number): number {
  const row = db.prepare(
    'SELECT MAX(container_port) as max_port FROM users WHERE container_port IS NOT NULL'
  ).get() as { max_port: number | null };
  return row.max_port ? row.max_port + 1 : startPort;
}
