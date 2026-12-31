import { describe, it, expect } from "vitest";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { createDefaultToolRegistry } from "./defaultRegistry.js";
import { getGlobalTaskManager } from "../tasks/taskManager.js";

describe("createDefaultToolRegistry", () => {
  it("creates a tool registry pre-populated with list_directory, read_file, search_files, write_file, edit_file, and execute_command tools", () => {
    const registry = createDefaultToolRegistry();

    expect(registry.get("list_directory")).toBeDefined();
    expect(registry.get("read_file")).toBeDefined();
    expect(registry.get("search_files")).toBeDefined();
    expect(registry.get("write_file")).toBeDefined();
    expect(registry.get("edit_file")).toBeDefined();
    expect(registry.get("execute_command")).toBeDefined();
    expect(registry.get("execute_command")?.permissionCategory).toBe("execute");
    expect(registry.get("manage_task")).toBeDefined();
    expect(registry.get("manage_task")?.permissionCategory).toBe("execute");

    const names = registry.list().map((t) => t.name);
    expect(names).toEqual([
      "list_directory",
      "read_file",
      "search_files",
      "write_file",
      "edit_file",
      "execute_command",
      "manage_task"
    ]);
  });

  it("allows manage_task wait and read_file inspection of global task log files while blocking escapes", async () => {
    const workspaceDir = await fs.mkdtemp(
      path.join(os.tmpdir(), "fecode-default-registry-ws-")
    );
    const extraDir = await fs.mkdtemp(
      path.join(os.tmpdir(), "fecode-default-registry-extra-")
    );
    const outsideFile = path.join(
      path.dirname(getGlobalTaskManager().getLogDir()),
      `fecode-outside-${Date.now()}.txt`
    );
    const taskManager = getGlobalTaskManager();
    let taskId: string | undefined;

    try {
      await fs.writeFile(path.join(extraDir, "note.txt"), "extra-note");
      await fs.writeFile(outsideFile, "secret-outside");

      const registry = createDefaultToolRegistry({
        allowedExternalReadDirs: () => [extraDir]
      });
      const manageTask = registry.get("manage_task")!;
      const readFile = registry.get("read_file")!;
      const context = { cwd: workspaceDir, signal: new AbortController().signal };

      const task = await taskManager.spawn(
        'node -e "setTimeout(() => { console.log(\'task-log-line\'); }, 150);"',
        { cwd: workspaceDir }
      );
      taskId = task.id;

      const waitRes = await manageTask.execute(
        { action: "wait", taskId: task.id, timeoutMs: 5000 },
        context
      );
      expect(waitRes.success).toBe(true);
      const waitOutput = waitRes.output as Record<string, unknown>;
      expect(waitOutput.completed).toBe(true);
      expect(waitOutput.timedOut).toBe(false);
      expect((waitOutput.task as { status: string }).status).toBe("exited");
      expect(String(waitOutput.output)).toContain("task-log-line");
      expect(Number(waitOutput.bytesLogged)).toBeGreaterThan(0);
      expect(Number(waitOutput.elapsedMs)).toBeGreaterThanOrEqual(0);
      expect(String(waitOutput.message)).toContain("completed");

      const statusRes = await manageTask.execute(
        { action: "status", taskId: task.id },
        context
      );
      expect(statusRes.success).toBe(true);
      const statusOutput = statusRes.output as Record<string, unknown>;
      expect(statusOutput.completed).toBe(true);
      expect(Number(statusOutput.bytesLogged)).toBeGreaterThan(0);
      expect(String(statusOutput.message)).toContain("finished");

      const invalidTimeout = await manageTask.execute(
        { action: "wait", taskId: task.id, timeoutMs: 0 },
        context
      );
      expect(invalidTimeout.success).toBe(false);
      expect(invalidTimeout.error?.code).toBe("INVALID_ARGUMENT");

      const logRead = await readFile.execute({ path: task.logFile }, context);
      expect(logRead.success).toBe(true);
      expect((logRead.output as { content: string }).content).toContain("task-log-line");

      // Also verify createDefaultToolRegistry() without options allows task log reads
      const plainRegistry = createDefaultToolRegistry();
      const plainLogRead = await plainRegistry
        .get("read_file")!
        .execute({ path: task.logFile }, context);
      expect(plainLogRead.success).toBe(true);
      expect((plainLogRead.output as { content: string }).content).toContain("task-log-line");

      const slowTask = await taskManager.spawn(
        'node -e "setInterval(() => {}, 1000);"',
        { cwd: workspaceDir }
      );
      try {
        const timedOutRes = await manageTask.execute(
          { action: "wait", taskId: slowTask.id, timeoutMs: 120 },
          context
        );
        expect(timedOutRes.success).toBe(true);
        const timedOutOutput = timedOutRes.output as Record<string, unknown>;
        expect(timedOutOutput.completed).toBe(false);
        expect(timedOutOutput.timedOut).toBe(true);
        expect(String(timedOutOutput.message)).toContain("still running");
      } finally {
        await taskManager.kill(slowTask.id).catch(() => {});
      }

      const extraRead = await readFile.execute(
        { path: path.join(extraDir, "note.txt") },
        context
      );
      expect(extraRead.success).toBe(true);
      expect((extraRead.output as { content: string }).content).toContain("extra-note");

      const escapedRead = await readFile.execute({ path: outsideFile }, context);
      expect(escapedRead.success).toBe(false);
      expect(escapedRead.error?.code).toBe("PATH_OUT_OF_BOUNDS");
    } finally {
      if (taskId) {
        await taskManager.kill(taskId).catch(() => {});
      }
      await fs.rm(outsideFile, { force: true });
      await fs.rm(workspaceDir, { recursive: true, force: true });
      await fs.rm(extraDir, { recursive: true, force: true });
    }
  });
});
