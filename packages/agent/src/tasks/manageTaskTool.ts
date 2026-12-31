import type { Tool, ToolContext, ToolResult } from "@fecode/models";
import {
  TaskManager,
  getGlobalTaskManager,
  type TaskRecord
} from "./taskManager.js";

export interface ManageTaskInput {
  action: "list" | "status" | "wait" | "send_input" | "kill";
  taskId?: string;
  input?: string;
  lines?: number;
  timeoutMs?: number;
}

export interface ManageTaskOutput {
  tasks?: TaskRecord[];
  task?: TaskRecord;
  output?: string;
  message?: string;
  completed?: boolean;
  timedOut?: boolean;
  elapsedMs?: number;
  bytesLogged?: number;
}

export class ManageTaskTool
  implements Tool<ManageTaskInput, ManageTaskOutput> {
  public readonly name = "manage_task";
  public readonly permissionCategory = "execute";
  public readonly description =
    "Manage background daemon tasks. Use 'list' to view all tasks, 'status' to check state and tail recent output logs, 'wait' to block until a running task exits or timeoutMs elapses (up to 300000ms), 'send_input' to write to stdin, or 'kill' to stop a background process tree.";
  public readonly inputSchema = {
    type: "object",
    properties: {
      action: {
        type: "string",
        enum: ["list", "status", "wait", "send_input", "kill"],
        description:
          "The action to perform: 'list', 'status', 'wait' (block until task finishes or timeoutMs elapses), 'send_input', or 'kill'."
      },
      taskId: {
        type: "string",
        description:
          "The ID of the task to manage (e.g. 'task-1'). Required for 'status', 'wait', 'send_input', and 'kill'."
      },
      input: {
        type: "string",
        description:
          "The text input to send to the task's stdin. Required when action is 'send_input'."
      },
      lines: {
        type: "number",
        description:
          "Number of recent log lines to retrieve when action is 'status' or 'wait'. Defaults to 100."
      },
      timeoutMs: {
        type: "number",
        description:
          "Maximum milliseconds to wait when action is 'wait' (default: 30000, max: 300000 / 5 minutes)."
      }
    },
    required: ["action"]
  };

  private readonly taskManager: TaskManager;

  constructor(taskManager: TaskManager = getGlobalTaskManager()) {
    this.taskManager = taskManager;
  }

  async execute(
    input: ManageTaskInput,
    context: ToolContext
  ): Promise<ToolResult<ManageTaskOutput>> {
    if (!input || !input.action) {
      return {
        success: false,
        error: {
          message: "The 'action' parameter is required for manage_task.",
          code: "INVALID_ARGUMENT"
        }
      };
    }

    const validActions = new Set(["list", "status", "wait", "send_input", "kill"]);
    if (!validActions.has(input.action)) {
      return {
        success: false,
        error: {
          message: `Unknown action '${input.action}'. Valid actions are 'list', 'status', 'send_input', 'kill'.`,
          code: "INVALID_ARGUMENT"
        }
      };
    }

    if (input.action === "list") {
      const tasks = this.taskManager.list();
      return {
        success: true,
        output: { tasks }
      };
    }

    if (!input.taskId || typeof input.taskId !== "string" || !input.taskId.trim()) {
      return {
        success: false,
        error: {
          message: `The 'taskId' parameter is required when action is '${input.action}'.`,
          code: "INVALID_ARGUMENT"
        }
      };
    }

    const taskId = input.taskId.trim();

    if (input.action === "status") {
      const task = this.taskManager.get(taskId);
      if (!task) {
        return {
          success: false,
          error: {
            message: `Task '${taskId}' not found.`,
            code: "TASK_NOT_FOUND"
          }
        };
      }

      const output = this.taskManager.getTailOutput(taskId, input.lines ?? 100);
      const elapsedMs = (task.endedAt ?? Date.now()) - task.startedAt;
      const bytesLogged = task.bytesLogged ?? 0;
      const message =
        task.status === "running"
          ? `Task '${task.id}' is still running (elapsed: ${elapsedMs}ms, bytesLogged: ${bytesLogged}).${output ? "" : " No stdout/stderr lines emitted yet; use action='wait' to wait for completion without tight polling."}`
          : `Task '${task.id}' finished with status '${task.status}' (exitCode: ${String(task.exitCode)}, elapsed: ${elapsedMs}ms, bytesLogged: ${bytesLogged}).`;
      return {
        success: true,
        output: {
          task,
          output,
          completed: task.status !== "running",
          elapsedMs,
          bytesLogged,
          message
        }
      };
    }

    if (input.action === "wait") {
      if (
        input.timeoutMs !== undefined &&
        (typeof input.timeoutMs !== "number" ||
          !Number.isFinite(input.timeoutMs) ||
          input.timeoutMs <= 0)
      ) {
        return {
          success: false,
          error: {
            message: "The 'timeoutMs' parameter must be a positive number (up to 300000).",
            code: "INVALID_ARGUMENT"
          }
        };
      }

      const waitRes = await this.taskManager.wait(taskId, {
        timeoutMs: input.timeoutMs,
        signal: context.signal
      });
      if (!waitRes.found || !waitRes.task) {
        return {
          success: false,
          error: {
            message: `Task '${taskId}' not found.`,
            code: "TASK_NOT_FOUND"
          }
        };
      }

      const task = waitRes.task;
      const output = this.taskManager.getTailOutput(taskId, input.lines ?? 100);
      const completed = task.status !== "running";
      const totalElapsedMs = (task.endedAt ?? Date.now()) - task.startedAt;
      const bytesLogged = task.bytesLogged ?? 0;
      const message = waitRes.aborted
        ? `Wait aborted for task '${task.id}' (status: '${task.status}').`
        : completed
          ? `Task '${task.id}' completed with status '${task.status}' (exitCode: ${String(task.exitCode)}, elapsed: ${totalElapsedMs}ms).`
          : `Task '${task.id}' is still running after waiting ${waitRes.elapsedMs}ms (bytesLogged: ${bytesLogged}).`;

      return {
        success: true,
        output: {
          task,
          output,
          completed,
          timedOut: waitRes.timedOut,
          elapsedMs: totalElapsedMs,
          bytesLogged,
          message
        }
      };
    }

    if (input.action === "send_input") {
      if (typeof input.input !== "string") {
        return {
          success: false,
          error: {
            message: "The 'input' parameter is required when action is 'send_input'.",
            code: "INVALID_ARGUMENT"
          }
        };
      }

      const res = await this.taskManager.sendInput(taskId, input.input);
      if (!res.success) {
        const isNotFound = res.error?.includes("TASK_NOT_FOUND");
        return {
          success: false,
          error: {
            message: res.error || "Failed to send input to task.",
            code: isNotFound ? "TASK_NOT_FOUND" : "TASK_NOT_WRITABLE"
          }
        };
      }

      return {
        success: true,
        output: {
          message: `Input sent successfully to task '${taskId}'.`
        }
      };
    }

    if (input.action === "kill") {
      const res = await this.taskManager.kill(taskId);
      if (!res.success) {
        const isNotFound = res.error?.includes("TASK_NOT_FOUND");
        return {
          success: false,
          error: {
            message: res.error || `Failed to kill task '${taskId}'.`,
            code: isNotFound ? "TASK_NOT_FOUND" : "EXECUTION_FAILED"
          }
        };
      }

      return {
        success: true,
        output: {
          message: res.message || `Task '${taskId}' killed successfully.`
        }
      };
    }

    return {
      success: false,
      error: {
        message: "Unhandled action.",
        code: "INVALID_ARGUMENT"
      }
    };
  }
}
