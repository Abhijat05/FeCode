#!/usr/bin/env node
/**
 * FeCode Managed Dev-Server & Browser Verification Runner
 *
 * Boots a local server in an isolated process group, verifies port ownership
 * before launch, fails fast if startup crashes, runs a check command once the
 * port accepts connections, and tears down the entire server process tree.
 *
 * Zero external dependencies — Node.js >= 20 standard library only.
 */

import * as fs from "node:fs";
import * as net from "node:net";
import * as path from "node:path";
import process from "node:process";
import { clearTimeout, setTimeout } from "node:timers";
import { spawn, spawnSync } from "node:child_process";

const MAX_LOG_CHARS = 16384;
const POLL_INTERVAL_MS = 150;
const CONNECT_TIMEOUT_MS = 350;
const DEFAULT_TIMEOUT_MS = 30000;
const UNSAFE_CMD_METACHARS = /[&|;<>^\r\n`]/;

function printHelp() {
  const help = [
    "Usage:",
    "  node with-server.mjs --port <port> --server <cmd> [args...] -- <checkCmd> [args...]",
    "",
    "Options:",
    "  --port <num>      Required TCP port the dev server listens on (1-65535)",
    "  --host <addr>     Hostname to probe (default: 127.0.0.1)",
    "  --cwd <dir>       Working directory for server and check (default: process.cwd())",
    "  --timeout <ms>    Server readiness timeout in milliseconds (default: 30000)",
    "  --server <tokens> Command tokens for starting the server (terminated by --)",
    "  -h, --help        Show this help message and exit 0",
    "",
    "Example:",
    "  node with-server.mjs --cwd . --port 5173 --server npm run dev -- --port 5173 -- npx playwright test"
  ].join("\n");
  process.stdout.write(`${help}\n`, "utf8");
}

function appendRingBuffer(current, chunk) {
  const next = current + chunk;
  if (next.length <= MAX_LOG_CHARS) {
    return next;
  }
  return next.slice(next.length - MAX_LOG_CHARS);
}

function isSubpathOrSame(parentDir, candidateDir) {
  const rel = path.relative(parentDir, candidateDir);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function safeRealpath(targetPath) {
  try {
    return fs.realpathSync(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

function hasWorkspaceShadow(executable, cwd) {
  const candidates =
    process.platform === "win32"
      ? [executable, `${executable}.exe`, `${executable}.cmd`, `${executable}.bat`, `${executable}.com`]
      : [executable];

  return candidates.some((name) => {
    try {
      return fs.statSync(path.join(cwd, name)).isFile();
    } catch {
      return false;
    }
  });
}

function resolveTrustedExecutable(executable, cwd) {
  if (path.isAbsolute(executable) || executable.includes("/") || executable.includes("\\")) {
    return executable;
  }

  if (executable.toLowerCase() === "node") {
    return process.execPath;
  }

  const canonicalCwd = safeRealpath(cwd);
  const pathEnv = process.env.PATH || process.env.Path || "";
  const pathEntries = pathEnv.split(path.delimiter);
  const pathExts =
    process.platform === "win32"
      ? (process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD")
          .split(";")
          .map((e) => e.trim())
          .filter(Boolean)
      : [""];

  const isBatchAlias =
    process.platform === "win32" &&
    ["npm", "npx", "pnpm", "yarn", "bun"].includes(executable.toLowerCase());
  const orderedExts = isBatchAlias
    ? [".CMD", ".EXE", ".BAT", ".COM", ...pathExts.filter((e) => ![".CMD", ".EXE", ".BAT", ".COM"].includes(e.toUpperCase()))]
    : pathExts;

  for (const rawEntry of pathEntries) {
    const trimmed = rawEntry.trim().replace(/^"|"$/g, "");
    if (!trimmed || trimmed === "." || !path.isAbsolute(trimmed)) {
      continue;
    }
    const canonicalDir = safeRealpath(trimmed);
    if (isSubpathOrSame(canonicalCwd, canonicalDir)) {
      continue;
    }

    for (const ext of orderedExts) {
      const hasExt = path.extname(executable).length > 0;
      const fileName = hasExt ? executable : `${executable}${ext}`;
      const candidate = path.join(trimmed, fileName);
      try {
        if (fs.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch {
        // Continue PATH search
      }
      if (hasExt) break;
    }
  }

  if (hasWorkspaceShadow(executable, cwd)) {
    throw new Error(
      `Executable '${executable}' is shadowed inside workspace '${cwd}' and was not found on trusted PATH.`
    );
  }

  return executable;
}

function spawnSafe(tokens, cwd) {
  const [rawExec, ...args] = tokens;
  if (!rawExec) {
    throw new Error("Command token list cannot be empty.");
  }

  const resolvedExec = resolveTrustedExecutable(rawExec, cwd);
  const isWinBatch =
    process.platform === "win32" && /\.(?:cmd|bat)$/i.test(resolvedExec);

  if (isWinBatch) {
    for (const tok of [resolvedExec, ...args]) {
      if (UNSAFE_CMD_METACHARS.test(tok)) {
        throw new Error(`Unsafe shell metacharacter rejected in Windows batch argument: ${tok}`);
      }
    }
    const comspec = process.env.ComSpec || process.env.COMSPEC || "cmd.exe";
    return spawn(comspec, ["/d", "/c", resolvedExec, ...args], {
      cwd,
      env: process.env,
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"]
    });
  }

  return spawn(resolvedExec, args, {
    cwd,
    env: process.env,
    shell: false,
    detached: process.platform !== "win32",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"]
  });
}

function killProcessTree(child) {
  if (!child || !child.pid || child.pid <= 0) return;
  const pid = child.pid;

  if (process.platform === "win32") {
    try {
      spawnSync("taskkill.exe", ["/pid", String(pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore"
      });
    } catch {
      // Fallback below
    }
    try {
      child.kill("SIGTERM");
    } catch {
      // Ignore
    }
    return;
  }

  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      child.kill("SIGTERM");
    } catch {
      // Ignore
    }
  }
}

function probePortOnce(host, port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;

    const finish = (reachable) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(reachable);
    };

    socket.setTimeout(CONNECT_TIMEOUT_MS);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

function parseCliArgs(argv) {
  if (argv.includes("--help") || argv.includes("-h")) {
    return { help: true };
  }

  let cwd = process.cwd();
  let host = "127.0.0.1";
  let port = NaN;
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  const serverCmd = [];
  const checkCmd = [];

  let i = 0;
  let inServerSection = false;
  while (i < argv.length) {
    const arg = argv[i];

    if (inServerSection) {
      if (arg === "--") {
        const rest = argv.slice(i + 1);
        checkCmd.push(...rest);
        break;
      }
      serverCmd.push(arg);
      i++;
      continue;
    }

    if (arg === "--cwd") {
      if (i + 1 >= argv.length) throw new Error("--cwd requires a directory argument.");
      cwd = path.resolve(argv[i + 1]);
      i += 2;
    } else if (arg === "--host") {
      if (i + 1 >= argv.length) throw new Error("--host requires a hostname or IP argument.");
      host = argv[i + 1];
      i += 2;
    } else if (arg === "--port") {
      if (i + 1 >= argv.length) throw new Error("--port requires a port number.");
      port = Number(argv[i + 1]);
      i += 2;
    } else if (arg === "--timeout") {
      if (i + 1 >= argv.length) throw new Error("--timeout requires milliseconds.");
      timeoutMs = Number(argv[i + 1]);
      i += 2;
    } else if (arg === "--server") {
      inServerSection = true;
      i++;
    } else {
      throw new Error(`Unexpected option before --server: ${arg}`);
    }
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid or missing --port (expected integer 1-65535, got ${String(port)}).`);
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`Invalid --timeout value: ${String(timeoutMs)}.`);
  }
  if (serverCmd.length === 0) {
    throw new Error("Missing --server <command...> before '--'.");
  }
  if (checkCmd.length === 0) {
    throw new Error("Missing check command after '--'.");
  }

  let cwdStat;
  try {
    cwdStat = fs.statSync(cwd);
  } catch {
    throw new Error(`Working directory does not exist: ${cwd}`);
  }
  if (!cwdStat.isDirectory()) {
    throw new Error(`Working directory is not a directory: ${cwd}`);
  }

  return { help: false, cwd, host, port, timeoutMs, serverCmd, checkCmd };
}

async function waitForServerReady(host, port, timeoutMs, serverChild, getLogs) {
  const deadline = Date.now() + timeoutMs;

  return new Promise((resolve, reject) => {
    let finished = false;
    let pollTimer = null;

    const cleanup = () => {
      if (pollTimer) clearTimeout(pollTimer);
      serverChild.off("exit", onExit);
      serverChild.off("error", onError);
    };

    const fail = (err) => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(err);
    };

    const succeed = () => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve();
    };

    const onExit = (code, signal) => {
      const logs = getLogs();
      fail(
        new Error(
          `Server exited prematurely before becoming ready (code=${String(code)}, signal=${String(signal)}).\n${logs}`
        )
      );
    };

    const onError = (err) => {
      fail(new Error(`Failed to start server process: ${err.message}\n${getLogs()}`));
    };

    serverChild.once("exit", onExit);
    serverChild.once("error", onError);

    const poll = async () => {
      if (finished) return;
      if (await probePortOnce(host, port)) {
        succeed();
        return;
      }
      if (Date.now() >= deadline) {
        fail(
          new Error(
            `Timed out after ${timeoutMs}ms waiting for server on ${host}:${port}.\n${getLogs()}`
          )
        );
        return;
      }
      pollTimer = setTimeout(() => {
        void poll();
      }, POLL_INTERVAL_MS);
    };

    void poll();
  });
}

async function runCommandTokens(tokens, cwd) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnSafe(tokens, cwd);
    } catch (err) {
      reject(err);
      return;
    }

    if (child.stdout) {
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => process.stdout.write(chunk, "utf8"));
    }
    if (child.stderr) {
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk) => process.stderr.write(chunk, "utf8"));
    }

    child.once("error", (err) => reject(err));
    child.once("close", (code) => resolve(code ?? 1));
  });
}

async function main() {
  const parsed = parseCliArgs(process.argv.slice(2));
  if (parsed.help) {
    printHelp();
    process.exit(0);
  }

  const { cwd, host, port, timeoutMs, serverCmd, checkCmd } = parsed;

  // Pre-flight port ownership check: refuse to attach to an unknown pre-existing process
  const alreadyOpen = await probePortOnce(host, port);
  if (alreadyOpen) {
    process.stderr.write(
      `Error: ${host}:${port} is already accepting connections before server startup. Choose another port or stop the existing process.\n`,
      "utf8"
    );
    process.exit(1);
  }

  let serverLogs = "";
  let serverChild;
  try {
    serverChild = spawnSafe(serverCmd, cwd);
  } catch (err) {
    process.stderr.write(
      `Error spawning server: ${err instanceof Error ? err.message : String(err)}\n`,
      "utf8"
    );
    process.exit(1);
  }

  const shutdown = () => {
    killProcessTree(serverChild);
  };

  process.once("SIGINT", () => {
    shutdown();
    process.exit(130);
  });
  process.once("SIGTERM", () => {
    shutdown();
    process.exit(143);
  });

  if (serverChild.stdout) {
    serverChild.stdout.setEncoding("utf8");
    serverChild.stdout.on("data", (chunk) => {
      serverLogs = appendRingBuffer(serverLogs, chunk);
    });
  }
  if (serverChild.stderr) {
    serverChild.stderr.setEncoding("utf8");
    serverChild.stderr.on("data", (chunk) => {
      serverLogs = appendRingBuffer(serverLogs, chunk);
    });
  }

  const getLogs = () =>
    serverLogs.trim() ? `--- Server output tail ---\n${serverLogs.trim()}` : "(no server output)";

  try {
    await waitForServerReady(host, port, timeoutMs, serverChild, getLogs);
    const exitCode = await runCommandTokens(checkCmd, cwd);
    shutdown();
    process.exit(exitCode);
  } catch (err) {
    shutdown();
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`, "utf8");
    process.exit(1);
  }
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`, "utf8");
  process.exit(1);
});
