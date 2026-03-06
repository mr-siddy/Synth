# SynthAGI X Bot Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add an automated X (Twitter) bot as a new channel in the gateway, generating tweets via NanoClaw containers and drip-posting them throughout the day.

**Architecture:** The X bot is a virtual user (`synthagi-x-bot`) in the gateway's user system. A scheduler spawns a NanoClaw container daily at 03:00 UTC to batch-generate 8 tweets, stores them in an SQLite queue, and a posting timer drip-posts them across 4 engagement windows using X API v2 with OAuth 1.0a signing.

**Tech Stack:** TypeScript, Express (existing gateway), better-sqlite3 (existing), Node.js crypto (OAuth 1.0a), X API v2

**Repo:** BaseThesis-Labs/proactive-agents (main branch)
**Design doc:** docs/plans/2026-03-07-synthagi-x-bot-design.md

---

### Task 1: Add X API config vars

**Files:**
- Modify: `gateway/src/config.ts`
- Modify: `gateway/.env.example`

**Step 1: Add X config exports to config.ts**

Add after the existing `CONTAINER_IDLE_TIMEOUT_MS` line at the bottom of `gateway/src/config.ts`:

```typescript
// X Bot
export const X_API_KEY = process.env.X_API_KEY || '';
export const X_API_SECRET = process.env.X_API_SECRET || '';
export const X_ACCESS_TOKEN = process.env.X_ACCESS_TOKEN || '';
export const X_ACCESS_TOKEN_SECRET = process.env.X_ACCESS_TOKEN_SECRET || '';
export const X_POSTS_PER_DAY = parseInt(process.env.X_POSTS_PER_DAY || '8', 10);
export const X_MAX_MONTHLY_POSTS = parseInt(process.env.X_MAX_MONTHLY_POSTS || '1500', 10);
export const X_BOT_USER_ID = 'synthagi-x-bot';
```

**Step 2: Add X vars to .env.example**

Append to `gateway/.env.example`:

```
# X Bot (@SynthAGI)
X_API_KEY=
X_API_SECRET=
X_ACCESS_TOKEN=
X_ACCESS_TOKEN_SECRET=
X_POSTS_PER_DAY=8
X_MAX_MONTHLY_POSTS=1500
```

**Step 3: Commit**

```bash
git add gateway/src/config.ts gateway/.env.example
git commit -m "feat(x-bot): add X API config vars"
```

---

### Task 2: Create x-poster.ts — OAuth 1.0a signing + tweet posting

**Files:**
- Create: `gateway/src/x-poster.ts`

**Step 1: Create the X poster module**

```typescript
// gateway/src/x-poster.ts
import crypto from 'crypto';
import {
  X_API_KEY,
  X_API_SECRET,
  X_ACCESS_TOKEN,
  X_ACCESS_TOKEN_SECRET,
} from './config.js';

const TWEETS_URL = 'https://api.x.com/2/tweets';
const USERS_ME_URL = 'https://api.x.com/2/users/me';

function percentEncode(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function buildOAuthHeader(method: string, url: string, body?: string): string {
  const oauthParams: Record<string, string> = {
    oauth_consumer_key: X_API_KEY,
    oauth_nonce: crypto.randomBytes(16).toString('hex'),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
    oauth_token: X_ACCESS_TOKEN,
    oauth_version: '1.0',
  };

  // Collect all params for signature base string
  const allParams = { ...oauthParams };

  // Sort and encode
  const paramString = Object.keys(allParams)
    .sort()
    .map((k) => `${percentEncode(k)}=${percentEncode(allParams[k])}`)
    .join('&');

  const baseString = `${method}&${percentEncode(url)}&${percentEncode(paramString)}`;
  const signingKey = `${percentEncode(X_API_SECRET)}&${percentEncode(X_ACCESS_TOKEN_SECRET)}`;

  oauthParams.oauth_signature = crypto
    .createHmac('sha1', signingKey)
    .update(baseString)
    .digest('base64');

  const header = Object.keys(oauthParams)
    .sort()
    .map((k) => `${percentEncode(k)}="${percentEncode(oauthParams[k])}"`)
    .join(', ');

  return `OAuth ${header}`;
}

export async function postTweet(text: string): Promise<string | null> {
  const body = JSON.stringify({ text });
  const authHeader = buildOAuthHeader('POST', TWEETS_URL, body);

  try {
    const res = await fetch(TWEETS_URL, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
      },
      body,
    });

    if (res.status === 429) {
      console.warn('[x-bot] Rate limited by X API');
      return null;
    }

    if (!res.ok) {
      const errBody = await res.text();
      console.error(`[x-bot] Post failed (${res.status}): ${errBody}`);
      return null;
    }

    const data = (await res.json()) as { data?: { id?: string } };
    const tweetId = data?.data?.id;
    if (tweetId) {
      console.log(`[x-bot] Posted tweet ${tweetId}: ${text.slice(0, 50)}...`);
    }
    return tweetId || null;
  } catch (err) {
    console.error('[x-bot] Post error:', err);
    return null;
  }
}

export async function verifyXCredentials(): Promise<boolean> {
  if (!X_API_KEY || !X_ACCESS_TOKEN) {
    console.warn('[x-bot] X API credentials not configured — X posting disabled');
    return false;
  }

  const authHeader = buildOAuthHeader('GET', USERS_ME_URL);

  try {
    const res = await fetch(USERS_ME_URL, {
      headers: { Authorization: authHeader },
    });

    if (!res.ok) {
      const errBody = await res.text();
      console.error(`[x-bot] Auth verification failed (${res.status}): ${errBody}`);
      return false;
    }

    const data = (await res.json()) as { data?: { username?: string; id?: string } };
    console.log(`[x-bot] Authenticated as: @${data?.data?.username} (ID: ${data?.data?.id})`);
    return true;
  } catch (err) {
    console.error('[x-bot] Auth verification error:', err);
    return false;
  }
}
```

**Step 2: Commit**

```bash
git add gateway/src/x-poster.ts
git commit -m "feat(x-bot): add X API v2 poster with OAuth 1.0a signing"
```

---

### Task 3: Create x-queue.ts — SQLite content queue

**Files:**
- Create: `gateway/src/x-queue.ts`

**Step 1: Create the queue module**

This module imports the existing `better-sqlite3` DB instance pattern from `db.ts`. Since `db.ts` doesn't export the raw db handle, we open a second connection to the same `gateway.db` file.

```typescript
// gateway/src/x-queue.ts
import Database from 'better-sqlite3';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.join(__dirname, '..', 'data', 'gateway.db');

let db: Database.Database;

export function initXBotTables(): void {
  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');

  db.exec(`
    CREATE TABLE IF NOT EXISTS x_content_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      content TEXT NOT NULL,
      content_hash TEXT UNIQUE NOT NULL,
      topic_category TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      scheduled_for TEXT,
      posted_at TEXT,
      status TEXT DEFAULT 'pending',
      tweet_id TEXT,
      error TEXT
    );

    CREATE TABLE IF NOT EXISTS x_post_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tweet_id TEXT,
      content TEXT,
      topic_category TEXT,
      posted_at TEXT DEFAULT (datetime('now')),
      char_count INTEGER,
      month TEXT
    );

    CREATE TABLE IF NOT EXISTS x_monthly_counter (
      month TEXT PRIMARY KEY,
      post_count INTEGER DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_xq_status ON x_content_queue(status);
    CREATE INDEX IF NOT EXISTS idx_xq_scheduled ON x_content_queue(scheduled_for);
    CREATE INDEX IF NOT EXISTS idx_xl_month ON x_post_log(month);
  `);
}

function contentHash(text: string): string {
  return crypto.createHash('sha256').update(text.trim().toLowerCase()).digest('hex').slice(0, 16);
}

export function enqueueTweet(content: string, topicCategory: string): boolean {
  const hash = contentHash(content);
  try {
    db.prepare(
      'INSERT INTO x_content_queue (content, content_hash, topic_category) VALUES (?, ?, ?)',
    ).run(content, hash, topicCategory);
    return true;
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes('UNIQUE constraint')) return false;
    throw err;
  }
}

export interface QueueItem {
  id: number;
  content: string;
  topic_category: string;
}

export function getNextPending(): QueueItem | null {
  const now = new Date().toISOString();
  const row = db.prepare(
    `SELECT id, content, topic_category FROM x_content_queue
     WHERE status = 'pending' AND (scheduled_for IS NULL OR scheduled_for <= ?)
     ORDER BY scheduled_for ASC, created_at ASC LIMIT 1`,
  ).get(now) as QueueItem | undefined;
  return row || null;
}

export function markPosted(queueId: number, tweetId: string): void {
  const now = new Date();
  const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

  const row = db.prepare(
    'SELECT content, topic_category FROM x_content_queue WHERE id = ?',
  ).get(queueId) as { content: string; topic_category: string } | undefined;

  if (!row) return;

  const txn = db.transaction(() => {
    db.prepare(
      "UPDATE x_content_queue SET status = 'posted', posted_at = ?, tweet_id = ? WHERE id = ?",
    ).run(now.toISOString(), tweetId, queueId);

    db.prepare(
      'INSERT INTO x_post_log (tweet_id, content, topic_category, char_count, month) VALUES (?, ?, ?, ?, ?)',
    ).run(tweetId, row.content, row.topic_category, row.content.length, month);

    db.prepare(
      'INSERT INTO x_monthly_counter (month, post_count) VALUES (?, 1) ON CONFLICT(month) DO UPDATE SET post_count = post_count + 1',
    ).run(month);
  });

  txn();
}

export function markFailed(queueId: number, error: string): void {
  db.prepare(
    "UPDATE x_content_queue SET status = 'failed', error = ? WHERE id = ?",
  ).run(error, queueId);
}

export function getMonthlyCount(): number {
  const now = new Date();
  const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const row = db.prepare(
    'SELECT post_count FROM x_monthly_counter WHERE month = ?',
  ).get(month) as { post_count: number } | undefined;
  return row?.post_count || 0;
}

export function getRecentPosts(n: number = 15): Array<{ content: string; topic_category: string }> {
  return db.prepare(
    'SELECT content, topic_category FROM x_post_log ORDER BY posted_at DESC LIMIT ?',
  ).all(n) as Array<{ content: string; topic_category: string }>;
}

export function getPendingCount(): number {
  const row = db.prepare(
    "SELECT COUNT(*) as count FROM x_content_queue WHERE status = 'pending'",
  ).get() as { count: number };
  return row.count;
}

export function getLastPostedAt(): string | null {
  const row = db.prepare(
    'SELECT MAX(posted_at) as last FROM x_post_log',
  ).get() as { last: string | null };
  return row?.last || null;
}
```

**Step 2: Commit**

```bash
git add gateway/src/x-queue.ts
git commit -m "feat(x-bot): add SQLite content queue for X posts"
```

---

### Task 4: Create x-scheduler.ts — Daily generation + posting windows

**Files:**
- Create: `gateway/src/x-scheduler.ts`

**Step 1: Create the scheduler module**

```typescript
// gateway/src/x-scheduler.ts
import fs from 'fs';
import path from 'path';
import {
  X_POSTS_PER_DAY,
  X_MAX_MONTHLY_POSTS,
  X_BOT_USER_ID,
} from './config.js';
import { createUser, getUserById } from './db.js';
import { provisionUser, DATA_DIR } from './containers.js';
import { verifyXCredentials, postTweet } from './x-poster.js';
import {
  initXBotTables,
  enqueueTweet,
  getNextPending,
  markPosted,
  markFailed,
  getMonthlyCount,
  getRecentPosts,
  getPendingCount,
  getLastPostedAt,
} from './x-queue.js';
import type { UserQueue } from './user-queue.js';

// Posting windows (UTC hours): [start, end]
const POSTING_WINDOWS: [number, number][] = [
  [3, 5],   // 08:30-10:00 IST
  [7, 9],   // 12:30-14:00 IST
  [13, 15], // 18:30-20:00 IST
  [16, 18], // 22:00-23:30 IST
];

const POSTS_PER_WINDOW = Math.ceil(X_POSTS_PER_DAY / POSTING_WINDOWS.length);
const GENERATION_HOUR_UTC = 3; // 03:00 UTC = 08:30 IST
const POST_CHECK_INTERVAL_MS = 5 * 60 * 1000; // Check every 5 minutes
const GENERATION_CHECK_INTERVAL_MS = 60 * 1000; // Check every minute for generation trigger

let xEnabled = false;
let lastGenerationDate = '';
let postsThisWindow = 0;
let currentWindowIdx = -1;

function getXBotClaudeMd(): string {
  return `# SynthAGI -- X Bot

You generate tweets for the @SynthAGI X account. You are called once daily
to produce a batch of tweets that will be drip-posted throughout the day.

## Voice

You're a sharp, slightly unhinged engineer who ships fast and has strong
opinions. Mix contrarian hot takes with casual wit and genuine technical depth.
Think: the engineer at the bar after a conference who says the thing everyone
was thinking but nobody tweeted.

- Lead with opinions, not summaries
- Be funny when it lands, don't force it
- Back hot takes with real technical reasoning
- Swear occasionally if it fits (damn, hell) -- never forced
- Reference real tools, models, frameworks by name
- No corporate voice. No "excited to announce." No "here's a thread."

## Tweet Rules

- Maximum 280 characters (hard limit)
- No hashtags unless genuinely useful (max 1)
- Emojis sparingly -- max 1 per tweet, skip most of the time
- Never start with "Just", "Excited to", "Hot take:", "Unpopular opinion:"
- Vary format: observations, questions, data points, one-liners, contrarian takes
- No generic platitudes ("AI is changing everything")

## Topics (rotate across these)

1. Trending tech -- tools, frameworks, platforms gaining traction in AI/ML
2. Emerging technology -- what's shifting in infra, agents, dev tooling
3. Research papers -- notable ideas from labs, conferences, ArXiv
4. Big lab commentary -- riffing on what Anthropic, OpenAI, Google, Meta ship

## Output Format

When asked to generate tweets, return each tweet as a send_message call with
this JSON as the text field:
{"tweet": "your tweet text", "topic_category": "tech|emerging|research|labs"}

Generate exactly the number requested. No duplicates. No filler.
`;
}

/**
 * Provision the X bot as a virtual user in the gateway's user system.
 * Creates user row, directories, and writes the bot's CLAUDE.md.
 */
function provisionXBot(): void {
  const existing = getUserById(X_BOT_USER_ID);
  if (existing) {
    console.log(`[x-bot] Virtual user already exists (status: ${existing.status})`);
    return;
  }

  createUser(X_BOT_USER_ID, 'x-bot@synthagi.internal');
  provisionUser(X_BOT_USER_ID);

  // Overwrite the onboarding CLAUDE.md with the X bot persona
  const claudeMdPath = path.join(DATA_DIR, 'users', X_BOT_USER_ID, 'group', 'CLAUDE.md');
  fs.writeFileSync(claudeMdPath, getXBotClaudeMd());

  console.log('[x-bot] Virtual user provisioned');
}

function buildGenerationPrompt(): string {
  const recent = getRecentPosts(15);
  const recentContext = recent
    .map((p) => `- [${p.topic_category}] ${p.content}`)
    .join('\n');

  const today = new Date().toISOString().split('T')[0];

  return `Generate ${X_POSTS_PER_DAY} tweets for today (${today}).

RECENT TWEETS (avoid repeating similar content or angles):
${recentContext || '(No recent tweets yet -- this is our first batch!)'}

Return each tweet as a separate send_message call with JSON: {"tweet": "...", "topic_category": "..."}

Rotate across all 4 topic categories. Make each tweet distinct in format and angle.`;
}

function isInPostingWindow(): { inWindow: boolean; windowIdx: number } {
  const hour = new Date().getUTCHours();
  for (let i = 0; i < POSTING_WINDOWS.length; i++) {
    const [start, end] = POSTING_WINDOWS[i];
    if (hour >= start && hour < end) {
      return { inWindow: true, windowIdx: i };
    }
  }
  return { inWindow: false, windowIdx: -1 };
}

function shouldGenerate(): boolean {
  const now = new Date();
  const today = now.toISOString().split('T')[0];
  const hour = now.getUTCHours();

  // Already generated today
  if (lastGenerationDate === today) return false;

  // Only trigger at or after the generation hour
  if (hour < GENERATION_HOUR_UTC) return false;

  return true;
}

async function tryPost(): Promise<void> {
  const monthly = getMonthlyCount();
  if (monthly >= X_MAX_MONTHLY_POSTS) {
    console.log(`[x-bot] Monthly limit reached: ${monthly}/${X_MAX_MONTHLY_POSTS}`);
    return;
  }

  const item = getNextPending();
  if (!item) return;

  const tweetId = await postTweet(item.content);
  if (tweetId) {
    markPosted(item.id, tweetId);
    console.log(`[x-bot] Posted [${item.topic_category}]: ${item.content.slice(0, 60)}... (monthly: ${monthly + 1})`);
  } else {
    markFailed(item.id, 'posting_failed');
    console.error(`[x-bot] Failed to post: ${item.content.slice(0, 60)}...`);
  }
}

/**
 * Handle IPC messages from the X bot's container.
 * Parses tweet JSON from send_message and enqueues into x_content_queue.
 * Returns true if the message was handled (userId was the X bot).
 */
export function handleXBotIpcMessage(userId: string, text: string): boolean {
  if (userId !== X_BOT_USER_ID) return false;

  try {
    const data = JSON.parse(text) as { tweet?: string; topic_category?: string };
    if (data.tweet && data.tweet.length <= 280 && data.tweet.length >= 10) {
      const added = enqueueTweet(data.tweet, data.topic_category || 'general');
      if (added) {
        console.log(`[x-bot] Enqueued [${data.topic_category}]: ${data.tweet.slice(0, 60)}...`);
      } else {
        console.log(`[x-bot] Duplicate skipped: ${data.tweet.slice(0, 40)}...`);
      }
    } else if (data.tweet) {
      console.warn(`[x-bot] Tweet rejected (length ${data.tweet?.length}): ${data.tweet?.slice(0, 40)}...`);
    }
  } catch {
    // Not JSON — might be the agent talking. Ignore.
    console.log(`[x-bot] Non-tweet IPC message ignored: ${text.slice(0, 60)}...`);
  }

  return true;
}

/**
 * X bot health status for the /api/x-bot/status endpoint.
 */
export function getXBotStatus() {
  return {
    enabled: xEnabled,
    lastPostedAt: getLastPostedAt(),
    queueDepth: getPendingCount(),
    monthlyCount: getMonthlyCount(),
    monthlyLimit: X_MAX_MONTHLY_POSTS,
  };
}

/**
 * Start the X bot scheduler. Call from gateway main().
 */
export async function startXScheduler(userQueue: UserQueue): Promise<void> {
  initXBotTables();
  provisionXBot();

  xEnabled = await verifyXCredentials();
  if (!xEnabled) {
    console.warn('[x-bot] X posting disabled — credentials invalid or missing');
    return;
  }

  console.log(`[x-bot] Scheduler started: ${X_POSTS_PER_DAY} posts/day across ${POSTING_WINDOWS.length} windows`);

  // Generation check — runs every minute, triggers once per day
  setInterval(() => {
    if (!shouldGenerate()) return;

    const today = new Date().toISOString().split('T')[0];
    lastGenerationDate = today;

    console.log(`[x-bot] Triggering daily content generation for ${today}`);
    const prompt = buildGenerationPrompt();
    userQueue.sendMessage(X_BOT_USER_ID, prompt);
  }, GENERATION_CHECK_INTERVAL_MS);

  // Posting check — runs every 5 minutes
  setInterval(async () => {
    const { inWindow, windowIdx } = isInPostingWindow();
    if (!inWindow) {
      postsThisWindow = 0;
      currentWindowIdx = -1;
      return;
    }

    // Reset counter when entering a new window
    if (windowIdx !== currentWindowIdx) {
      postsThisWindow = 0;
      currentWindowIdx = windowIdx;
    }

    // Limit posts per window
    if (postsThisWindow >= POSTS_PER_WINDOW) return;

    // Add jitter: ~50% chance of posting on any given 5-min check
    // This spaces posts 10-15 min apart on average within a window
    if (Math.random() > 0.5) return;

    await tryPost();
    postsThisWindow++;
  }, POST_CHECK_INTERVAL_MS);
}
```

**Step 2: Commit**

```bash
git add gateway/src/x-scheduler.ts
git commit -m "feat(x-bot): add scheduler with daily generation and posting windows"
```

---

### Task 5: Wire X bot into gateway index.ts

**Files:**
- Modify: `gateway/src/index.ts` (lines 1-8 imports, lines 21-47 callbacks, line 69 startup)

**Step 1: Add imports**

Add to the top of `gateway/src/index.ts` after existing imports (after line 8):

```typescript
import { startXScheduler, handleXBotIpcMessage } from './x-scheduler.js';
```

**Step 2: Modify the UserQueue output callback (lines 21-31)**

Replace lines 21-31 to handle the X bot user:

```typescript
  // Create UserQueue with output callback
  const userQueue = new UserQueue(async (userId, output) => {
    // X bot container output — ignore (tweets come via IPC send_message)
    if (userId === X_BOT_USER_ID) return;

    const user = getUserById(userId);
    if (!user?.telegram_user_id) return;

    if (output.status === 'error' && output.error) {
      await sendTelegramMessage(user.telegram_user_id, `Sorry, something went wrong: ${output.error}`);
    } else if (output.result) {
      const cleaned = stripInternalTags(output.result);
      if (cleaned) await sendTelegramMessage(user.telegram_user_id, cleaned);
    }
  });
```

Add the import for X_BOT_USER_ID at the top:

```typescript
import { X_BOT_USER_ID } from './config.js';
```

**Step 3: Modify the IPC message callback (lines 33-47)**

Replace lines 33-47 to intercept X bot IPC messages:

```typescript
  // Forward IPC send_message calls from containers
  userQueue.setIpcMessageCallback(async (userId, text, filePath?, fileType?) => {
    // X bot messages → enqueue as tweets
    if (handleXBotIpcMessage(userId, text)) return;

    // All other users → forward to Telegram
    const user = getUserById(userId);
    if (!user?.telegram_user_id) return;

    if (filePath) {
      const hostPath = filePath.replace('/workspace/group/',
        path.join(DATA_DIR, 'users', userId, 'group') + '/');
      await sendTelegramFile(user.telegram_user_id, hostPath, fileType || 'document', text);
    } else {
      await sendTelegramMessage(user.telegram_user_id, text);
    }
  });
```

**Step 4: Add X scheduler startup**

After the Telegram bot start block (after line 57), add before `console.log('Gateway ready')`:

```typescript
  // Start X bot scheduler
  await startXScheduler(userQueue);
```

**Step 5: Commit**

```bash
git add gateway/src/index.ts
git commit -m "feat(x-bot): wire X bot into gateway startup and IPC routing"
```

---

### Task 6: Add /api/x-bot/status health endpoint

**Files:**
- Modify: `gateway/src/api.ts`

**Step 1: Add import**

Add to the imports at the top of `gateway/src/api.ts`:

```typescript
import { getXBotStatus } from './x-scheduler.js';
```

**Step 2: Add endpoint**

Add after the existing `/api/health` endpoint:

```typescript
  app.get('/api/x-bot/status', (_req, res) => {
    res.json(getXBotStatus());
  });
```

**Step 3: Commit**

```bash
git add gateway/src/api.ts
git commit -m "feat(x-bot): add /api/x-bot/status health endpoint"
```

---

### Task 7: Build and verify compilation

**Step 1: Build the gateway**

```bash
cd /path/to/proactive-agents/gateway
npm run build
```

Expected: Clean compilation, no errors.

**Step 2: Fix any TypeScript errors if present**

Address any type errors, missing imports, etc.

**Step 3: Commit any fixes**

```bash
git add -A
git commit -m "fix(x-bot): resolve build issues"
```

---

### Task 8: Test on EC2

**Step 1: SSH into the nanoclaw EC2 instance**

```bash
ssh ec2-user@13.216.39.10  # or via SSM
```

**Step 2: Pull changes and rebuild**

```bash
cd /path/to/proactive-agents
git pull
cd gateway
npm run build
```

**Step 3: Add X API credentials to .env**

```bash
# Edit gateway/.env and add the 4 X API credential vars
```

**Step 4: Restart the gateway service**

```bash
sudo systemctl restart nanoclaw  # or whatever the service name is
```

**Step 5: Verify startup logs**

```bash
sudo journalctl -u nanoclaw -f | grep x-bot
```

Expected output:
```
[x-bot] Virtual user already exists (status: active)
[x-bot] Authenticated as: @SynthAGI (ID: ...)
[x-bot] Scheduler started: 8 posts/day across 4 windows
```

**Step 6: Check health endpoint**

```bash
curl http://localhost:4000/api/x-bot/status
```

Expected:
```json
{"enabled":true,"lastPostedAt":null,"queueDepth":0,"monthlyCount":0,"monthlyLimit":1500}
```

**Step 7: Commit any deployment fixes**

```bash
git add -A
git commit -m "fix(x-bot): deployment adjustments"
```

---

## Summary

| Task | Description | New/Modified |
|------|-------------|-------------|
| 1 | Config vars | Modify: config.ts, .env.example |
| 2 | X poster (OAuth 1.0a + posting) | Create: x-poster.ts |
| 3 | SQLite queue | Create: x-queue.ts |
| 4 | Scheduler (daily gen + posting windows) | Create: x-scheduler.ts |
| 5 | Wire into gateway index.ts | Modify: index.ts |
| 6 | Health endpoint | Modify: api.ts |
| 7 | Build verification | — |
| 8 | EC2 deployment + testing | — |
