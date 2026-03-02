/**
 * Stdio MCP Server for NanoClaw
 * Standalone process that agent teams subagents can inherit.
 * Reads context from environment variables, writes IPC files for the host.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import fs from 'fs';
import path from 'path';
import { CronExpressionParser } from 'cron-parser';

const IPC_DIR = '/workspace/ipc';
const MESSAGES_DIR = path.join(IPC_DIR, 'messages');
const TASKS_DIR = path.join(IPC_DIR, 'tasks');

// Context from environment variables (set by the agent runner)
const chatJid = process.env.NANOCLAW_CHAT_JID!;
const groupFolder = process.env.NANOCLAW_GROUP_FOLDER!;
const isMain = process.env.NANOCLAW_IS_MAIN === '1';

const GW_RESULTS_DIR = path.join(IPC_DIR, 'gw_results');

async function waitForGwResult(
  requestId: string,
  maxWait = 120000,
): Promise<{ success: boolean; message: string; data?: unknown }> {
  const resultFile = path.join(GW_RESULTS_DIR, `${requestId}.json`);
  const pollInterval = 1000;
  let elapsed = 0;

  while (elapsed < maxWait) {
    if (fs.existsSync(resultFile)) {
      try {
        const result = JSON.parse(fs.readFileSync(resultFile, 'utf-8'));
        fs.unlinkSync(resultFile);
        return result;
      } catch (err) {
        return { success: false, message: `Failed to read result: ${err}` };
      }
    }
    await new Promise((resolve) => setTimeout(resolve, pollInterval));
    elapsed += pollInterval;
  }

  return { success: false, message: 'Request timed out (120s)' };
}

function generateRequestId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function writeIpcFile(dir: string, data: object): string {
  fs.mkdirSync(dir, { recursive: true });

  const filename = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`;
  const filepath = path.join(dir, filename);

  // Atomic write: temp file then rename
  const tempPath = `${filepath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2));
  fs.renameSync(tempPath, filepath);

  return filename;
}

const server = new McpServer({
  name: 'nanoclaw',
  version: '1.0.0',
});

server.tool(
  'send_message',
  "Send a message to the user or group immediately while you're still running. Use this for progress updates or to send multiple messages. You can call this multiple times. Note: when running as a scheduled task, your final output is NOT sent to the user — use this tool if you need to communicate with the user or group.",
  {
    text: z.string().describe('The message text to send'),
    sender: z.string().optional().describe('Your role/identity name (e.g. "Researcher"). When set, messages appear from a dedicated bot in Telegram.'),
  },
  async (args) => {
    const data: Record<string, string | undefined> = {
      type: 'message',
      chatJid,
      text: args.text,
      sender: args.sender || undefined,
      groupFolder,
      timestamp: new Date().toISOString(),
    };

    writeIpcFile(MESSAGES_DIR, data);

    return { content: [{ type: 'text' as const, text: 'Message sent.' }] };
  },
);

server.tool(
  'schedule_task',
  `Schedule a recurring or one-time task. The task will run as a full agent with access to all tools.

CONTEXT MODE - Choose based on task type:
\u2022 "group": Task runs in the group's conversation context, with access to chat history. Use for tasks that need context about ongoing discussions, user preferences, or recent interactions.
\u2022 "isolated": Task runs in a fresh session with no conversation history. Use for independent tasks that don't need prior context. When using isolated mode, include all necessary context in the prompt itself.

If unsure which mode to use, you can ask the user. Examples:
- "Remind me about our discussion" \u2192 group (needs conversation context)
- "Check the weather every morning" \u2192 isolated (self-contained task)
- "Follow up on my request" \u2192 group (needs to know what was requested)
- "Generate a daily report" \u2192 isolated (just needs instructions in prompt)

MESSAGING BEHAVIOR - The task agent's output is sent to the user or group. It can also use send_message for immediate delivery, or wrap output in <internal> tags to suppress it. Include guidance in the prompt about whether the agent should:
\u2022 Always send a message (e.g., reminders, daily briefings)
\u2022 Only send a message when there's something to report (e.g., "notify me if...")
\u2022 Never send a message (background maintenance tasks)

SCHEDULE VALUE FORMAT (all times are LOCAL timezone):
\u2022 cron: Standard cron expression (e.g., "*/5 * * * *" for every 5 minutes, "0 9 * * *" for daily at 9am LOCAL time)
\u2022 interval: Milliseconds between runs (e.g., "300000" for 5 minutes, "3600000" for 1 hour)
\u2022 once: Local time WITHOUT "Z" suffix (e.g., "2026-02-01T15:30:00"). Do NOT use UTC/Z suffix.`,
  {
    prompt: z.string().describe('What the agent should do when the task runs. For isolated mode, include all necessary context here.'),
    schedule_type: z.enum(['cron', 'interval', 'once']).describe('cron=recurring at specific times, interval=recurring every N ms, once=run once at specific time'),
    schedule_value: z.string().describe('cron: "*/5 * * * *" | interval: milliseconds like "300000" | once: local timestamp like "2026-02-01T15:30:00" (no Z suffix!)'),
    context_mode: z.enum(['group', 'isolated']).default('group').describe('group=runs with chat history and memory, isolated=fresh session (include context in prompt)'),
    target_group_jid: z.string().optional().describe('(Main group only) JID of the group to schedule the task for. Defaults to the current group.'),
  },
  async (args) => {
    // Validate schedule_value before writing IPC
    if (args.schedule_type === 'cron') {
      try {
        CronExpressionParser.parse(args.schedule_value);
      } catch {
        return {
          content: [{ type: 'text' as const, text: `Invalid cron: "${args.schedule_value}". Use format like "0 9 * * *" (daily 9am) or "*/5 * * * *" (every 5 min).` }],
          isError: true,
        };
      }
    } else if (args.schedule_type === 'interval') {
      const ms = parseInt(args.schedule_value, 10);
      if (isNaN(ms) || ms <= 0) {
        return {
          content: [{ type: 'text' as const, text: `Invalid interval: "${args.schedule_value}". Must be positive milliseconds (e.g., "300000" for 5 min).` }],
          isError: true,
        };
      }
    } else if (args.schedule_type === 'once') {
      if (/[Zz]$/.test(args.schedule_value) || /[+-]\d{2}:\d{2}$/.test(args.schedule_value)) {
        return {
          content: [{ type: 'text' as const, text: `Timestamp must be local time without timezone suffix. Got "${args.schedule_value}" — use format like "2026-02-01T15:30:00".` }],
          isError: true,
        };
      }
      const date = new Date(args.schedule_value);
      if (isNaN(date.getTime())) {
        return {
          content: [{ type: 'text' as const, text: `Invalid timestamp: "${args.schedule_value}". Use local time format like "2026-02-01T15:30:00".` }],
          isError: true,
        };
      }
    }

    // Non-main groups can only schedule for themselves
    const targetJid = isMain && args.target_group_jid ? args.target_group_jid : chatJid;

    const data = {
      type: 'schedule_task',
      prompt: args.prompt,
      schedule_type: args.schedule_type,
      schedule_value: args.schedule_value,
      context_mode: args.context_mode || 'group',
      targetJid,
      createdBy: groupFolder,
      timestamp: new Date().toISOString(),
    };

    const filename = writeIpcFile(TASKS_DIR, data);

    return {
      content: [{ type: 'text' as const, text: `Task scheduled (${filename}): ${args.schedule_type} - ${args.schedule_value}` }],
    };
  },
);

server.tool(
  'list_tasks',
  "List all scheduled tasks. From main: shows all tasks. From other groups: shows only that group's tasks.",
  {},
  async () => {
    const tasksFile = path.join(IPC_DIR, 'current_tasks.json');

    try {
      if (!fs.existsSync(tasksFile)) {
        return { content: [{ type: 'text' as const, text: 'No scheduled tasks found.' }] };
      }

      const allTasks = JSON.parse(fs.readFileSync(tasksFile, 'utf-8'));

      const tasks = isMain
        ? allTasks
        : allTasks.filter((t: { groupFolder: string }) => t.groupFolder === groupFolder);

      if (tasks.length === 0) {
        return { content: [{ type: 'text' as const, text: 'No scheduled tasks found.' }] };
      }

      const formatted = tasks
        .map(
          (t: { id: string; prompt: string; schedule_type: string; schedule_value: string; status: string; next_run: string }) =>
            `- [${t.id}] ${t.prompt.slice(0, 50)}... (${t.schedule_type}: ${t.schedule_value}) - ${t.status}, next: ${t.next_run || 'N/A'}`,
        )
        .join('\n');

      return { content: [{ type: 'text' as const, text: `Scheduled tasks:\n${formatted}` }] };
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `Error reading tasks: ${err instanceof Error ? err.message : String(err)}` }],
      };
    }
  },
);

server.tool(
  'pause_task',
  'Pause a scheduled task. It will not run until resumed.',
  { task_id: z.string().describe('The task ID to pause') },
  async (args) => {
    const data = {
      type: 'pause_task',
      taskId: args.task_id,
      groupFolder,
      isMain,
      timestamp: new Date().toISOString(),
    };

    writeIpcFile(TASKS_DIR, data);

    return { content: [{ type: 'text' as const, text: `Task ${args.task_id} pause requested.` }] };
  },
);

server.tool(
  'resume_task',
  'Resume a paused task.',
  { task_id: z.string().describe('The task ID to resume') },
  async (args) => {
    const data = {
      type: 'resume_task',
      taskId: args.task_id,
      groupFolder,
      isMain,
      timestamp: new Date().toISOString(),
    };

    writeIpcFile(TASKS_DIR, data);

    return { content: [{ type: 'text' as const, text: `Task ${args.task_id} resume requested.` }] };
  },
);

server.tool(
  'cancel_task',
  'Cancel and delete a scheduled task.',
  { task_id: z.string().describe('The task ID to cancel') },
  async (args) => {
    const data = {
      type: 'cancel_task',
      taskId: args.task_id,
      groupFolder,
      isMain,
      timestamp: new Date().toISOString(),
    };

    writeIpcFile(TASKS_DIR, data);

    return { content: [{ type: 'text' as const, text: `Task ${args.task_id} cancellation requested.` }] };
  },
);

server.tool(
  'register_group',
  `Register a new WhatsApp group so the agent can respond to messages there. Main group only.

Use available_groups.json to find the JID for a group. The folder name should be lowercase with hyphens (e.g., "family-chat").`,
  {
    jid: z.string().describe('The WhatsApp JID (e.g., "120363336345536173@g.us")'),
    name: z.string().describe('Display name for the group'),
    folder: z.string().describe('Folder name for group files (lowercase, hyphens, e.g., "family-chat")'),
    trigger: z.string().describe('Trigger word (e.g., "@Andy")'),
  },
  async (args) => {
    if (!isMain) {
      return {
        content: [{ type: 'text' as const, text: 'Only the main group can register new groups.' }],
        isError: true,
      };
    }

    const data = {
      type: 'register_group',
      jid: args.jid,
      name: args.name,
      folder: args.folder,
      trigger: args.trigger,
      timestamp: new Date().toISOString(),
    };

    writeIpcFile(TASKS_DIR, data);

    return {
      content: [{ type: 'text' as const, text: `Group "${args.name}" registered. It will start receiving messages immediately.` }],
    };
  },
);

server.tool(
  'drive_upload',
  'Upload a file from the workspace to Google Drive. Creates parent folders automatically.',
  {
    file_path: z.string().describe('Path to the file in the workspace (e.g., /workspace/group/report.xlsx)'),
    drive_folder_path: z.string().describe('Drive folder path (e.g., "2026-03/Reports")'),
    file_name: z.string().optional().describe('Override filename on Drive (defaults to source filename)'),
  },
  async (args) => {
    const requestId = generateRequestId('gw-upload');
    writeIpcFile(TASKS_DIR, {
      type: 'gw_drive_upload',
      requestId,
      filePath: args.file_path,
      driveFolderPath: args.drive_folder_path,
      fileName: args.file_name,
      groupFolder,
      timestamp: new Date().toISOString(),
    });

    const result = await waitForGwResult(requestId);
    return {
      content: [{ type: 'text' as const, text: result.success
        ? `${result.message}\n${JSON.stringify(result.data)}`
        : result.message }],
      isError: !result.success,
    };
  },
);

server.tool(
  'drive_download',
  'Download a file from Google Drive to the workspace.',
  {
    file_id: z.string().describe('Google Drive file ID'),
    dest_path: z.string().describe('Destination path in workspace (e.g., /workspace/group/existing-report.xlsx)'),
  },
  async (args) => {
    const requestId = generateRequestId('gw-download');
    writeIpcFile(TASKS_DIR, {
      type: 'gw_drive_download',
      requestId,
      fileId: args.file_id,
      destPath: args.dest_path,
      groupFolder,
      timestamp: new Date().toISOString(),
    });

    const result = await waitForGwResult(requestId);
    return {
      content: [{ type: 'text' as const, text: result.success
        ? `${result.message}\n${JSON.stringify(result.data)}`
        : result.message }],
      isError: !result.success,
    };
  },
);

server.tool(
  'drive_ensure_folder',
  'Create a folder path on Google Drive if it does not exist.',
  {
    folder_path: z.string().describe('Folder path to create (e.g., "2026-03/Reports")'),
  },
  async (args) => {
    const requestId = generateRequestId('gw-folder');
    writeIpcFile(TASKS_DIR, {
      type: 'gw_drive_ensure_folder',
      requestId,
      folderPath: args.folder_path,
      groupFolder,
      timestamp: new Date().toISOString(),
    });

    const result = await waitForGwResult(requestId);
    return {
      content: [{ type: 'text' as const, text: result.success
        ? `${result.message}\n${JSON.stringify(result.data)}`
        : result.message }],
      isError: !result.success,
    };
  },
);

server.tool(
  'calendar_check',
  'Check Google Calendar availability. Returns busy and free slots for a date range (9am-6pm workdays).',
  {
    start_date: z.string().describe('Start date (ISO format, e.g., "2026-03-01")'),
    end_date: z.string().describe('End date (ISO format, e.g., "2026-03-08")'),
  },
  async (args) => {
    const requestId = generateRequestId('gw-cal-check');
    writeIpcFile(TASKS_DIR, {
      type: 'gw_calendar_check',
      requestId,
      startDate: args.start_date,
      endDate: args.end_date,
      groupFolder,
      timestamp: new Date().toISOString(),
    });

    const result = await waitForGwResult(requestId);
    return {
      content: [{ type: 'text' as const, text: result.success
        ? `${result.message}\n${JSON.stringify(result.data)}`
        : result.message }],
      isError: !result.success,
    };
  },
);

server.tool(
  'calendar_create',
  'Create a Google Calendar event.',
  {
    title: z.string().describe('Event title'),
    start: z.string().describe('Start time (ISO format)'),
    end: z.string().describe('End time (ISO format)'),
    attendees: z.array(z.string()).optional().describe('List of attendee email addresses'),
    description: z.string().optional().describe('Event description'),
  },
  async (args) => {
    const requestId = generateRequestId('gw-cal-create');
    writeIpcFile(TASKS_DIR, {
      type: 'gw_calendar_create',
      requestId,
      title: args.title,
      start: args.start,
      end: args.end,
      attendees: args.attendees,
      description: args.description,
      groupFolder,
      timestamp: new Date().toISOString(),
    });

    const result = await waitForGwResult(requestId);
    return {
      content: [{ type: 'text' as const, text: result.success
        ? `${result.message}\n${JSON.stringify(result.data)}`
        : result.message }],
      isError: !result.success,
    };
  },
);

server.tool(
  'gmail_send_reply',
  'Send a reply to a Gmail thread. Main group only.',
  {
    thread_id: z.string().describe('Gmail thread ID to reply to'),
    to: z.string().describe('Recipient email address'),
    subject: z.string().describe('Email subject (without Re: prefix)'),
    body: z.string().describe('Reply body text'),
  },
  async (args) => {
    if (!isMain) {
      return {
        content: [{ type: 'text' as const, text: 'Only the main group can send Gmail replies.' }],
        isError: true,
      };
    }

    const requestId = generateRequestId('gw-gmail-reply');
    writeIpcFile(TASKS_DIR, {
      type: 'gw_gmail_send_reply',
      requestId,
      threadId: args.thread_id,
      to: args.to,
      subject: args.subject,
      body: args.body,
      groupFolder,
      timestamp: new Date().toISOString(),
    });

    const result = await waitForGwResult(requestId);
    return {
      content: [{ type: 'text' as const, text: result.success
        ? `${result.message}\n${JSON.stringify(result.data)}`
        : result.message }],
      isError: !result.success,
    };
  },
);

// ─── Discovery Engine Tools ───

const DISCOVERY_DIR = '/workspace/discovery';

server.tool(
  'report_discovery_signal',
  `Report something you learned about the user's work life during conversation. Use this when the user describes:
• A workflow (e.g., "I send a weekly report every Monday")
• A pain point (e.g., "I spend hours copying data from sheets")
• A communication pattern (e.g., "I email the team every Friday")
• A decision or preference (e.g., "I prefer summaries over details")

This information helps build the user's profile so you can proactively help them.`,
  {
    signal_type: z.enum(['workflow', 'pain_point', 'communication', 'decision_input']).describe('Type of discovery'),
    data: z.record(z.string(), z.unknown()).describe('Signal data. For workflow: {name, frequency, sources, destinations, steps, estimatedTimeMinutes}. For pain_point: {area, severity, statedEvidence, automationPotential}. For communication: {recipients, frequency, type, format, subjectPattern}. For decision_input: {topic, preference}'),
  },
  async (args) => {
    writeIpcFile(TASKS_DIR, {
      type: 'discovery_signal',
      signalType: args.signal_type,
      data: args.data,
      groupFolder,
      timestamp: new Date().toISOString(),
    });

    return { content: [{ type: 'text' as const, text: `Discovery signal recorded: ${args.signal_type}` }] };
  },
);

server.tool(
  'report_behavioral_signal',
  `Report a behavioral observation about the user. Use this when you notice:
• The user edited your output in a consistent way (edit pattern)
• Response timing suggests priority level (response_time)
• A recurring pattern you detected (pattern_detected)
• A contradiction between what was stated and what you observe (contradiction)`,
  {
    signal_type: z.enum(['edit', 'response_time', 'pattern_detected', 'contradiction']).describe('Type of behavioral signal'),
    data: z.record(z.string(), z.unknown()).describe('Signal data. For edit: {automation, field, userPreference}. For response_time: {automation, medianResponseSeconds, priorityInference}. For pattern_detected: {type, resource, day, occurrences}. For contradiction: {stated, observed, observationPeriodDays}'),
  },
  async (args) => {
    writeIpcFile(TASKS_DIR, {
      type: 'behavioral_signal',
      signalType: args.signal_type,
      data: args.data,
      groupFolder,
      timestamp: new Date().toISOString(),
    });

    return { content: [{ type: 'text' as const, text: `Behavioral signal recorded: ${args.signal_type}` }] };
  },
);

server.tool(
  'get_discovery_profile',
  'Read the current discovery profile for this group. Shows discovered workflows, pain points, communication patterns, and domain coverage. Use this at the start of conversations to understand what you already know about the user.',
  {},
  async () => {
    const profilePath = path.join(DISCOVERY_DIR, 'profile.json');
    try {
      if (!fs.existsSync(profilePath)) {
        return { content: [{ type: 'text' as const, text: 'No discovery profile found yet. This is a new user.' }] };
      }
      const profile = JSON.parse(fs.readFileSync(profilePath, 'utf-8'));
      return { content: [{ type: 'text' as const, text: JSON.stringify(profile, null, 2) }] };
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `Error reading profile: ${err instanceof Error ? err.message : String(err)}` }],
        isError: true,
      };
    }
  },
);

server.tool(
  'get_environment_scan',
  "Read the environment scan results. Shows the user's Google Sheets, Gmail contacts/patterns, and calendar events. Use this to understand the user's digital environment.",
  {},
  async () => {
    const scanPath = path.join(DISCOVERY_DIR, 'environment.json');
    try {
      if (!fs.existsSync(scanPath)) {
        return { content: [{ type: 'text' as const, text: 'No environment scan results yet. Scan may still be running.' }] };
      }
      const scan = JSON.parse(fs.readFileSync(scanPath, 'utf-8'));
      return { content: [{ type: 'text' as const, text: JSON.stringify(scan, null, 2) }] };
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `Error reading scan: ${err instanceof Error ? err.message : String(err)}` }],
        isError: true,
      };
    }
  },
);

// Start the stdio transport
const transport = new StdioServerTransport();
await server.connect(transport);
