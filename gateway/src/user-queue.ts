import { ChildProcess, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { CONTAINER_TIMEOUT_MS, CONTAINER_IDLE_TIMEOUT_MS } from './config.js';
import {
  spawnContainer,
  DATA_DIR,
  OUTPUT_START_MARKER,
  OUTPUT_END_MARKER,
  type ContainerOutput,
} from './containers.js';

type OutputCallback = (userId: string, output: ContainerOutput) => Promise<void>;

interface UserState {
  active: boolean;
  idleWaiting: boolean;
  process: ChildProcess | null;
  containerName: string | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
  hardTimer: ReturnType<typeof setTimeout> | null;
  parseBuffer: string;
}

export class UserQueue {
  private users = new Map<string, UserState>();
  private onOutput: OutputCallback;

  constructor(onOutput: OutputCallback) {
    this.onOutput = onOutput;
  }

  private getUser(userId: string): UserState {
    let state = this.users.get(userId);
    if (!state) {
      state = {
        active: false,
        idleWaiting: false,
        process: null,
        containerName: null,
        idleTimer: null,
        hardTimer: null,
        parseBuffer: '',
      };
      this.users.set(userId, state);
    }
    return state;
  }

  /**
   * Send a message to the user's agent. Spawns a new container if needed,
   * or forwards via IPC if one is already running.
   */
  sendMessage(userId: string, text: string): void {
    const state = this.getUser(userId);

    if (state.active) {
      // Container is running — forward via IPC
      this.writeIpcMessage(userId, text);
      state.idleWaiting = false;
      this.resetIdleTimer(userId);
      return;
    }

    // No active container — spawn one
    this.spawnForUser(userId, text);
  }

  private spawnForUser(userId: string, text: string): void {
    const state = this.getUser(userId);
    const result = spawnContainer(userId, text);
    if (!result) {
      console.error(`Failed to spawn container for user ${userId.slice(0, 8)}`);
      this.onOutput(userId, { status: 'error', result: null, error: 'Failed to spawn container' })
        .catch(err => console.error('onOutput error:', err));
      return;
    }

    state.active = true;
    state.idleWaiting = false;
    state.process = result.process;
    state.containerName = result.containerName;
    state.parseBuffer = '';

    // Attach stdout parser for streaming output
    result.process.stdout!.on('data', (data) => {
      this.handleStdout(userId, data.toString());
    });

    result.process.stderr!.on('data', (data) => {
      // Log stderr for debugging but don't treat as output
      const lines = data.toString().trim().split('\n');
      for (const line of lines) {
        if (line) console.log(`[container:${userId.slice(0, 8)}] ${line}`);
      }
    });

    // Hard timeout — safety net, resets on each output
    this.resetHardTimer(userId);

    // Handle container exit
    result.process.on('close', (code) => {
      console.log(`Container ${state.containerName} exited with code ${code}`);
      this.clearTimers(userId);
      state.active = false;
      state.idleWaiting = false;
      state.process = null;
      state.containerName = null;
      state.parseBuffer = '';
    });
  }

  private handleStdout(userId: string, chunk: string): void {
    const state = this.getUser(userId);
    state.parseBuffer += chunk;

    let startIdx: number;
    while ((startIdx = state.parseBuffer.indexOf(OUTPUT_START_MARKER)) !== -1) {
      const endIdx = state.parseBuffer.indexOf(OUTPUT_END_MARKER, startIdx);
      if (endIdx === -1) break;

      const jsonStr = state.parseBuffer.slice(
        startIdx + OUTPUT_START_MARKER.length,
        endIdx,
      ).trim();
      state.parseBuffer = state.parseBuffer.slice(endIdx + OUTPUT_END_MARKER.length);

      try {
        const output: ContainerOutput = JSON.parse(jsonStr);

        // Reset hard timeout on any output (activity detected)
        this.resetHardTimer(userId);

        if (output.result) {
          // Real output — send to Telegram
          this.onOutput(userId, output)
            .catch(err => console.error('onOutput error:', err));
        } else {
          // Null result = agent finished a query, now idle-waiting for IPC
          state.idleWaiting = true;
          this.startIdleTimer(userId);
        }
      } catch {
        console.warn(`Failed to parse container output for ${userId.slice(0, 8)}:`, jsonStr.slice(0, 200));
      }
    }
  }

  private writeIpcMessage(userId: string, text: string): void {
    const inputDir = path.join(DATA_DIR, 'users', userId, 'ipc', 'input');
    fs.mkdirSync(inputDir, { recursive: true });
    const filename = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}.json`;
    const filepath = path.join(inputDir, filename);
    const tempPath = `${filepath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify({ type: 'message', text }));
    fs.renameSync(tempPath, filepath);
    console.log(`IPC message written for user ${userId.slice(0, 8)}`);
  }

  private writeCloseSentinel(userId: string): void {
    const inputDir = path.join(DATA_DIR, 'users', userId, 'ipc', 'input');
    fs.mkdirSync(inputDir, { recursive: true });
    fs.writeFileSync(path.join(inputDir, '_close'), '');
    console.log(`Close sentinel written for user ${userId.slice(0, 8)}`);
  }

  private startIdleTimer(userId: string): void {
    const state = this.getUser(userId);
    if (state.idleTimer) clearTimeout(state.idleTimer);
    state.idleTimer = setTimeout(() => {
      if (state.active && state.idleWaiting) {
        console.log(`User ${userId.slice(0, 8)} container idle for ${CONTAINER_IDLE_TIMEOUT_MS}ms, sending close`);
        this.writeCloseSentinel(userId);
      }
    }, CONTAINER_IDLE_TIMEOUT_MS);
  }

  private resetIdleTimer(userId: string): void {
    const state = this.getUser(userId);
    if (state.idleTimer) {
      clearTimeout(state.idleTimer);
      state.idleTimer = null;
    }
  }

  private resetHardTimer(userId: string): void {
    const state = this.getUser(userId);
    if (state.hardTimer) clearTimeout(state.hardTimer);
    state.hardTimer = setTimeout(() => {
      if (state.active && state.containerName) {
        console.warn(`Container ${state.containerName} hard timeout after ${CONTAINER_TIMEOUT_MS}ms, killing`);
        spawn('docker', ['kill', state.containerName], { stdio: 'ignore' });
      }
    }, CONTAINER_TIMEOUT_MS);
  }

  private clearTimers(userId: string): void {
    const state = this.getUser(userId);
    if (state.idleTimer) { clearTimeout(state.idleTimer); state.idleTimer = null; }
    if (state.hardTimer) { clearTimeout(state.hardTimer); state.hardTimer = null; }
  }

  isActive(userId: string): boolean {
    return this.getUser(userId).active;
  }
}
