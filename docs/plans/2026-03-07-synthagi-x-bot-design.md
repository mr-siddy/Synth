# SynthAGI X Bot Design

Date: 2026-03-07
Status: Approved
Repo: BaseThesis-Labs/proactive-agents (main branch)

## Overview

Add an automated X (Twitter) bot (@SynthAGI) to the existing gateway process. The bot generates tweets via NanoClaw container agents and posts them to X throughout the day. No new runtime, no new process — it integrates as another channel alongside Telegram.

## Constraints

- X Free tier: write-only, 1,500 posts/month (~50/day max)
- No read access (can't monitor mentions, timelines, or replies)
- OAuth 1.0a required for posting
- Hosted on existing EC2 (t4g.xlarge, `nanoclaw` instance)

## Architecture

```
Gateway Process (existing)
|
|-- Telegram Channel (existing)
|-- X Bot Channel (NEW)
|   |-- X Scheduler: daily generation + posting window timer
|   |-- X Queue: SQLite tables for content pipeline
|   |-- X Poster: OAuth 1.0a signing + POST to X API v2
|
|-- Container Spawner (shared, existing)
|   |-- Telegram users -> containers -> IPC -> Telegram
|   |-- synthagi-x-bot -> container -> IPC -> x_content_queue -> X API
|
|-- SQLite (shared, existing db + new x_* tables)
```

## Key Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Runtime | TypeScript in gateway | Single runtime, shared infra, no Python |
| Content generation | NanoClaw container spawn | Agent gets tools, web access, memory, skills; can evolve over time |
| Identity | Virtual user (`synthagi-x-bot`) | Reuses entire container/IPC/session system unchanged |
| Scheduling | Batch generate daily, drip post | One container spawn/day, minimal resource usage |
| Cadence | 8 posts/day in 4 windows | 240/month, 84% headroom under 1,500 limit |
| Topics | Evergreen AI/tech (seeds only) | No real-time scraping for v1; designed to add sources later |
| Persona | Contrarian + casual wit + technical depth | Sharp, opinionated, funny when it lands, never corporate |
| X API client | Raw HTTP + crypto (no library) | Posting endpoint is simple; OAuth 1.0a signing is ~50 lines |

## Virtual User & Directory Structure

The X bot is a virtual user at `data/users/synthagi-x-bot/`:

```
data/users/synthagi-x-bot/
├── group/
│   └── CLAUDE.md          # Bot persona, tweet rules, topic seeds
├── .claude/
│   ├── settings.json      # Standard agent settings
│   └── skills/            # Copied from container/skills/
├── ipc/
│   ├── input/             # Gateway -> container
│   ├── messages/          # Container -> gateway (tweet output)
│   └── tasks/
└── last_session.json      # Session persistence across daily runs
```

No discovery profile, no onboarding flow. The CLAUDE.md is written once at provisioning time.

## Bot Persona (CLAUDE.md)

```markdown
# SynthAGI -- X Bot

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
```

## Daily Flow

1. **03:00 UTC (08:30 IST)** -- X scheduler triggers content generation
2. Scheduler builds prompt: "Generate 8 tweets for today" + last 15 posted tweets for dedup context
3. Calls `userQueue.sendMessage('synthagi-x-bot', prompt)`
4. Container spawns, reads CLAUDE.md persona, generates tweets
5. Agent writes each tweet via IPC `send_message` as JSON
6. Gateway IPC poller detects `userId === 'synthagi-x-bot'`, routes to `x_content_queue` instead of Telegram
7. Container finishes, session saved for next day's run

## Posting Windows

8 posts/day distributed across 4 high-engagement windows (2 per window):

| Window | UTC | IST | Audience |
|--------|-----|-----|----------|
| 1 | 03:00-04:30 | 08:30-10:00 | India morning, US West evening |
| 2 | 07:30-08:30 | 13:00-14:00 | India afternoon, US East morning |
| 3 | 13:00-14:30 | 18:30-20:00 | India evening, US East afternoon |
| 4 | 16:30-18:00 | 22:00-23:30 | India night, US West afternoon |

Posts within each window are spaced 15-40 minutes apart (randomized) to avoid looking robotic.

A `setInterval` (every 5 minutes) checks whether the current time falls in a posting window and whether that window still has posts to deliver.

## SQLite Schema

Added to gateway's existing database:

```sql
CREATE TABLE x_content_queue (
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

CREATE TABLE x_post_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tweet_id TEXT,
    content TEXT,
    topic_category TEXT,
    posted_at TEXT DEFAULT (datetime('now')),
    char_count INTEGER,
    month TEXT
);

CREATE TABLE x_monthly_counter (
    month TEXT PRIMARY KEY,
    post_count INTEGER DEFAULT 0
);
```

## X API Posting

Single endpoint, no library:

```
POST https://api.x.com/2/tweets
Body: {"text": "tweet content"}
Auth: OAuth 1.0a (consumer key/secret + access token/secret)
```

OAuth 1.0a signing uses Node.js built-in `crypto` module for HMAC-SHA1. Implementation is ~50 lines: nonce, timestamp, base string, signing key, Authorization header.

## File Changes

### New files (gateway/src/)

| File | ~Lines | Purpose |
|------|--------|---------|
| `x-poster.ts` | 60 | OAuth 1.0a signature + `postTweet()` + `verifyXCredentials()` |
| `x-queue.ts` | 80 | SQLite: init tables, enqueue, dequeue, mark posted/failed, monthly count, recent posts for dedup |
| `x-scheduler.ts` | 90 | `startXScheduler()`: daily gen trigger, posting window poller, `provisionXBot()` |

### Modified files

| File | Change |
|------|--------|
| `gateway/src/index.ts` | Import `startXScheduler`, call in `main()`. Add X bot userId check in IPC message callback to route to `x_content_queue`. |
| `gateway/src/config.ts` | Add X API env vars (`X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN`, `X_ACCESS_TOKEN_SECRET`) and constants (`X_POSTS_PER_DAY`, `X_MAX_MONTHLY_POSTS`). |
| `gateway/.env` | Add 4 X API credential vars. |

### No changes to

- Container image / Dockerfile
- NanoClaw core (`src/`)
- Onboarding frontend
- Telegram flow
- `containers.ts`, `user-queue.ts`, `bot.ts`, `router.ts`, `api.ts`, `db.ts`

## Gateway Startup Sequence

```
main():
  cleanupStaleContainers()    // existing
  initDatabase()              // existing -- now also creates x_* tables
  provisionXBot()             // NEW -- create virtual user + CLAUDE.md if missing
  initRouter(userQueue)       // existing
  startApi()                  // existing
  startBot()                  // existing (Telegram)
  startXScheduler(userQueue)  // NEW -- verify creds, start timers
```

`startXScheduler` verifies X API credentials at startup (`GET /2/users/me`). If auth fails, it logs a warning and disables X posting without affecting the rest of the gateway.

## Error Handling

| Failure | Response |
|---------|----------|
| X API auth invalid | Log error, disable posting. Gateway serves Telegram normally. |
| X API rate limit (429) | Mark tweet as failed, skip to next window. |
| X API server error (5xx) | Mark failed, next window tries next queued tweet. |
| Container spawn fails | Log warning. Queue empty, no posts that day. Next day retries. |
| Container hangs | Existing hard timeout kills it. |
| Duplicate tweet rejected | `content_hash` dedup prevents most. If X rejects, mark failed, move on. |
| Monthly limit hit | Hard gate. Stop posting until next month. Log once. |

## Monitoring

1. **Logs** -- all X bot activity prefixed `[x-bot]` in gateway stdout/journal
2. **Health endpoint** -- `GET /api/x-bot/status` returns:
   ```json
   {
     "enabled": true,
     "lastPostedAt": "2026-03-07T13:22:00Z",
     "queueDepth": 3,
     "monthlyCount": 142,
     "monthlyLimit": 1500
   }
   ```

## Upgrade Path

### Phase 2: Real-time sources
- Add WebFetch calls in the agent's content generation to scrape HN, ArXiv, tech blogs
- Feed summaries into the generation prompt for timely, current tweets
- No architectural changes needed -- just update the CLAUDE.md prompt and topic seeds

### Phase 3: Basic tier ($200/mo) -- when @SynthAGI hits 500+ followers
- Read timelines and mentions
- Automated reply-to-mentions
- Analytics and engagement tracking

### Future features
- Thread support (chain multiple tweets)
- Image generation (attach charts/infographics)
- RSS-to-tweet pipeline
- A/B testing (generate variants, pick higher signal)

## Config Reference

```env
# X API Credentials (@SynthAGI)
X_API_KEY=...
X_API_SECRET=...
X_ACCESS_TOKEN=...
X_ACCESS_TOKEN_SECRET=...

# Bot Config
X_POSTS_PER_DAY=8
X_MAX_MONTHLY_POSTS=1500
```

## Pre-Launch Checklist

1. Verify X Developer Portal: app permissions set to "Read and Write"
2. Generate access token for @SynthAGI account (not personal account)
3. Label @SynthAGI as automated bot in X settings
4. Set up bot profile (bio, avatar, header, pinned tweet)
5. Add credentials to `gateway/.env` on EC2
6. Deploy gateway with X bot code
7. Verify credentials: check gateway logs for `[x-bot] Authenticated as: @SynthAGI`
8. Monitor first 24 hours of posting via `journalctl -u nanoclaw -f | grep x-bot`
