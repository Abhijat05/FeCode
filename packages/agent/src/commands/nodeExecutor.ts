import { spawn, type ChildProcess } from "child_process";
import { killProcessTree } from "./processTree.js";
import { DefaultCommandPolicy, hasUnquotedForbiddenChars } from "./policy.js";
import { resolveTrustedExecutable, rewriteCommandExecutable } from "./executableResolver.js";
import { sanitizeCommandOutput } from "./outputSanitizer.js";
import { isReadOnlyGitInspectCommand } from "./failureDetector.js";
import { cleanStaleGitLock } from "../git/gitLockUtils.js";
import { GitExecutionQueue } from "../git/gitQueue.js";
import type {
  CommandExecutionOptions,
  CommandExecutor,
  CommandPolicy,
  CommandResult
} from "./types.js";

const KNOWN_SENSITIVE_KEYS = new Set([
  "DATABASE_URL",
  "DB_URL",
  "MONGO_URI",
  "MONGODB_URI",
  "REDIS_URL",
  "POSTGRES_URL",
  "MYSQL_URL",
  "SSH_AUTH_SOCK",
  "SSH_AGENT_PID",
  "AWS_SESSION_TOKEN",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "OPENAI_API_KEY",
  "GEMINI_API_KEY",
  "ANTHROPIC_API_KEY",
  "SECRET_KEY"
]);

const SENSITIVE_KEY_PATTERN =
  /(?:_KEY|^KEY|_SECRET|^SECRET|_TOKEN|^TOKEN|_PASSWORD|^PASSWORD|_PASSWD|^PASSWD|AUTH|CREDENTIAL|PRIVATE)/i;

const DANGEROUS_CHILD_ENV_PATTERN =
  /^(?:LD_|DYLD_|NODE_OPTIONS$|NODE_EXTRA_CA_CERTS$|GIT_EXEC_PATH$|GIT_TEMPLATE_DIR$|GIT_CONFIG|GIT_SSH|GIT_ASKPASS$|GIT_EXTERNAL_DIFF$|BASH_ENV$|ENV$|ZDOTDIR$|PYTHONSTARTUP$|PYTHONPATH$|RUBYOPT$|PERL5OPT$)/i;

const SAFE_CHILD_ENV_KEYS = new Set([
  "PATH",
  "PATHEXT",
  "COMSPEC",
  "SYSTEMROOT",
  "SYSTEMDRIVE",
  "WINDIR",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "APPDATA",
  "LOCALAPPDATA",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "COMMONPROGRAMFILES",
  "COMMONPROGRAMFILES(X86)",
  "TEMP",
  "TMP",
  "TMPDIR",
  "TERM",
  "COLORTERM",
  "FORCE_COLOR",
  "NO_COLOR",
  "CI",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "LC_MESSAGES",
  "LC_NUMERIC",
  "LC_TIME",
  "TZ",
  "SHELL",
  "USER",
  "USERNAME",
  "LOGNAME",
  "OS",
  "NUMBER_OF_PROCESSORS",
  "PROCESSOR_ARCHITECTURE",
  "NODE_ENV",
  "VITEST",
  "PNPM_HOME",
  "BUN_INSTALL",
  "YARN_CACHE_FOLDER",
  "COREPACK_HOME",
  "XDG_CACHE_HOME",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_STATE_HOME",
  "NPM_CONFIG_CACHE",
  "NPM_CONFIG_PREFIX",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
]);

export function isSensitiveEnvKey(key: string): boolean {
  const upper = key.toUpperCase();
  if (KNOWN_SENSITIVE_KEYS.has(upper)) return true;
  if (SENSITIVE_KEY_PATTERN.test(upper)) {
    return true;
  }
  return false;
}

export function prepareChildEnvironment(
  overrides: Record<string, string> = {}
): Record<string, string> {
  const env: Record<string, string> = {};

  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (isSensitiveEnvKey(key) || DANGEROUS_CHILD_ENV_PATTERN.test(key)) continue;
    if (SAFE_CHILD_ENV_KEYS.has(key.toUpperCase())) {
      env[key] = value;
    }
  }

  for (const [key, value] of Object.entries(overrides)) {
    if (!isSensitiveEnvKey(key) && !DANGEROUS_CHILD_ENV_PATTERN.test(key)) {
      env[key] = value;
    }
  }

  if (process.platform === "win32") {
    // Prevent Windows CreateProcess/cmd.exe from searching cwd before PATH for bare executables
    env.NoDefaultCurrentDirectoryInExePath = "1";
  }

  return env;
}

export class NodeCommandExecutor implements CommandExecutor {
  private readonly policy: CommandPolicy;

  constructor(policy: CommandPolicy = new DefaultCommandPolicy()) {
    this.policy = policy;
  }

  async execute(
    command: string,
    options: CommandExecutionOptions
  ): Promise<CommandResult> {
    const decision = this.policy.validate(command);
    if (decision.type === "denied") {
      return {
        command,
        exitCode: null,
        stdout: "",
        stderr: "",
        timedOut: false,
        truncated: false,
        error: `${decision.code}: ${decision.reason}`
      };
    }

    const executable = decision.executable!;
    const args = decision.args || [];
    const timeoutMs = options.timeoutMs ?? 30000;
    const enableHeartbeat = options.enableHeartbeat ?? true;
    const maxTotalTimeoutMs =
      options.maxTotalTimeoutMs ?? Math.min(1_200_000, Math.max(timeoutMs * 2, 300_000));
    const maxOutputBytes = options.maxOutputBytes ?? 1024 * 1024;
    const childEnv = prepareChildEnvironment(options.env);
    const lowerExec = executable.toLowerCase();
    const isGit =
      lowerExec === "git" || lowerExec === "git.exe" || command.trim().startsWith("git ");
    const isReadOnlyGit = isGit && isReadOnlyGitInspectCommand(command);

    if (isGit) {
      // Prevent git pagers or credential prompts from blocking non-interactive agent runs
      childEnv.GIT_PAGER = "cat";
      childEnv.GIT_TERMINAL_PROMPT = "0";
    } else if (
      ["npm", "npx", "pnpm", "yarn", "bun"].includes(lowerExec) &&
      /\b(?:test|vitest|jest)\b/i.test(command) &&
      !childEnv.CI
    ) {
      // Force non-interactive test runner mode to prevent watch-mode hangs
      childEnv.CI = "true";
    }

    if (options.signal?.aborted) {
      if (isGit) {
        try {
          await cleanStaleGitLock(options.cwd, true);
        } catch {
          // Ignore cleanup failure
        }
      }
      return {
        command,
        exitCode: null,
        stdout: "",
        stderr: "",
        timedOut: false,
        truncated: false,
        error: "Command execution aborted."
      };
    }

    const runProcess = async (): Promise<CommandResult> => {
      if (options.signal?.aborted) {
        if (isGit) {
          try {
            await cleanStaleGitLock(options.cwd, true);
          } catch {
            // Ignore cleanup failure
          }
        }
        return {
          command,
          exitCode: null,
          stdout: "",
          stderr: "",
          timedOut: false,
          truncated: false,
          error: "Command execution aborted."
        };
      }

      return new Promise<CommandResult>((resolve) => {
        let child: ChildProcess;
      let timedOut = false;
      let timedOutDueToMaxLimit = false;
      let aborted = false;
      let truncated = false;

      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      let stdoutBytes = 0;
      let stderrBytes = 0;

      const BATCH_EXECUTABLES = new Set(["npm", "npx", "pnpm", "yarn", "bun"]);
      const useShell =
        process.platform === "win32" && BATCH_EXECUTABLES.has(executable.toLowerCase());

      // cmd.exe (used below via shell:true for Windows batch executables) does not
      // honor single quotes as a quoting mechanism, unlike the shell:false argv path.
      // Re-scan with that relaxed-quoting assumption removed so that content like
      // 'x & del /s /q C:\' cannot smuggle a shell metacharacter past policy.validate().
      if (useShell && hasUnquotedForbiddenChars(command.trim(), { honorSingleQuotes: false })) {
        resolve({
          command,
          exitCode: null,
          stdout: "",
          stderr: "",
          timedOut: false,
          truncated: false,
          error:
            "UNSUPPORTED_SHELL_SYNTAX: Command contains shell metacharacters that cannot be safely quoted for Windows batch execution."
        });
        return;
      }

      try {
        const resolvedExec = resolveTrustedExecutable(executable, options.cwd, childEnv);
        if (useShell) {
          // On Windows, batch executables (npm, npx, pnpm, yarn, bun) require the shell.
          // Resolve the absolute executable from PATH (excluding cwd) so cmd.exe cannot
          // hijack bare names via workspace-planted files.
          const safeCommand = rewriteCommandExecutable(command, resolvedExec);
          child = spawn(safeCommand, [], {
            cwd: options.cwd,
            env: childEnv,
            shell: true,
            windowsHide: true
          });
        } else {
          const spawnArgs = isReadOnlyGit
            ? [
                "-c",
                "core.fsmonitor=false",
                "-c",
                "protocol.ext.allow=never",
                "-c",
                "core.gitProxy=",
                ...args
              ]
            : args;
          child = spawn(resolvedExec, spawnArgs, {
            cwd: options.cwd,
            env: childEnv,
            shell: false,
            detached: process.platform !== "win32",
            windowsHide: true
          });
        }
      } catch (err: unknown) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        resolve({
          command,
          exitCode: null,
          stdout: "",
          stderr: "",
          timedOut: false,
          truncated: false,
          error: `Failed to spawn process: ${errorMsg}`
        });
        return;
      }

      let processClosed = false;
      child.on("close", () => {
        processClosed = true;
      });

      let timer: NodeJS.Timeout | null = null;
      const startTime = Date.now();

      const triggerTimeout = () => {
        timedOut = true;
        killProcessTree(child, "SIGTERM");
        setTimeout(() => {
          if (!processClosed) {
            killProcessTree(child, "SIGKILL");
          }
        }, 1000);
      };

      const scheduleTimer = () => {
        if (timer) clearTimeout(timer);
        if (timedOut || aborted || processClosed) return;

        const elapsed = Date.now() - startTime;
        const remainingTotal = maxTotalTimeoutMs - elapsed;
        if (remainingTotal <= 0) {
          timedOutDueToMaxLimit = true;
          triggerTimeout();
          return;
        }

        const currentTimeout = Math.min(timeoutMs, remainingTotal);
        const isMaxTotal = currentTimeout === remainingTotal;
        timer = setTimeout(() => {
          if (isMaxTotal || Date.now() - startTime >= maxTotalTimeoutMs - 50) {
            timedOutDueToMaxLimit = true;
          }
          triggerTimeout();
        }, currentTimeout);
      };

      scheduleTimer();

      const onAbort = () => {
        aborted = true;
        killProcessTree(child, "SIGTERM");
      };

      if (options.signal) {
        if (options.signal.aborted) {
          onAbort();
        } else {
          options.signal.addEventListener("abort", onAbort, { once: true });
        }
      }

      if (child.stdout) {
        child.stdout.on("data", (chunk: Buffer) => {
          if (enableHeartbeat) {
            scheduleTimer();
          }
          if (stdoutBytes < maxOutputBytes) {
            stdoutChunks.push(chunk);
            stdoutBytes += chunk.length;
          } else {
            truncated = true;
          }
        });
      }

      if (child.stderr) {
        child.stderr.on("data", (chunk: Buffer) => {
          if (enableHeartbeat) {
            scheduleTimer();
          }
          if (stderrBytes < maxOutputBytes) {
            stderrChunks.push(chunk);
            stderrBytes += chunk.length;
          } else {
            truncated = true;
          }
        });
      }

      child.on("error", (err: Error) => {
        if (timer) clearTimeout(timer);
        if (options.signal) {
          options.signal.removeEventListener("abort", onAbort);
        }
        resolve({
          command,
          exitCode: null,
          stdout: "",
          stderr: "",
          timedOut: false,
          truncated: false,
          error: `Process execution error: ${err.message}`
        });
      });

      child.on("close", async (code: number | null) => {
        if (timer) clearTimeout(timer);
        if (options.signal) {
          options.signal.removeEventListener("abort", onAbort);
        }

        const isGit =
          executable.toLowerCase() === "git" || command.trim().startsWith("git ");
        if (isGit && (timedOut || aborted)) {
          try {
            await cleanStaleGitLock(options.cwd, true);
          } catch {
            // Ignore cleanup failure
          }
        }

        const rawStdout = Buffer.concat(stdoutChunks).toString("utf-8");
        const rawStderr = Buffer.concat(stderrChunks).toString("utf-8");

        const sanitizedStdout = sanitizeCommandOutput(rawStdout, {
          maxOutputBytes
        });
        const sanitizedStderr = sanitizeCommandOutput(rawStderr, {
          maxOutputBytes
        });

        const isTruncated =
          truncated ||
          sanitizedStdout.truncated ||
          sanitizedStderr.truncated;

        let errorMessage: string | undefined;
        if (aborted) {
          errorMessage = "Command execution aborted.";
        } else if (timedOut) {
          errorMessage = timedOutDueToMaxLimit
            ? `Command execution timed out after reaching maximum limit of ${maxTotalTimeoutMs}ms.`
            : `Command execution timed out after ${timeoutMs}ms of inactivity.`;
        }

        resolve({
          command,
          exitCode: timedOut || aborted ? null : code,
          stdout: sanitizedStdout.text,
          stderr: sanitizedStderr.text,
          timedOut,
          truncated: isTruncated,
          error: errorMessage
        });
      });
    });
  };

  if (isGit) {
      return GitExecutionQueue.getInstance().enqueue(options.cwd, runProcess);
    }

    return runProcess();
  }
}
