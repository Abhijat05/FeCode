import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { TaskManager, detectListeningPort } from "./taskManager.js";

describe("TaskManager", () => {
  let tempDir: string;
  let taskManager: TaskManager;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fecode-task-manager-test-"));
    taskManager = new TaskManager({ logDir: tempDir });
  });

  afterEach(async () => {
    await taskManager.cleanupAll();
    await new Promise((r) => setTimeout(r, 50));
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup error
    }
  });

  it("spawns a background task and returns task record with running status", async () => {
    const record = await taskManager.spawn(
      'node -e "console.log(\'hello from background\'); setInterval(() => {}, 1000);"',
      { cwd: tempDir }
    );

    expect(record.id).toMatch(/^task-\d+$/);
    expect(record.status).toBe("running");
    expect(record.pid).toBeTypeOf("number");
    expect(record.pid).toBeGreaterThan(0);
    expect(fs.existsSync(record.logFile)).toBe(true);

    // Wait briefly for output to flush
    await new Promise((r) => setTimeout(r, 400));

    const tail = taskManager.getTailOutput(record.id);
    expect(tail).toContain("hello from background");
  });

  it("lists all registered tasks", async () => {
    const task1 = await taskManager.spawn(
      'node -e "setInterval(() => {}, 1000);"',
      { cwd: tempDir }
    );
    const task2 = await taskManager.spawn(
      'node -e "setInterval(() => {}, 1000);"',
      { cwd: tempDir }
    );

    const list = taskManager.list();
    expect(list.length).toBe(2);
    expect(list.map((t) => t.id)).toEqual([task1.id, task2.id]);
  });

  it("sends input to stdin of a running task", async () => {
    const script = `
      process.stdin.setEncoding('utf-8');
      process.stdin.on('data', (d) => {
        console.log('ECHO:' + d.trim());
      });
      setInterval(() => {}, 1000);
    `;
    const record = await taskManager.spawn(
      `node -e "${script.replace(/\n/g, " ")}"`,
      { cwd: tempDir }
    );

    await new Promise((r) => setTimeout(r, 300));
    const sent = await taskManager.sendInput(record.id, "ping\n");
    expect(sent.success).toBe(true);

    await new Promise((r) => setTimeout(r, 400));
    const tail = taskManager.getTailOutput(record.id);
    expect(tail).toContain("ECHO:ping");
  });

  it("kills a running task and marks status as killed", async () => {
    const record = await taskManager.spawn(
      'node -e "setInterval(() => {}, 1000);"',
      { cwd: tempDir }
    );
    expect(record.status).toBe("running");

    const killResult = await taskManager.kill(record.id);
    expect(killResult.success).toBe(true);

    const updated = taskManager.get(record.id);
    expect(updated?.status).toBe("killed");
    expect(updated?.endedAt).toBeTypeOf("number");
  });

  it("handles naturally exiting processes", async () => {
    const record = await taskManager.spawn(
      'node -e "console.log(\'done\'); process.exit(0);"',
      { cwd: tempDir }
    );

    await new Promise((r) => setTimeout(r, 600));

    const updated = taskManager.get(record.id);
    expect(updated?.status).toBe("exited");
    expect(updated?.exitCode).toBe(0);
  });

  it("rejects unauthorized commands based on policy", async () => {
    await expect(
      taskManager.spawn("rm -rf /", { cwd: tempDir })
    ).rejects.toThrow(/COMMAND_NOT_ALLOWED/);
  });

  it("handles non-existent task IDs safely", async () => {
    expect(taskManager.get("task-999")).toBeUndefined();
    expect(taskManager.getTailOutput("task-999")).toBe("");

    const killResult = await taskManager.kill("task-999");
    expect(killResult.success).toBe(false);
    expect(killResult.error).toContain("TASK_NOT_FOUND");

    const inputResult = await taskManager.sendInput("task-999", "hello");
    expect(inputResult.success).toBe(false);
    expect(inputResult.error).toContain("TASK_NOT_FOUND");
  });

  it("cleans up all running tasks in bulk", async () => {
    const task1 = await taskManager.spawn('node -e "setInterval(() => {}, 1000);"', { cwd: tempDir });
    const task2 = await taskManager.spawn('node -e "setInterval(() => {}, 1000);"', { cwd: tempDir });

    expect(taskManager.get(task1.id)?.status).toBe("running");
    expect(taskManager.get(task2.id)?.status).toBe("running");

    await taskManager.cleanupAll();

    expect(taskManager.get(task1.id)?.status).toBe("killed");
    expect(taskManager.get(task2.id)?.status).toBe("killed");
  });

  it("rejects already-aborted signal before spawning and bounds getTailOutput", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      taskManager.spawn('node -e "console.log(1)"', {
        cwd: tempDir,
        signal: controller.signal
      })
    ).rejects.toThrow(/aborted/i);

    const record = await taskManager.spawn('node -e "console.log(\'a\'.repeat(20000));"', {
      cwd: tempDir
    });
    await new Promise((r) => setTimeout(r, 500));

    const tail = taskManager.getTailOutput(record.id, 10);
    expect(Buffer.byteLength(tail, "utf-8")).toBeLessThanOrEqual(16 * 1024);
  });

  it("waits until a running task exits and reports progress metadata", async () => {
    const record = await taskManager.spawn(
      'node -e "setTimeout(() => { console.log(\'wait-done\'); }, 200);"',
      { cwd: tempDir }
    );

    const waited = await taskManager.wait(record.id, { timeoutMs: 5000 });
    expect(waited.found).toBe(true);
    expect(waited.timedOut).toBe(false);
    expect(waited.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(waited.task?.status).toBe("exited");
    expect(waited.task?.exitCode).toBe(0);
    expect(waited.task?.bytesLogged).toBeGreaterThan(0);
    expect(waited.task?.lastOutputAt).toBeDefined();
    expect(taskManager.getTailOutput(record.id, 20)).toContain("wait-done");

    const alreadyExited = await taskManager.wait(record.id, { timeoutMs: 5000 });
    expect(alreadyExited.found).toBe(true);
    expect(alreadyExited.timedOut).toBe(false);

    const missing = await taskManager.wait("task-does-not-exist");
    expect(missing.found).toBe(false);
  });

  it("returns timedOut when wait expires before task exits and respects abort signals", async () => {
    const record = await taskManager.spawn(
      'node -e "setInterval(() => {}, 1000);"',
      { cwd: tempDir }
    );

    const timedOutWait = await taskManager.wait(record.id, { timeoutMs: 150 });
    expect(timedOutWait.found).toBe(true);
    expect(timedOutWait.timedOut).toBe(true);
    expect(timedOutWait.task?.status).toBe("running");

    const controller = new AbortController();
    const waitPromise = taskManager.wait(record.id, {
      timeoutMs: 5000,
      signal: controller.signal
    });
    controller.abort();
    const abortedWait = await waitPromise;
    expect(abortedWait.found).toBe(true);
    expect(abortedWait.aborted).toBe(true);
    expect(abortedWait.timedOut).toBe(false);
    expect(taskManager.get(record.id)?.status).toBe("running");
  });

  it("detects listening ports from ANSI-colored stdout and notifies subscribers on lifecycle updates", async () => {
    expect(detectListeningPort("\u001b[32m➜  Local:\u001b[39m http://localhost:\u001b[1m5173\u001b[22m/")).toBe(5173);
    expect(detectListeningPort("Server listening on port 8080")).toBe(8080);
    expect(detectListeningPort("Error: listen EADDRINUSE: address already in use 127.0.0.1:5173")).toBeUndefined();

    let notifications = 0;
    const unsubscribe = taskManager.subscribe(() => {
      notifications++;
    });

    try {
      const record = await taskManager.spawn(
        'node -e "console.log(\'Local: http://localhost:4173/\'); setInterval(() => {}, 1000);"',
        { cwd: tempDir }
      );

      await new Promise((r) => setTimeout(r, 350));
      const running = taskManager.listRunning();
      expect(running).toHaveLength(1);
      expect(running[0].id).toBe(record.id);
      expect(running[0].port).toBe(4173);
      expect(notifications).toBeGreaterThanOrEqual(2);

      await taskManager.kill(record.id);
      expect(taskManager.listRunning()).toHaveLength(0);
    } finally {
      unsubscribe();
    }
  });
});
