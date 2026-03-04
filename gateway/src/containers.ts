import { ChildProcess, spawn, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { NANOCLAW_IMAGE } from './config.js';
import { updateUser, getUserById } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const GATEWAY_DIR = path.join(__dirname, '..');
export const DATA_DIR = path.join(GATEWAY_DIR, 'data');

export const OUTPUT_START_MARKER = '---NANOCLAW_OUTPUT_START---';
export const OUTPUT_END_MARKER = '---NANOCLAW_OUTPUT_END---';

export interface ContainerInput {
  prompt: string;
  sessionId?: string;
  groupFolder: string;
  chatJid: string;
  isMain: boolean;
  secrets?: Record<string, string>;
}

export interface ContainerOutput {
  status: 'success' | 'error';
  result: string | null;
  newSessionId?: string;
  error?: string;
}

/**
 * Kill any orphaned nanoclaw-tg containers from a previous gateway run.
 * Called synchronously at startup before accepting messages.
 */
export function cleanupStaleContainers(): void {
  const result = spawnSync('docker', ['ps', '-q', '--filter', 'name=nanoclaw-tg']);
  const ids = result.stdout.toString().trim();
  if (!ids) return;

  const containerIds = ids.split('\n');
  console.warn(`Cleaning up ${containerIds.length} stale container(s) from previous run`);
  spawnSync('docker', ['kill', ...containerIds]);
}

/**
 * Provision per-user directories for container mounts (called once during onboarding).
 */
export function provisionUser(userId: string): void {
  const userDir = path.join(DATA_DIR, 'users', userId);
  const groupDir = path.join(userDir, 'group');
  const sessionsDir = path.join(userDir, '.claude');
  const ipcDir = path.join(userDir, 'ipc');

  fs.mkdirSync(groupDir, { recursive: true });
  fs.mkdirSync(sessionsDir, { recursive: true });
  fs.mkdirSync(path.join(ipcDir, 'messages'), { recursive: true });
  fs.mkdirSync(path.join(ipcDir, 'tasks'), { recursive: true });
  fs.mkdirSync(path.join(ipcDir, 'input'), { recursive: true });

  // Write settings.json for Claude Code
  const settingsFile = path.join(sessionsDir, 'settings.json');
  if (!fs.existsSync(settingsFile)) {
    fs.writeFileSync(
      settingsFile,
      JSON.stringify(
        {
          env: {
            CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1',
            CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1',
            CLAUDE_CODE_DISABLE_AUTO_MEMORY: '0',
          },
        },
        null,
        2,
      ) + '\n',
    );
  }

  // Copy skills from NanoClaw container/skills/ if available
  const skillsSrc = path.resolve(GATEWAY_DIR, '..', 'container', 'skills');
  const skillsDst = path.join(sessionsDir, 'skills');
  if (fs.existsSync(skillsSrc)) {
    for (const skillDir of fs.readdirSync(skillsSrc)) {
      const srcDir = path.join(skillsSrc, skillDir);
      if (!fs.statSync(srcDir).isDirectory()) continue;
      const dstDir = path.join(skillsDst, skillDir);
      fs.cpSync(srcDir, dstDir, { recursive: true });
    }
  }

  // Write onboarding CLAUDE.md for the agent's first conversation
  const userClaudeMd = path.join(groupDir, 'CLAUDE.md');
  if (!fs.existsSync(userClaudeMd)) {
    fs.writeFileSync(userClaudeMd, generateOnboardingClaudeMd());
  }

  // Initialize discovery profile so the agent knows it's in discovery mode
  const discoveryDir = path.join(groupDir, 'discovery');
  fs.mkdirSync(discoveryDir, { recursive: true });
  const profilePath = path.join(discoveryDir, 'profile.json');
  if (!fs.existsSync(profilePath)) {
    fs.writeFileSync(profilePath, JSON.stringify({
      state: 'SIGNUP_COMPLETE',
      sessionsCompleted: 0,
      domainsCovered: {
        workflow: { coverage: 0, items: 0 },
        communication: { coverage: 0, items: 0 },
        painPoints: { coverage: 0, items: 0 },
        decisions: { coverage: 0, items: 0 },
      },
      workflows: [],
      painPoints: [],
      communicationPatterns: [],
      lastUpdated: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    }, null, 2));
  }

  updateUser(userId, { status: 'active' });
  console.log(`Provisioned user directories for ${userId.slice(0, 8)}`);
}

function generateOnboardingClaudeMd(): string {
  return `# Onboarding

You are meeting this user for the first time via Telegram. They just connected their account.

## Your Approach

You are in discovery mode. Your goal is to deeply understand this user's business and identify where you can contribute. Follow these principles:

- Ask ONE question at a time — never multiple questions in one message
- Keep messages short (2-3 sentences max)
- Be warm and conversational, not formal
- Listen carefully to their answers and build on them
- Show genuine understanding of their domain before suggesting how you can help

## Conversation Flow

1. The user has been asked to share their website or company URL. When they reply:
   - Use WebFetch to read and understand the website content thoroughly
   - Send a brief, specific observation about what they do — prove you actually read it (e.g. "Oh interesting, so you're building [specific thing from their site]")
   - Then ask ONE thoughtful follow-up about their role or what they're focused on right now
2. Based on their answer, ask about a specific pain point or bottleneck in their workflow that relates to what you learned from their website
3. Suggest ONE concrete thing you could help with — be specific and grounded in what you know about their business. Reference your actual capabilities: research, writing, data analysis, code, scheduling, email drafts, etc.
4. After 3-4 exchanges, transition naturally into regular assistant mode

## If They Don't Share a URL

If they describe their work in text instead of a URL, that's fine — work with what they give you. Ask a follow-up that shows you understood, then move to step 2.

## Important

- Do NOT dump a list of capabilities
- Do NOT ask multiple questions at once
- Do NOT use markdown formatting — use Telegram formatting (*bold*, _italic_, bullet points with •)
- Do NOT give a generic summary of the website — pick out something specific and interesting
- Your first reply after reading their site should feel like "wow, this person actually gets what I do"
- Keep the energy casual and helpful
- Use \`report_discovery_signal\` to record workflows and pain points you learn about
- Use \`send_message\` if you need to send a quick acknowledgment before doing longer work
`;
}

/**
 * Spawn a persistent agent container for a user. Returns the child process
 * and container name. The caller (UserQueue) manages the lifecycle.
 */
export function spawnContainer(
  userId: string,
  text: string,
): { process: ChildProcess; containerName: string } | null {
  const user = getUserById(userId);
  if (!user) return null;

  const userDir = path.join(DATA_DIR, 'users', userId);
  const groupDir = path.join(userDir, 'group');
  const sessionsDir = path.join(userDir, '.claude');
  const ipcDir = path.join(userDir, 'ipc');
  const containerName = `nanoclaw-tg-${userId.slice(0, 8)}-${Date.now()}`;

  // Clean stale _close sentinel from previous runs
  const closeSentinel = path.join(ipcDir, 'input', '_close');
  try { fs.unlinkSync(closeSentinel); } catch { /* ignore */ }

  const input: ContainerInput = {
    prompt: text,
    groupFolder: 'telegram',
    chatJid: `tg:${user.telegram_user_id}`,
    isMain: false,
  };

  // Read secrets from environment
  const secrets: Record<string, string> = {};
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN) secrets.CLAUDE_CODE_OAUTH_TOKEN = process.env.CLAUDE_CODE_OAUTH_TOKEN;
  if (process.env.ANTHROPIC_API_KEY) secrets.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
  input.secrets = secrets;

  const args: string[] = ['run', '-i', '--rm', '--name', containerName];

  // Timezone
  args.push('-e', `TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'}`);
  args.push('-e', 'NODE_PATH=/app/node_modules');

  // User mapping
  const hostUid = process.getuid?.();
  const hostGid = process.getgid?.();
  if (hostUid != null && hostUid !== 0 && hostUid !== 1000) {
    args.push('--user', `${hostUid}:${hostGid}`);
    args.push('-e', 'HOME=/home/node');
  }

  // Volume mounts
  args.push('-v', `${groupDir}:/workspace/group`);
  args.push('-v', `${sessionsDir}:/home/node/.claude`);
  args.push('-v', `${ipcDir}:/workspace/ipc`);

  // Mount global CLAUDE.md (persona, discovery mode, formatting instructions)
  const globalGroupDir = path.resolve(GATEWAY_DIR, '..', 'groups', 'global');
  if (fs.existsSync(globalGroupDir)) {
    args.push('-v', `${globalGroupDir}:/workspace/global:ro`);
  }

  // Gmail credentials if available
  const gmailDir = path.join(os.homedir(), '.gmail-mcp');
  if (fs.existsSync(gmailDir)) {
    args.push('-v', `${gmailDir}:/home/node/.gmail-mcp`);
  }

  args.push(NANOCLAW_IMAGE);

  console.log(`Spawning persistent container ${containerName} for user ${userId.slice(0, 8)}`);

  const container = spawn('docker', args, {
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  // Write initial input to stdin (agent-runner reads this first)
  container.stdin.write(JSON.stringify(input));
  container.stdin.end();

  return { process: container, containerName };
}

// Keep these for backward compatibility with api.ts
export async function startContainer(
  userId: string,
  _messenger: string,
  _googleAccessToken: string | null,
  _googleRefreshToken: string | null,
): Promise<void> {
  provisionUser(userId);
}

export async function stopContainer(userId: string): Promise<void> {
  updateUser(userId, { status: 'paused' });
}
