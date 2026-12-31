import { spawn, type ChildProcess } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { killProcessTree } from "../commands/processTree.js";
import { prepareChildEnvironment } from "../commands/nodeExecutor.js";
import { DefaultCommandPolicy, hasUnquotedForbiddenChars } from "../commands/policy.js";
import { resolveTrustedExecutable, rewriteCommandExecutable } from "../commands/executableResolver.js";
import { sanitizeCommandOutput, sliceUnicodeSafe } from "../commands/outputSanitizer.js";
import { createPrivateTempDir } from "../tools/pathUtils.js";
import type { CommandPolicy } from "../commands/types.js";

let cachedTestTasksDir: string | null = null;

export type BackgroundTaskStatus = "running" | "exited" | "killed" | "failed";

export interface TaskRecord {
  id: string;
  command: string;
  cwd: string;
  pid: number | null;
  status: BackgroundTaskStatus;
  exitCode: number | null;
  startedAt: number;
  endedAt: number | null;
  logFile: string;
  bytesLogged?: number;
  lastOutputAt?: number;
  port?: number;
  error?: string;
}

const URL_PORT_REGEX =
  /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]|\[0:0:0:0:0:0:0:1\]):(\d{2,5})\b/i;
const PHRASE_PORT_REGEX =
  /(?:listening(?:\s+on)?(?:\s+port)?|started(?:\s+server)?\s+on(?:\s+[^:\n]+:)?|running(?:\s+at)?\s+[^:\n]+:|port[:\s]+)(\d{2,5})\b/i;
const SGR_ANSI_REGEX = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

export function detectListeningPort(rawLine: string): number | undefined {
  const cleanLine = sanitizeCommandOutput(rawLine).text.replace(SGR_ANSI_REGEX, "").trim();
  if (!cleanLine || /\b(?:ECONNREFUSED|EADDRINUSE|already in use)\b/i.test(cleanLine)) {
    return undefined;
  }

  const urlMatch = URL_PORT_REGEX.exec(cleanLine);
  const candidate = urlMatch?.[1] ?? PHRASE_PORT_REGEX.exec(cleanLine)?.[1];
  if (!candidate) return undefined;

  const port = Number(candidate);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return undefined;
  }
  return port;
}

export interface WaitTaskResult {
  found: boolean;
  task?: TaskRecord;
  timedOut: boolean;
  aborted?: boolean;
  elapsedMs: number;
}

export interface TaskManagerOptions {
  logDir?: string;
  policy?: CommandPolicy;
  maxRingBufferLines?: number;
}

export interface SendInputResult {
  success: boolean;
  error?: string;
}

export interface KillTaskResult {
  success: boolean;
  message?: string;
  error?: string;
}

export class TaskManager {
  private counter = 0;
  private readonly tasks = new Map<string, TaskRecord>();
  private readonly processes = new Map<string, ChildProcess>();
  private readonly ringBuffers = new Map<string, string[]>();
  private readonly logStreams = new Map<string, fs.WriteStream>();
  private readonly waiters = new Map<string, Set<() => void>>();
  private readonly changeListeners = new Set<() => void>();
  private readonly logDir: string;
  private readonly policy: CommandPolicy;
  private readonly maxRingBufferLines: number;

  constructor(options?: TaskManagerOptions) {
    const defaultLogDir =
      process.env.VITEST || process.env.NODE_ENV === "test"
        ? (!cachedTestTasksDir || !fs.existsSync(cachedTestTasksDir)
            ? (cachedTestTasksDir = createPrivateTempDir("fecode-test-tasks-"))
            : cachedTestTasksDir)
        : process.platform === "win32" && process.env.APPDATA
          ? path.join(process.env.APPDATA, "fecode", "tasks")
          : path.join(os.homedir(), ".fecode", "tasks");
    this.logDir = options?.logDir ?? defaultLogDir;
    this.policy = options?.policy ?? new DefaultCommandPolicy();
    this.maxRingBufferLines = options?.maxRingBufferLines ?? 1000;

    // Register cleanup on process exit
    const exitHandler = () => {
      this.cleanupAllSync();
    };
    process.once("exit", exitHandler);
  }

  public async spawn(
    command: string,
    options: { cwd: string; signal?: AbortSignal }
  ): Promise<TaskRecord> {
    if (options.signal?.aborted) {
      throw new Error("Command execution aborted.");
    }

    const decision = this.policy.validate(command);
    if (decision.type === "denied") {
      throw new Error(`${decision.code}: ${decision.reason}`);
    }

    const executable = decision.executable!;
    const args = decision.args || [];
    const childEnv = prepareChildEnvironment();

    const BATCH_EXECUTABLES = new Set(["npm", "npx", "pnpm", "yarn", "bun"]);
    const useShell =
      process.platform === "win32" && BATCH_EXECUTABLES.has(executable.toLowerCase());

    // cmd.exe (used below via shell:true for Windows batch executables) does not
    // honor single quotes as a quoting mechanism, unlike the shell:false argv path.
    // Re-scan with that relaxed-quoting assumption removed so that content like
    // 'x & del /s /q C:\' cannot smuggle a shell metacharacter past policy.validate().
    if (useShell && hasUnquotedForbiddenChars(command.trim(), { honorSingleQuotes: false })) {
      throw new Error(
        "UNSUPPORTED_SHELL_SYNTAX: Command contains shell metacharacters that cannot be safely quoted for Windows batch execution."
      );
    }

    const taskId = `task-${++this.counter}`;
    fs.mkdirSync(this.logDir, { recursive: true, mode: 0o700 });
    const logSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const logFile = path.join(this.logDir, `${taskId}-${logSuffix}.log`);
    const logFd = fs.openSync(
      logFile,
      fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL,
      0o600
    );
    const logStream = fs.createWriteStream(logFile, { fd: logFd, flags: "a" });

    // CRITICAL: Prevent unhandled stream error events (e.g. if file is unlinked during test teardown)
    logStream.on("error", () => {
      // Suppress unhandled stream error
    });
    this.logStreams.set(taskId, logStream);

    const ringBuffer: string[] = [];
    this.ringBuffers.set(taskId, ringBuffer);

    let child: ChildProcess;
    try {
      const resolvedExec = resolveTrustedExecutable(executable, options.cwd, childEnv);
      if (useShell) {
        const safeCommand = rewriteCommandExecutable(command, resolvedExec);
        child = spawn(safeCommand, [], {
          cwd: options.cwd,
          env: childEnv,
          shell: true,
          windowsHide: true,
          stdio: ["pipe", "pipe", "pipe"]
        });
      } else {
        child = spawn(resolvedExec, args, {
          cwd: options.cwd,
          env: childEnv,
          shell: false,
          detached: process.platform !== "win32",
          windowsHide: true,
          stdio: ["pipe", "pipe", "pipe"]
        });
      }
    } catch (err: unknown) {
      logStream.end();
      const errorMsg = err instanceof Error ? err.message : String(err);
      const failedRecord: TaskRecord = {
        id: taskId,
        command,
        cwd: options.cwd,
        pid: null,
        status: "failed",
        exitCode: null,
        startedAt: Date.now(),
        endedAt: Date.now(),
        logFile,
        error: `Failed to spawn process: ${errorMsg}`
      };
      this.tasks.set(taskId, failedRecord);
      return failedRecord;
    }

    const record: TaskRecord = {
      id: taskId,
      command,
      cwd: options.cwd,
      pid: child.pid ?? null,
      status: "running",
      exitCode: null,
      startedAt: Date.now(),
      endedAt: null,
      logFile,
      bytesLogged: 0
    };

    this.tasks.set(taskId, record);
    this.processes.set(taskId, child);
    this.notifyChangeListeners();

    const appendToBuffer = (data: Buffer | string) => {
      const text = data.toString();
      record.bytesLogged = (record.bytesLogged ?? 0) + Buffer.byteLength(text, "utf8");
      record.lastOutputAt = Date.now();
      const lines = text.split(/\r?\n/);
      let portUpdated = false;
      for (const line of lines) {
        if (line) {
          ringBuffer.push(line);
          if (ringBuffer.length > this.maxRingBufferLines) {
            ringBuffer.shift();
          }
          if (record.status === "running" && record.port === undefined) {
            const detected = detectListeningPort(line);
            if (detected !== undefined) {
              record.port = detected;
              portUpdated = true;
            }
          }
        }
      }
      if (portUpdated) {
        this.notifyChangeListeners();
      }
    };

    if (child.stdout) {
      child.stdout.on("data", (chunk: Buffer) => {
        if (!logStream.destroyed && logStream.writable) {
          try {
            logStream.write(chunk);
          } catch {
            // Ignore write errors
          }
        }
        appendToBuffer(chunk);
      });
    }

    if (child.stderr) {
      child.stderr.on("data", (chunk: Buffer) => {
        if (!logStream.destroyed && logStream.writable) {
          try {
            logStream.write(chunk);
          } catch {
            // Ignore write errors
          }
        }
        appendToBuffer(chunk);
      });
    }

    child.on("error", (err: Error) => {
      if (record.status === "running") {
        record.status = "failed";
        record.error = err.message;
        record.endedAt = Date.now();
      }
      if (!logStream.destroyed) {
        try {
          logStream.end();
        } catch {
          // Ignore
        }
      }
      this.notifyWaiters(taskId);
      this.notifyChangeListeners();
    });

    child.on("close", (code: number | null) => {
      if (record.status === "running") {
        record.status = "exited";
        record.exitCode = code;
        record.endedAt = Date.now();
      }
      if (!logStream.destroyed) {
        try {
          logStream.end();
        } catch {
          // Ignore
        }
      }
      this.notifyWaiters(taskId);
      this.notifyChangeListeners();
    });

    if (options.signal) {
      options.signal.addEventListener(
        "abort",
        () => {
          this.kill(taskId).catch(() => {});
        },
        { once: true }
      );
    }

    return record;
  }

  public getLogDir(): string {
    return this.logDir;
  }

  private notifyWaiters(taskId: string): void {
    const callbacks = this.waiters.get(taskId);
    if (!callbacks) return;
    this.waiters.delete(taskId);
    for (const cb of callbacks) {
      try {
        cb();
      } catch {
        // Ignore waiter errors
      }
    }
  }

  public async wait(
    taskId: string,
    options: { timeoutMs?: number; signal?: AbortSignal } = {}
  ): Promise<WaitTaskResult> {
    const task = this.tasks.get(taskId);
    if (!task) {
      return { found: false, timedOut: false, elapsedMs: 0 };
    }
    if (task.status !== "running") {
      return { found: true, task, timedOut: false, elapsedMs: 0 };
    }
    if (options.signal?.aborted) {
      return { found: true, task, timedOut: false, aborted: true, elapsedMs: 0 };
    }

    const timeoutMs = Math.max(50, Math.min(options.timeoutMs ?? 30_000, 300_000));
    const startMs = Date.now();

    return new Promise<WaitTaskResult>((resolve) => {
      if (this.tasks.get(taskId)?.status !== "running") {
        resolve({
          found: true,
          task: this.tasks.get(taskId),
          timedOut: false,
          elapsedMs: Date.now() - startMs
        });
        return;
      }

      let settled = false;
      const timer = setTimeout(() => finish(true, false), timeoutMs);

      const finish = (timedOut: boolean, aborted = false) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (options.signal) {
          options.signal.removeEventListener("abort", onAbort);
        }
        const set = this.waiters.get(taskId);
        if (set) {
          set.delete(onTaskDone);
          if (set.size === 0) this.waiters.delete(taskId);
        }
        resolve({
          found: true,
          task: this.tasks.get(taskId),
          timedOut,
          ...(aborted ? { aborted: true } : {}),
          elapsedMs: Date.now() - startMs
        });
      };

      const onTaskDone = () => finish(false, false);
      const onAbort = () => finish(false, true);

      let set = this.waiters.get(taskId);
      if (!set) {
        set = new Set();
        this.waiters.set(taskId, set);
      }
      set.add(onTaskDone);

      if (options.signal) {
        options.signal.addEventListener("abort", onAbort, { once: true });
      }
    });
  }

  public subscribe(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  public listRunning(): TaskRecord[] {
    const running: TaskRecord[] = [];
    for (const task of this.tasks.values()) {
      if (task.status === "running") {
        running.push({ ...task });
      }
    }
    return running;
  }

  private notifyChangeListeners(): void {
    for (const listener of this.changeListeners) {
      try {
        listener();
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  public list(): TaskRecord[] {
    return Array.from(this.tasks.values());
  }

  public get(taskId: string): TaskRecord | undefined {
    return this.tasks.get(taskId);
  }

  public getTailOutput(taskId: string, lines = 100): string {
    const buffer = this.ringBuffers.get(taskId);
    if (!buffer || buffer.length === 0) {
      return "";
    }
    const boundedLines = Math.max(1, Math.min(Math.floor(lines) || 100, 500));
    const raw = buffer.slice(-boundedLines).join("\n");
    const sanitized = sanitizeCommandOutput(raw).text;
    return sliceUnicodeSafe(sanitized, 16 * 1024).text;
  }

  public async sendInput(taskId: string, input: string): Promise<SendInputResult> {
    const task = this.tasks.get(taskId);
    if (!task) {
      return { success: false, error: `TASK_NOT_FOUND: Task '${taskId}' does not exist.` };
    }

    if (task.status !== "running") {
      return {
        success: false,
        error: `TASK_NOT_WRITABLE: Task '${taskId}' is in status '${task.status}'.`
      };
    }

    const child = this.processes.get(taskId);
    if (!child || !child.stdin || !child.stdin.writable) {
      return {
        success: false,
        error: `TASK_NOT_WRITABLE: stdin for task '${taskId}' is not available or closed.`
      };
    }

    return new Promise<SendInputResult>((resolve) => {
      child.stdin!.write(input, "utf-8", (err) => {
        if (err) {
          resolve({ success: false, error: err.message });
        } else {
          resolve({ success: true });
        }
      });
    });
  }

  public async kill(taskId: string): Promise<KillTaskResult> {
    const task = this.tasks.get(taskId);
    if (!task) {
      return { success: false, error: `TASK_NOT_FOUND: Task '${taskId}' does not exist.` };
    }

    if (task.status !== "running") {
      const stream = this.logStreams.get(taskId);
      if (stream && !stream.destroyed) {
        try {
          stream.destroy();
        } catch {
          // Ignore
        }
      }
      return { success: true, message: `Task '${taskId}' is already in status '${task.status}'.` };
    }

    const child = this.processes.get(taskId);
    if (child) {
      try {
        killProcessTree(child, "SIGKILL");
        child.kill("SIGKILL");
      } catch {
        // Ignore
      }
    }

    task.status = "killed";
    task.endedAt = Date.now();
    this.notifyWaiters(taskId);
    this.notifyChangeListeners();

    const stream = this.logStreams.get(taskId);
    if (stream && !stream.destroyed) {
      try {
        stream.destroy();
      } catch {
        // Ignore
      }
    }

    return { success: true };
  }

  public async cleanupAll(): Promise<void> {
    for (const [, child] of this.processes.entries()) {
      try {
        killProcessTree(child, "SIGKILL");
        child.kill("SIGKILL");
      } catch {
        // Ignore
      }
    }
    for (const stream of this.logStreams.values()) {
      try {
        if (!stream.destroyed) {
          stream.destroy();
        }
      } catch {
        // Ignore
      }
    }
    let changed = false;
    for (const task of this.tasks.values()) {
      if (task.status === "running") {
        task.status = "killed";
        task.endedAt = Date.now();
        changed = true;
      }
    }
    if (changed) {
      this.notifyChangeListeners();
    }
  }

  private cleanupAllSync(): void {
    for (const [taskId, child] of this.processes.entries()) {
      try {
        killProcessTree(child, "SIGKILL");
        child.kill("SIGKILL");
      } catch {
        // Ignore
      }
      const stream = this.logStreams.get(taskId);
      if (stream && !stream.destroyed) {
        try {
          stream.destroy();
        } catch {
          // Ignore
        }
      }
    }
    let changed = false;
    for (const task of this.tasks.values()) {
      if (task.status === "running") {
        task.status = "killed";
        task.endedAt = Date.now();
        changed = true;
      }
    }
    if (changed) {
      this.notifyChangeListeners();
    }
  }
}

let globalTaskManager: TaskManager | null = null;

export function getGlobalTaskManager(options?: TaskManagerOptions): TaskManager {
  if (!globalTaskManager) {
    globalTaskManager = new TaskManager(options);
  }
  return globalTaskManager;
}
