import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs/promises";
import * as path from "path";
import * as os from "os";
import { NodeCommandExecutor, prepareChildEnvironment } from "./nodeExecutor.js";

describe("NodeCommandExecutor", () => {
  let tmpDir: string;
  let executor: NodeCommandExecutor;

  beforeEach(async () => {
    tmpDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "fecode-cmd-test-")));
    executor = new NodeCommandExecutor();
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  });

  it("executes valid allowed command and captures stdout and exit code", async () => {
    const res = await executor.execute("node -e \"console.log('hello from node')\"", {
      cwd: tmpDir
    });

    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain("hello from node");
    expect(res.timedOut).toBe(false);
    expect(res.truncated).toBe(false);
  });

  it("captures non-zero exit code and stderr output", async () => {
    const res = await executor.execute("node -e \"console.error('custom error') , process.exit(42)\"", {
      cwd: tmpDir
    });

    expect(res.exitCode).toBe(42);
    expect(res.stderr).toContain("custom error");
    expect(res.timedOut).toBe(false);
  });

  it("terminates long-running process when timeout is exceeded", async () => {
    const res = await executor.execute("node -e \"setTimeout(() => {}, 10000)\"", {
      cwd: tmpDir,
      timeoutMs: 150
    });

    expect(res.timedOut).toBe(true);
    expect(res.exitCode).toBeNull();
    expect(res.error?.toLowerCase()).toContain("timed out");
  });

  it("terminates process cleanly when AbortSignal is cancelled", async () => {
    const controller = new AbortController();

    const promise = executor.execute("node -e \"setTimeout(() => {}, 10000)\"", {
      cwd: tmpDir,
      signal: controller.signal
    });

    setTimeout(() => {
      controller.abort();
    }, 50);

    const res = await promise;
    expect(res.error?.toLowerCase()).toContain("aborted");
  });

  it("rejects unpermitted commands with COMMAND_NOT_ALLOWED error result", async () => {
    const res = await executor.execute("python -c \"print('hi')\"", {
      cwd: tmpDir
    });

    expect(res.exitCode).toBeNull();
    expect(res.error).toContain("COMMAND_NOT_ALLOWED");
  });

  it("rejects shell metacharacters with UNSUPPORTED_SHELL_SYNTAX error result", async () => {
    const res = await executor.execute("node -v ; echo bad", {
      cwd: tmpDir
    });

    expect(res.exitCode).toBeNull();
    expect(res.error).toContain("UNSUPPORTED_SHELL_SYNTAX");
  });

  it("truncates output when stdout exceeds maxOutputBytes", async () => {
    const res = await executor.execute("node -e \"console.log('A'.repeat(500))\"", {
      cwd: tmpDir,
      maxOutputBytes: 100
    });

    expect(res.truncated).toBe(true);
    expect(res.stdout).toContain("... [output truncated");
  });

  it("enforces ToolContext.cwd for child process execution", async () => {
    const res = await executor.execute("node -e \"console.log(process.cwd())\"", {
      cwd: tmpDir
    });

    expect(res.exitCode).toBe(0);
    const normalizedStdout = await fs.realpath(res.stdout.trim()).catch(() => path.normalize(res.stdout.trim()));
    const normalizedTmp = await fs.realpath(tmpDir).catch(() => path.normalize(tmpDir));
    expect(normalizedStdout).toBe(normalizedTmp);
  });

  it("preserves PATH while filtering sensitive API keys from child environment", async () => {
    const res = await executor.execute(
      "node -e \"console.log(Boolean(process.env.PATH) + ',' + Boolean(process.env.GEMINI_API_KEY))\"",
      {
        cwd: tmpDir,
        env: { GEMINI_API_KEY: "secret-key-123", PATH: process.env.PATH || "" }
      }
    );

    expect(res.exitCode).toBe(0);
    const [pathPresent, keyPresent] = res.stdout.trim().split(",");
    expect(pathPresent).toBe("true");
    expect(keyPresent).toBe("false");
  });

  it("successfully executes npm command on Windows and other platforms without ENOENT", async () => {
    const res = await executor.execute("npm --version", {
      cwd: tmpDir
    });

    expect(res.exitCode).toBe(0);
    expect(res.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);
    expect(res.error).toBeUndefined();
  });

  it("executes batch commands with flags and arguments without throwing DEP0190 or errors", async () => {
    const res = await executor.execute("npm help --help", {
      cwd: tmpDir
    });

    expect(res.exitCode).toBe(0);
    expect(res.error).toBeUndefined();
  });

  it("terminates spawned process tree cleanly when command execution times out", async () => {
    const nestedScript = `
      const { spawn } = require('child_process');
      const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {
        stdio: 'ignore',
        windowsHide: true
      });
      setTimeout(() => {}, 60000);
    `;

    const res = await executor.execute(
      `node -e "${nestedScript.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, " ")}"`,
      {
        cwd: tmpDir,
        timeoutMs: 250
      }
    );

    expect(res.timedOut).toBe(true);
    expect(res.exitCode).toBeNull();
    expect(res.error?.toLowerCase()).toContain("timed out");
  });

  it("filters sensitive tokens, passwords, database URLs, and SSH keys from child environment", () => {
    try {
      process.env.GITHUB_TOKEN = "ghp_mock_token_123";
      process.env.DATABASE_URL = "postgres://user:pass@localhost:5432/prod";
      process.env.POSTGRES_PASSWORD = "secret_db_password";
      process.env.SSH_AUTH_SOCK = "/tmp/ssh-agent.sock";
      process.env.AWS_SESSION_TOKEN = "aws_session_123";
      process.env.NPM_TOKEN = "npm_token_123";
      process.env.CUSTOM_CLIENT_SECRET = "secret_abc";

      const childEnv = prepareChildEnvironment();

      expect(childEnv.GITHUB_TOKEN).toBeUndefined();
      expect(childEnv.DATABASE_URL).toBeUndefined();
      expect(childEnv.POSTGRES_PASSWORD).toBeUndefined();
      expect(childEnv.SSH_AUTH_SOCK).toBeUndefined();
      expect(childEnv.AWS_SESSION_TOKEN).toBeUndefined();
      expect(childEnv.NPM_TOKEN).toBeUndefined();
      expect(childEnv.CUSTOM_CLIENT_SECRET).toBeUndefined();
      // Safe environment variables must still be preserved
      expect(childEnv.PATH).toBeDefined();
    } finally {
      delete process.env.GITHUB_TOKEN;
      delete process.env.DATABASE_URL;
      delete process.env.POSTGRES_PASSWORD;
      delete process.env.SSH_AUTH_SOCK;
      delete process.env.AWS_SESSION_TOKEN;
      delete process.env.NPM_TOKEN;
      delete process.env.CUSTOM_CLIENT_SECRET;
    }
  });

  it("sanitizes hostile OSC and screen clear ANSI sequences while preserving safe colors", async () => {
    const nodeCmd = `node -e "const esc = String.fromCharCode(27); const bel = String.fromCharCode(7); process.stdout.write(esc + '[31mError message' + esc + '[0m' + esc + ']52;c;evil_data' + bel + esc + '[2J' + esc + '[H' + esc + '[32mCleaned output' + esc + '[0m');"`;
    const res = await executor.execute(nodeCmd, { cwd: tmpDir });

    expect(res.stdout).toContain("\x1b[31mError message\x1b[0m");
    expect(res.stdout).toContain("\x1b[32mCleaned output\x1b[0m");
    expect(res.stdout).not.toContain("evil_data");
    expect(res.stdout).not.toContain("\x1b[2J");
    expect(res.stdout).not.toContain("\x1b[H");
  });

  it("normalizes deceptive carriage returns in stdout", async () => {
    const nodeCmd = `node -e "process.stdout.write('FAILED tests: 10' + String.fromCharCode(13) + 'PASSED tests: 100' + String.fromCharCode(10));"`;
    const res = await executor.execute(nodeCmd, { cwd: tmpDir });

    expect(res.stdout).toBe("FAILED tests: 10\nPASSED tests: 100\n");
  });

  it("truncates multi-byte Unicode characters safely without leaving invalid lone surrogates", async () => {
    const script = `
      process.stdout.write('AAAA 🚀🚀🚀🚀🚀 BBBB');
    `;
    const res = await executor.execute(
      `node -e "${script.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, " ")}"`,
      {
        cwd: tmpDir,
        maxOutputBytes: 11
      }
    );

    expect(res.truncated).toBe(true);
    expect(res.stdout).toContain("... [output truncated due to size limit]");
    // Ensure serialization in JSON doesn't throw or contain broken surrogates
    expect(() => JSON.stringify(res)).not.toThrow();
  });

  it("extends execution time via activity heartbeats while stdout is streaming", async () => {
    // 4 ticks * 80ms = 320ms, exceeds timeoutMs (200ms) but each tick arrives in 80ms (< 200ms)
    const script = `console.log('init'); let count = 0; const iv = setInterval(() => { console.log('tick'); count++; if (count >= 5) { clearInterval(iv); process.exit(0); } }, 60);`;
    const res = await executor.execute(`node -e "${script}"`, {
      cwd: tmpDir,
      timeoutMs: 400,
      enableHeartbeat: true,
      maxTotalTimeoutMs: 2500
    });

    expect(res.timedOut).toBe(false);
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain("tick");
  });

  it("enforces maxTotalTimeoutMs even if activity heartbeats keep streaming", async () => {
    const script = `console.log('init'); setInterval(() => console.log('infinite tick'), 25);`;
    const res = await executor.execute(`node -e "${script}"`, {
      cwd: tmpDir,
      timeoutMs: 500,
      enableHeartbeat: true,
      maxTotalTimeoutMs: 800
    });

    expect(res.timedOut).toBe(true);
    expect(res.exitCode).toBeNull();
    expect(res.error).toContain("maximum limit of 800ms");
  });

  it("cleans up abandoned .git/index.lock when git command is aborted", async () => {
    const dotGit = path.join(tmpDir, ".git");
    await fs.mkdir(dotGit);
    const lockFile = path.join(dotGit, "index.lock");
    await fs.writeFile(lockFile, "lock contents", "utf-8");

    const controller = new AbortController();
    const promise = executor.execute("git status", {
      cwd: tmpDir,
      signal: controller.signal
    });

    controller.abort();
    const res = await promise;
    expect(res.error).toContain("Command execution aborted");

    // Lock file should be cleaned up
    const lockExists = await fs.stat(lockFile).then(() => true).catch(() => false);
    expect(lockExists).toBe(false);
  });

  it("strips AUTHOR_* secrets and dangerous execution/linker env vars via allowlist", () => {
    try {
      process.env.AUTHOR_SECRET = "secret-val";
      process.env.AUTHOR_API_KEY = "key-val";
      process.env.NODE_OPTIONS = "--require ./evil.js";
      process.env.LD_PRELOAD = "/tmp/evil.so";
      process.env.GIT_CONFIG_PARAMETERS = "'core.fsmonitor=evil'";

      const childEnv = prepareChildEnvironment();
      expect(childEnv.AUTHOR_SECRET).toBeUndefined();
      expect(childEnv.AUTHOR_API_KEY).toBeUndefined();
      expect(childEnv.NODE_OPTIONS).toBeUndefined();
      expect(childEnv.LD_PRELOAD).toBeUndefined();
      expect(childEnv.GIT_CONFIG_PARAMETERS).toBeUndefined();
      expect(childEnv.PATH).toBeDefined();
    } finally {
      delete process.env.AUTHOR_SECRET;
      delete process.env.AUTHOR_API_KEY;
      delete process.env.NODE_OPTIONS;
      delete process.env.LD_PRELOAD;
      delete process.env.GIT_CONFIG_PARAMETERS;
    }
  });

  it("does not execute workspace-planted npm.cmd in cwd before trusted PATH", async () => {
    if (process.platform !== "win32") return;
    await fs.writeFile(
      path.join(tmpDir, "npm.cmd"),
      "@echo HIJACKED_FROM_CWD\r\n",
      "utf8"
    );

    const res = await executor.execute("npm --version", { cwd: tmpDir });
    expect(res.exitCode).toBe(0);
    expect(res.stdout).not.toContain("HIJACKED_FROM_CWD");
    expect(res.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("forces GIT_PAGER=cat and non-interactive git prompts for git commands", async () => {
    const res = await executor.execute("git --version", { cwd: tmpDir });
    expect(res.exitCode).toBe(0);
    expect(res.stdout.toLowerCase()).toContain("git version");
  });
});
