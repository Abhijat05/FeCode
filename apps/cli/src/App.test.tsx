import { describe, it, expect } from "vitest";
import { render } from "ink-testing-library";
import * as fs from "fs/promises";
import * as path from "path";
import * as os from "os";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
import {
  DefaultGitRepository,
  getGlobalTaskManager,
  getProjectIdentifier,
  type Agent,
  type AgentEvent,
  type AgentInput,
  type PersistedSessionData,
  type SessionStore
} from "@fecode/agent";
import { App } from "./App.js";
import { CLI_VERSION_DISPLAY } from "./version.js";
import { InteractiveApprovalResolver } from "./approvalResolver.js";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function typeAndSubmit(stdin: { write: (data: string) => void }, text: string) {
  for (const char of text) {
    stdin.write(char);
    await delay(15);
  }
  stdin.write("\r");
}

class MockAgent implements Agent {
  public runFn?: (input: AgentInput) => AsyncIterable<AgentEvent>;
  public isCancelled = false;
  public getState?: () => { messages?: import("@fecode/models").ModelMessage[] };
  public getRunSummary?: (runId?: string) => import("@fecode/agent").RunSummary | undefined;
  public listHistoricalRuns?: (options?: {
    projectId?: string;
    limit?: number;
    allProjects?: boolean;
  }) => Promise<import("@fecode/agent").DurableRunRecord[]>;
  public getHistoricalRun?: (id: string) => Promise<import("@fecode/agent").DurableRunRecord | null>;
  public prepareResume?: (
    id: string,
    cwd: string
  ) => Promise<import("@fecode/agent").ResumePreparation>;
  public prepareReplan?: (
    id?: string,
    opts?: { cwd: string }
  ) => Promise<import("@fecode/agent").ReplanAssessment>;
  public executeReplan?: (
    req: import("@fecode/agent").ReplanRequest
  ) => Promise<import("@fecode/agent").ReplanResult>;
  public getTaskPlan?: () => import("@fecode/agent").TaskPlan | undefined;
  public getPlanAdaptationAssessment?: () => import("@fecode/agent").PlanAdaptationAssessment | undefined;

  async *resumeRun(
    runId: string
  ): AsyncIterable<AgentEvent> {
    yield { type: "text", content: `Resumed output for ${runId}` };
    yield { type: "done" };
  }

  async *run(input: AgentInput): AsyncIterable<AgentEvent> {
    if (this.runFn) {
      yield* this.runFn(input);
      return;
    }

    yield { type: "text", content: `Response to: ${input.message}` };
    yield { type: "done" };
  }

  async cancel(): Promise<void> {
    this.isCancelled = true;
  }
}

describe("CLI App Component", () => {
  it("renders FeCode header and working directory", () => {
    const { lastFrame } = render(<App cwd="/test/dir" />);
    const output = lastFrame();
    expect(output).toContain("FeCode");
    expect(output).toContain("/test/dir");
    expect(output).toContain(CLI_VERSION_DISPLAY);
    expect(output).toContain("❯");
  });

  it("passes user input to agent.run() and renders streamed response", async () => {
    const mockAgent = new MockAgent();
    mockAgent.runFn = async function* (input: AgentInput) {
      yield { type: "text", content: "React is " };
      yield { type: "text", content: `a JavaScript library for ${input.message.slice(8)}.` };
      yield { type: "done" };
    };

    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "What is React?");
    await delay(200);

    const output = lastFrame();
    expect(output).toContain("What is React?");
    expect(output).toContain("React is a JavaScript library for React?.");
  });

  it("renders error message cleanly when agent emits error", async () => {
    const mockAgent = new MockAgent();
    mockAgent.runFn = async function* () {
      yield { type: "error", error: new Error("Model request failed.") };
    };

    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "Fail prompt");
    await delay(200);

    const output = lastFrame();
    expect(output).toContain("Fail prompt");
    expect(output).toContain("│ ✗ Error: Model request failed.");
  });

  it("handles cancellation via cancel()", async () => {
    const mockAgent = new MockAgent();

    mockAgent.runFn = async function* () {
      yield { type: "text", content: "Thinking long..." };
      await delay(500);
      yield { type: "done" };
    };

    const { stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "Long task");
    await delay(100);

    // Send Ctrl+C while stream is running
    stdin.write("\x03");
    await delay(100);

    expect(mockAgent.isCancelled).toBe(true);
  });

  it("renders approval prompt and approves when user submits 'y'", async () => {
    const mockAgent = new MockAgent();
    const resolver = new InteractiveApprovalResolver();

    mockAgent.runFn = async function* () {
      yield {
        type: "approval_required",
        request: {
          id: "req-1",
          toolName: "mock_write",
          category: "write",
          arguments: { path: "test.txt", content: "hello" },
          reason: "Tool 'mock_write' requires approval for write permission."
        }
      };

      const decision = await resolver.resolve({
        id: "req-1",
        toolName: "mock_write",
        category: "write",
        arguments: { path: "test.txt", content: "hello" }
      });

      if (decision.approved) {
        yield {
          type: "tool_result",
          result: { success: true, output: { path: "test.txt" } },
          callId: "call-1"
        };
      } else {
        yield {
          type: "tool_result",
          result: { success: false, error: { message: "Denied", code: "PERMISSION_DENIED" } },
          callId: "call-1"
        };
      }
      yield { type: "done" };
    };

    const { lastFrame, stdin } = render(
      <App agent={mockAgent} approvalResolver={resolver} cwd="/test" />
    );
    await delay(50);

    await typeAndSubmit(stdin, "Write test file");
    await delay(100);

    const promptFrame = lastFrame();
    expect(promptFrame).toContain("Run tool");
    expect(promptFrame).toContain("Tool: mock_write");
    expect(promptFrame).toContain("Yes (Approve)");

    // Submit 'y'
    await typeAndSubmit(stdin, "y");
    await delay(200);

    const finalFrame = lastFrame();
    expect(finalFrame).toContain("✓ tool");
  });

  it("approves tool execution via interactive arrow keys and Enter key submission", async () => {
    const mockAgent = new MockAgent();
    const resolver = new InteractiveApprovalResolver();

    mockAgent.runFn = async function* () {
      yield {
        type: "approval_required",
        request: {
          id: "req-arrow-1",
          toolName: "mock_write",
          category: "write",
          arguments: { path: "test.txt", content: "hello" },
          reason: "Tool 'mock_write' requires approval for write permission."
        }
      };

      const decision = await resolver.resolve({
        id: "req-arrow-1",
        toolName: "mock_write",
        category: "write",
        arguments: { path: "test.txt", content: "hello" }
      });

      if (decision.approved) {
        yield {
          type: "tool_result",
          result: { success: true, output: { path: "test.txt" } },
          callId: "call-arrow-1"
        };
      }
      yield { type: "done" };
    };

    const { lastFrame, stdin } = render(
      <App agent={mockAgent} approvalResolver={resolver} cwd="/test" />
    );
    await delay(50);

    await typeAndSubmit(stdin, "Write test file");
    await delay(100);

    let promptFrame = lastFrame() ?? "";
    expect(promptFrame).toContain("←/→ to select · Enter to confirm · y/n");
    expect(promptFrame).toContain("● No (Deny)");

    // Navigate left to Yes
    stdin.write("\u001B[D");
    await delay(50);

    promptFrame = lastFrame() ?? "";
    expect(promptFrame).toContain("● Yes (Approve)");

    // Press Enter to confirm Yes selection
    stdin.write("\r");
    await delay(200);

    const finalFrame = lastFrame();
    expect(finalFrame).toContain("✓ tool");
  });

  it("renders command to be executed in approval prompt when execute_command requires approval", async () => {
    const mockAgent = new MockAgent();
    const resolver = new InteractiveApprovalResolver();

    mockAgent.runFn = async function* () {
      yield {
        type: "approval_required",
        request: {
          id: "req-cmd-1",
          toolName: "execute_command",
          category: "execute",
          arguments: { command: "git status" },
          reason: "Tool 'execute_command' requires approval for execute permission."
        }
      };

      const decision = await resolver.resolve({
        id: "req-cmd-1",
        toolName: "execute_command",
        category: "execute",
        arguments: { command: "git status" }
      });

      if (decision.approved) {
        yield {
          type: "tool_result",
          result: { success: true, output: { stdout: "clean" } },
          callId: "call-cmd-1"
        };
      }
      yield { type: "done" };
    };

    const { lastFrame, stdin } = render(
      <App agent={mockAgent} approvalResolver={resolver} cwd="/test" />
    );
    await delay(50);

    await typeAndSubmit(stdin, "check status");
    await delay(100);

    const frame = lastFrame() ?? "";
    expect(frame).toContain("⚠ Run command");
    expect(frame).toContain("Tool: execute_command");
    expect(frame).toContain("Command: git status");
    expect(frame).toContain("Reason: Tool 'execute_command' requires approval for execute permission.");
  });

  it("denies tool execution by default when user presses Enter without navigating", async () => {
    const mockAgent = new MockAgent();
    const resolver = new InteractiveApprovalResolver();

    mockAgent.runFn = async function* () {
      yield {
        type: "approval_required",
        request: {
          id: "req-deny-1",
          toolName: "mock_write",
          category: "write",
          arguments: { path: "test.txt", content: "hello" },
          reason: "Tool 'mock_write' requires approval for write permission."
        }
      };

      const decision = await resolver.resolve({
        id: "req-deny-1",
        toolName: "mock_write",
        category: "write",
        arguments: { path: "test.txt", content: "hello" }
      });

      if (!decision.approved) {
        yield {
          type: "tool_result",
          result: { success: false, error: { message: "Tool execution was denied by the user." } },
          callId: "call-deny-1"
        };
      }
      yield { type: "done" };
    };

    const { lastFrame, stdin } = render(
      <App agent={mockAgent} approvalResolver={resolver} cwd="/test" />
    );
    await delay(50);

    await typeAndSubmit(stdin, "Write test file");
    await delay(100);

    const promptFrame = lastFrame() ?? "";
    expect(promptFrame).toContain("←/→ to select · Enter to confirm · y/n");
    expect(promptFrame).toContain("● No (Deny)");

    // Press Enter directly to confirm default denial
    stdin.write("\r");
    await delay(200);

    const finalFrame = lastFrame();
    expect(finalFrame).toContain("✗ tool");
  });

  it("renders file edit approval specifically with structured change review", async () => {
    const mockAgent = new MockAgent();
    const resolver = new InteractiveApprovalResolver();

    mockAgent.runFn = async function* () {
      yield {
        type: "approval_required",
        request: {
          id: "req-edit-1",
          toolName: "edit_file",
          category: "write",
          arguments: {
            path: "src/components/Header.tsx"
          },
          changeReview: {
            files: [
              {
                path: "src/components/Header.tsx",
                operation: "modified",
                additions: 1,
                deletions: 1,
                diff: "--- src/components/Header.tsx\n+++ src/components/Header.tsx\n@@ -1,2 @@\n-old\n+new"
              }
            ],
            totalAddedLines: 1,
            totalRemovedLines: 1,
            truncated: false
          },
          reason: "File modification requires approval"
        }
      };

      const decision = await resolver.resolve({
        id: "req-edit-1",
        toolName: "edit_file",
        category: "write",
        arguments: { path: "src/components/Header.tsx" }
      });

      if (decision.approved) {
        yield {
          type: "tool_result",
          result: { success: true, output: { path: "src/components/Header.tsx" } },
          callId: "call-edit-1"
        };
      }
      yield { type: "done" };
    };

    const { lastFrame, stdin } = render(
      <App agent={mockAgent} approvalResolver={resolver} cwd="/test" />
    );
    await delay(50);

    await typeAndSubmit(stdin, "Edit header");
    await delay(100);

    const frame = lastFrame();
    expect(frame).toContain("⚠ Edit file");
    expect(frame).toContain("src/components/Header.tsx");
    expect(frame).toContain("Change:");
    expect(frame).toContain("+1 -1");
    expect(frame).toContain("+new");
  });

  it("renders plan creation and step lifecycle cleanly without chain-of-thought", async () => {
    const mockAgent = new MockAgent();

    mockAgent.runFn = async function* () {
      yield {
        type: "plan_created",
        plan: {
          planId: "plan-1",
          runId: "run-1",
          createdAt: Date.now(),
          userRequestSummary: "Add authentication",
          objective: "Add authentication",
          status: "ready",
          steps: [
            {
              stepId: "step-1",
              order: 1,
              title: "Inspect auth utils",
              objective: "Inspect auth utils",
              type: "inspect",
              dependencies: [],
              riskLevel: "low",
              verificationRequired: false,
              status: "pending"
            },
            {
              stepId: "step-2",
              order: 2,
              title: "Implement auth provider",
              objective: "Implement auth provider",
              type: "modify",
              dependencies: ["step-1"],
              riskLevel: "normal",
              verificationRequired: true,
              status: "pending"
            }
          ],
          risks: []
        }
      };
      yield { type: "plan_step_started", planId: "plan-1", stepId: "step-1", stepIndex: 0 };
      yield { type: "plan_step_completed", planId: "plan-1", stepId: "step-1", stepIndex: 0 };
      yield { type: "text", content: "Auth structure inspected." };
      yield { type: "done" };
    };

    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "Add authentication");
    await delay(200);

    const frame = lastFrame();
    expect(frame).toContain("Plan: Add authentication");
    expect(frame).toContain("Inspect auth utils");
    expect(frame).toContain("Auth structure inspected.");
    // Verify no internal reasoning/chain-of-thought dumped
    expect(frame).not.toContain("chain-of-thought");
  });

  it("renders recovery status messages concisely in CLI UX", async () => {
    const mockAgent = new MockAgent();

    mockAgent.runFn = async function* () {
      yield {
        type: "tool_call",
        call: { id: "call-read", name: "read_file", arguments: { path: "src/wrong.tsx" } }
      };
      yield {
        type: "tool_result",
        callId: "call-read",
        result: {
          success: false,
          error: { message: "File not found", code: "NOT_FOUND" }
        }
      };
      yield {
        type: "tool_call",
        call: { id: "call-edit", name: "edit_file", arguments: { path: "src/conflict.tsx" } }
      };
      yield {
        type: "tool_result",
        callId: "call-edit",
        result: {
          success: false,
          error: { message: "Context stale", code: "EDIT_CONFLICT" }
        }
      };
      yield {
        type: "tool_call",
        call: { id: "call-loop", name: "search_files", arguments: { query: "repeated" } }
      };
      yield {
        type: "tool_result",
        callId: "call-loop",
        result: {
          success: false,
          error: { message: "Loop detected", code: "REPEATED_CALL_LOOP" }
        }
      };
      yield { type: "text", content: "Recovery sequence complete." };
      yield { type: "done" };
    };

    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "Trigger recovery statuses");
    await delay(200);

    const frame = lastFrame();
    expect(frame).toContain("⚠ read_file: File not found — searching again");
    expect(frame).toContain("⚠ edit_file: Edit conflict — refreshing file context");
    expect(frame).toContain("⚠ search_files: Repeated call loop detected — adapting strategy");
    expect(frame).toContain("Recovery sequence complete.");
  });

  it("renders completed task summary with changed files and verification commands", async () => {
    const mockAgent = new MockAgent();

    mockAgent.runFn = async function* () {
      yield { type: "text", content: "Applied all changes." };
      yield {
        type: "task_summary",
        summary: {
          status: "completed",
          completedFiles: ["src/components/LoginButton.tsx"],
          verifiedCommands: ["npm test"],
          completedRequirements: ["Update login button text"],
          remainingRequirements: []
        }
      };
      yield { type: "done" };
    };

    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "Complete login button");
    await delay(200);

    const frame = lastFrame();
    expect(frame).toContain("✓ Task completed");
    expect(frame).toContain("Changed:");
    expect(frame).toContain("src/components/LoginButton.tsx");
    expect(frame).toContain("Verified:");
    expect(frame).toContain("npm test");
  });

  it("does not append redundant task summary card on read-only completed queries", async () => {
    const mockAgent = new MockAgent();

    mockAgent.runFn = async function* () {
      yield { type: "text", content: "Your git working tree has 2 unstaged files." };
      yield {
        type: "task_summary",
        summary: {
          status: "completed",
          completedFiles: [],
          verifiedCommands: ["git status"],
          completedRequirements: [],
          remainingRequirements: []
        }
      };
      yield { type: "done" };
    };

    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "check my git status and tell me what probblem are there");
    await delay(200);

    const frame = lastFrame();
    expect(frame).toContain("Your git working tree has 2 unstaged files.");
    expect(frame).not.toContain("✓ Task completed");
    expect(frame).not.toContain("Task 1");
    expect(frame).not.toContain("Request:");
    expect(frame).not.toContain("Verified:");
  });

  it("renders blocked task summary with reason and remaining requirements", async () => {
    const mockAgent = new MockAgent();

    mockAgent.runFn = async function* () {
      yield {
        type: "task_summary",
        summary: {
          status: "blocked",
          completedFiles: ["src/components/LoginButton.tsx"],
          verifiedCommands: [],
          completedRequirements: ["UI update"],
          remainingRequirements: ["Run integration tests"],
          blockedReason: "Permission denied for execute_command"
        }
      };
      yield { type: "done" };
    };

    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "Blocked task");
    await delay(200);

    const frame = lastFrame();
    expect(frame).toContain("⚠ Task blocked");
    expect(frame).toContain("Reason:");
    expect(frame).toContain("Permission denied for execute_command");
    expect(frame).toContain("Remaining:");
    expect(frame).toContain("Run integration tests");
  });

  it("handles /help command", async () => {
    const mockAgent = new MockAgent();
    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "/help");
    await delay(100);

    const frame = lastFrame();
    expect(frame).toContain("Available Commands:");
    expect(frame).toContain("/help");
    expect(frame).toContain("/status");
    expect(frame).toContain("/history");
    expect(frame).toContain("/tasks");
    expect(frame).toContain("/task");
    expect(frame).toContain("/sessions");
    expect(frame).toContain("/clear");
    expect(frame).toContain("/exit");
  });

  it("handles /status command without leaking secrets", async () => {
    const mockAgent = new MockAgent();
    const { lastFrame, stdin } = render(
      <App
        agent={mockAgent}
        cwd="/test/workspace"
        providerName="gemini"
        modelName="gemini-2.5-flash"
      />
    );
    await delay(50);

    await typeAndSubmit(stdin, "/status");
    await delay(100);

    const frame = lastFrame();
    expect(frame).toContain("FeCode");
    expect(frame).toContain("Provider:");
    expect(frame).toContain("gemini");
    expect(frame).toContain("Model:");
    expect(frame).toContain("gemini-2.5-flash");
    expect(frame).toContain("Working directory:");
    expect(frame).toContain("/test/workspace");
    expect(frame).toContain("Session:");
    expect(frame).not.toContain("sk-");
    expect(frame).not.toContain("AIza");
  });

  describe("MCP server status (real connections, no mocked SDK)", () => {
    const ECHO_SERVER_PATH = path.join(
      __dirname,
      "..",
      "..",
      "..",
      "packages",
      "agent",
      "src",
      "mcp",
      "fixtures",
      "echoServer.mjs"
    );

    it("handles /mcp command with no servers configured", async () => {
      const mockAgent = new MockAgent();
      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      await typeAndSubmit(stdin, "/mcp");
      await delay(100);

      const frame = lastFrame();
      expect(frame).toContain("MCP Servers");
      expect(frame).toContain("No MCP servers configured");
    });

    it("handles /mcp command after a real server connected, showing its tool count", async () => {
      const { DefaultToolRegistry } = await import("@fecode/models");
      const { registerMcpServers } = await import("@fecode/agent");
      const registry = new DefaultToolRegistry();
      const mcpStatus = await registerMcpServers(registry, {
        fixture: { command: "node", args: [ECHO_SERVER_PATH] }
      });
      expect(mcpStatus.connected).toEqual(["fixture"]);

      const mockAgent = new MockAgent();
      const { lastFrame, stdin } = render(
        <App agent={mockAgent} cwd="/test" mcpStatus={mcpStatus} />
      );
      await delay(50);

      await typeAndSubmit(stdin, "/mcp");
      await delay(100);

      const frame = lastFrame();
      expect(frame).toContain("MCP Servers");
      expect(frame).toContain("fixture");
      expect(frame).toContain("1 tool(s)");
      expect(frame).not.toContain("✗");
    }, 15000);

    it("shows a non-fatal warning banner when a real MCP server fails to connect, without blocking the rest of the UI", async () => {
      const { DefaultToolRegistry } = await import("@fecode/models");
      const { registerMcpServers } = await import("@fecode/agent");
      const registry = new DefaultToolRegistry();
      const mcpStatus = await registerMcpServers(registry, {
        broken: { command: "node", args: ["/path/does/not/exist/not-a-real-server.mjs"] }
      });
      expect(mcpStatus.failed).toHaveLength(1);
      expect(mcpStatus.failed[0].name).toBe("broken");

      const mockAgent = new MockAgent();
      const { lastFrame, stdin } = render(
        <App agent={mockAgent} cwd="/test" mcpStatus={mcpStatus} />
      );
      await delay(50);

      const frame = lastFrame();
      expect(frame).toContain("MCP Server Connection Issue");
      expect(frame).toContain("broken");
      expect(frame).toContain("Other tools remain available");

      // The rest of the UI must still be fully usable despite the failed server.
      await typeAndSubmit(stdin, "/status");
      await delay(100);
      expect(lastFrame()).toContain("Provider:");
    }, 15000);
  });

  it("handles /clear command", async () => {
    const mockAgent = new MockAgent();
    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "Hello turn");
    await delay(100);
    expect(lastFrame()).toContain("Response to: Hello turn");

    await typeAndSubmit(stdin, "/clear");
    await delay(100);

    const frame = lastFrame();
    expect(frame).toContain("✓ Conversation cleared");
    expect(frame).toContain("Session history remains available through:");
    expect(frame).not.toContain("Hello turn");
  });

  it("handles /history, /tasks, and /task commands", async () => {
    const mockAgent = new MockAgent();
    const initialSessionData: PersistedSessionData = {
      version: 1,
      sessionId: "session-hist-test",
      workingDirectory: process.cwd(),
      provider: "gemini",
      model: "gemini-2.5-flash",
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      taskCount: 2,
      status: "completed",
      completedTaskSummaries: [
        {
          taskIndex: 1,
          request: "Add login validation",
          status: "completed",
          completedFiles: ["src/components/LoginForm.tsx"],
          verifiedCommands: ["npm test"],
          completedRequirements: [],
          remainingRequirements: []
        },
        {
          taskIndex: 2,
          request: "Fix auth tests",
          status: "blocked",
          blockedReason: "Verification failed after 3 attempts",
          completedFiles: [],
          verifiedCommands: [],
          completedRequirements: [],
          remainingRequirements: ["Integration test suite"]
        }
      ],
      messages: []
    };

    const { lastFrame, stdin } = render(
      <App
        agent={mockAgent}
        cwd={process.cwd()}
        initialSessionData={initialSessionData}
      />
    );
    await delay(50);

    // Test /history
    await typeAndSubmit(stdin, "/history");
    await delay(100);
    const histFrame = lastFrame();
    expect(histFrame).toContain("Session History");
    expect(histFrame).toContain("Fix auth tests");
    expect(histFrame).toContain("Add login validation");

    // Test /tasks
    await typeAndSubmit(stdin, "/tasks");
    await delay(100);
    const tasksFrame = lastFrame();
    expect(tasksFrame).toContain("Tasks");
    expect(tasksFrame).toContain("✓ 1  Add login validation");
    expect(tasksFrame).toContain("⚠ 2  Fix auth tests");

    // Test /task (no active task)
    await typeAndSubmit(stdin, "/task");
    await delay(100);
    expect(lastFrame()).toContain("Current Task");
    expect(lastFrame()).toContain("No active task.");

    // Test /task 1
    await typeAndSubmit(stdin, "/task 1");
    await delay(100);
    const t1Frame = lastFrame();
    expect(t1Frame).toContain("Task 1");
    expect(t1Frame).toContain("Status:");
    expect(t1Frame).toContain("completed");
    expect(t1Frame).toContain("Request:");
    expect(t1Frame).toContain("Add login validation");
    expect(t1Frame).toContain("Changed:");
    expect(t1Frame).toContain("src/components/LoginForm.tsx");

    // Test /task 99 (invalid)
    await typeAndSubmit(stdin, "/task 99");
    await delay(100);
    expect(lastFrame()).toContain("✗ Task not found: 99");
  });

  it("handles /exit command", async () => {
    let exited = false;
    const mockAgent = new MockAgent();
    const { stdin } = render(
      <App agent={mockAgent} cwd="/test" onExit={() => (exited = true)} />
    );
    await delay(50);

    await typeAndSubmit(stdin, "/exit");
    await delay(100);

    expect(exited).toBe(true);
  });

  it("handles /git command cleanly", async () => {
    const mockAgent = new MockAgent();
    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "/git");
    await delay(100);

    const frame = lastFrame();
    expect(frame).toContain("Git");
  });

  it("switches to git workspace view on /git and returns to main view on Escape", async () => {
    const mockAgent = new MockAgent();
    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "/git");
    await delay(100);

    let frame = lastFrame() ?? "";
    expect(frame).toContain("workspace");

    // Press Escape to return to main view
    stdin.write("\u001B");
    await delay(100);

    frame = lastFrame() ?? "";
    expect(frame).not.toContain("Git executable not available");
    expect(frame).not.toContain("Ready for task");
    expect(frame).toContain("ctrl+c exit");
  });

  it("handles /checkpoints and /checkpoint commands", async () => {
    const mockAgent = new MockAgent();
    const mockGitRepo = new DefaultGitRepository(async () => ({
      stdout: "",
      stderr: "",
      exitCode: 1
    }));
    const isolatedStore = new (await import("@fecode/agent")).DefaultCheckpointStore(
      await fs.mkdtemp(path.join(os.tmpdir(), "fecode-cli-cp-"))
    );
    const isolatedCpManager = new (await import("@fecode/agent")).DefaultCheckpointManager(
      isolatedStore,
      mockGitRepo
    );

    const { lastFrame, stdin } = render(
      <App
        agent={mockAgent}
        cwd="/test"
        gitRepository={mockGitRepo}
        checkpointManager={isolatedCpManager}
      />
    );
    await delay(50);

    // Test /checkpoints (empty)
    await typeAndSubmit(stdin, "/checkpoints");
    await delay(100);
    expect(lastFrame()).toContain("Checkpoints");

    // Test /checkpoint (create new checkpoint)
    await typeAndSubmit(stdin, "/checkpoint");
    await delay(100);
    expect(lastFrame()).toContain("Checkpoint created");

    // Test /recover status
    await typeAndSubmit(stdin, "/recover status");
    await delay(100);
    expect(lastFrame()).toContain("Recovery");

    // Test /recover preview without id
    await typeAndSubmit(stdin, "/recover preview");
    await delay(100);
    expect(lastFrame()).toContain("✗ Please specify a checkpoint ID");
  });

  it("handles /debug diagnostics slash command", async () => {
    const mockAgent = new MockAgent();
    mockAgent.getRunSummary = () => ({
      runId: "test-run-123",
      startedAt: Date.now() - 1000,
      completedAt: Date.now(),
      durationMs: 1000,
      finalStatus: "completed",
      cwd: "/test",
      userRequestSummary: "Test request",
      activeSkills: [],
      initialRiskLevel: "low",
      riskReasons: [],
      requiresCheckpoint: false,
      requiresExplicitApproval: false,
      verificationAttempts: 0,
      maxVerificationAttempts: 3,
      recoveryAttempts: 0,
      maxRecoveryAttempts: 1,
      tools: [],
      commands: [],
      files: { modified: [], created: [], deleted: [] },
      lifecycleTransitions: []
    });
    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "/debug");
    await delay(100);

    const frame = lastFrame();
    expect(frame).toContain("Run: test-run-123");
    expect(frame).toContain("Status: completed");
  });

  it("handles /runs and /run commands", async () => {
    const mockAgent = new MockAgent();
    const sampleRun: import("@fecode/agent").DurableRunRecord = {
      schemaVersion: 1,
      runId: "run-cli-test-1",
      projectId: "proj-test",
      cwd: "/test",
      userRequestSummary: "Test CLI run history",
      startedAt: Date.now() - 5000,
      completedAt: Date.now(),
      durationMs: 5000,
      finalStatus: "completed",
      executionState: "completed",
      activeSkills: [],
      initialRiskLevel: "normal",
      riskReasons: [],
      requiresCheckpoint: false,
      requiresExplicitApproval: false,
      verificationAttempts: 0,
      maxVerificationAttempts: 3,
      recoveryAttempts: 0,
      maxRecoveryAttempts: 1,
      tools: [],
      commands: [],
      files: { modified: [], created: [], deleted: [] },
      lifecycleTransitions: []
    };

    mockAgent.listHistoricalRuns = async () => [sampleRun];
    mockAgent.getHistoricalRun = async (id: string) =>
      id === "run-cli-test-1" ? sampleRun : null;

    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    // /runs
    await typeAndSubmit(stdin, "/runs");
    await delay(100);
    expect(lastFrame()).toContain("run-cli-test-1");

    // /run <id>
    await typeAndSubmit(stdin, "/run run-cli-test-1");
    await delay(100);
    expect(lastFrame()).toContain("Project:   proj-test");
  });

  it("handles /resume <runId> command", async () => {
    const mockAgent = new MockAgent();
    mockAgent.prepareResume = async (id: string) => ({
      canResume: true,
      originalRun: {
        schemaVersion: 1,
        runId: id,
        projectId: "proj-test",
        cwd: "/test",
        userRequestSummary: "Fix authentication bug",
        startedAt: Date.now() - 10000,
        finalStatus: "failed",
        executionState: "failed",
        activeSkills: [],
        initialRiskLevel: "normal",
        riskReasons: [],
        requiresCheckpoint: false,
        requiresExplicitApproval: false,
        verificationAttempts: 1,
        maxVerificationAttempts: 3,
        recoveryAttempts: 0,
        maxRecoveryAttempts: 1,
        tools: [],
        commands: [],
        files: { modified: [], created: [], deleted: [] },
        lifecycleTransitions: []
      },
      suggestedParentRunId: id,
      newRunId: "run-resume-new-123",
      resumeDepth: 1,
      workspaceChanged: false,
      workspaceDiffReasons: [],
      reassessedRisk: {
        level: "normal",
        reasons: [],
        affectedFiles: 0,
        requiresCheckpoint: false,
        requiresExplicitApproval: false
      },
      reassessedSkills: [],
      requiresUserConfirmation: false,
      explanation: `Resuming task from run ${id}`
    });

    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "/resume run-orig-123");
    await delay(100);

    expect(lastFrame()).toContain("Resume Task Request:");
    expect(lastFrame()).toContain("run-orig-123");
    expect(lastFrame()).toContain("Resume this task as a new run? [y/N]");

    // Confirm with y
    await typeAndSubmit(stdin, "y");
    await delay(100);
    expect(lastFrame()).toContain("Resuming run run-orig-123");
    expect(lastFrame()).toContain("Resumed output for run-orig-123");
  });

  it("handles /resume cancellation when user inputs n", async () => {
    const mockAgent = new MockAgent();
    mockAgent.prepareResume = async (id: string) => ({
      canResume: true,
      originalRun: {
        schemaVersion: 1,
        runId: id,
        projectId: "proj-test",
        cwd: "/test",
        userRequestSummary: "Test cancellation",
        startedAt: Date.now() - 10000,
        finalStatus: "failed",
        executionState: "failed",
        activeSkills: [],
        initialRiskLevel: "normal",
        riskReasons: [],
        requiresCheckpoint: false,
        requiresExplicitApproval: false,
        verificationAttempts: 1,
        maxVerificationAttempts: 3,
        recoveryAttempts: 0,
        maxRecoveryAttempts: 1,
        tools: [],
        commands: [],
        files: { modified: [], created: [], deleted: [] },
        lifecycleTransitions: []
      },
      suggestedParentRunId: id,
      newRunId: "run-resume-cancelled-123",
      resumeDepth: 1,
      workspaceChanged: false,
      workspaceDiffReasons: [],
      reassessedRisk: {
        level: "normal",
        reasons: [],
        affectedFiles: 0,
        requiresCheckpoint: false,
        requiresExplicitApproval: false
      },
      reassessedSkills: [],
      requiresUserConfirmation: false,
      explanation: `Resuming task from run ${id}`
    });

    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "/resume run-to-cancel");
    await delay(100);
    expect(lastFrame()).toContain("Resume this task as a new run? [y/N]");

    await typeAndSubmit(stdin, "n");
    await delay(100);
    expect(lastFrame()).toContain("✗ Resume cancelled by user.");
  });

  it("handles /plan command displaying active plan details", async () => {
    const mockAgent = new MockAgent();
    mockAgent.getTaskPlan = () => ({
      planId: "plan-test-123",
      runId: "run-test-1",
      createdAt: Date.now(),
      userRequestSummary: "Test plan request",
      objective: "Verify plan CLI rendering",
      steps: [
        {
          stepId: "step-1",
          order: 1,
          title: "Inspect files",
          objective: "Read app.ts",
          type: "inspect",
          dependencies: [],
          riskLevel: "low",
          verificationRequired: false,
          status: "completed"
        },
        {
          stepId: "step-2",
          order: 2,
          title: "Modify app.ts",
          objective: "Apply code changes",
          type: "modify",
          dependencies: ["step-1"],
          riskLevel: "normal",
          verificationRequired: true,
          status: "pending"
        }
      ],
      risks: [],
      status: "ready"
    });

    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "/plan");
    await delay(100);

    const frame = lastFrame();
    expect(frame).toContain("Task Execution Plan: plan-test-123");
    expect(frame).toContain("Verify plan CLI rendering");
    expect(frame).toContain("[1] Inspect files");
    expect(frame).toContain("completed ✓");
    expect(frame).toContain("[2] Modify app.ts");
  });

  it("handles /plan <runId> displaying historical run plan summary", async () => {
    const mockAgent = new MockAgent();
    mockAgent.getRunSummary = () => ({
      runId: "run-hist-999",
      startedAt: Date.now() - 10000,
      finalStatus: "completed",
      cwd: "/test",
      userRequestSummary: "Fix bug",
      activeSkills: [],
      initialRiskLevel: "normal",
      riskReasons: [],
      requiresCheckpoint: false,
      requiresExplicitApproval: false,
      verificationAttempts: 1,
      maxVerificationAttempts: 3,
      recoveryAttempts: 0,
      maxRecoveryAttempts: 1,
      tools: [],
      commands: [],
      files: { modified: [], created: [], deleted: [] },
      lifecycleTransitions: [],
      planId: "plan-hist-999",
      planStatus: "completed",
      totalPlanSteps: 3,
      completedPlanSteps: 3,
      planSummary: "Historical task plan objective"
    });

    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "/plan run-hist-999");
    await delay(100);

    const frame = lastFrame();
    expect(frame).toContain("Task Plan for Run: run-hist-999");
    expect(frame).toContain("plan-hist-999");
    expect(frame).toContain("3/3 completed");
  });

  it("handles unknown slash commands", async () => {
    const mockAgent = new MockAgent();
    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "/unknown_cmd");
    await delay(100);

    const frame = lastFrame();
    expect(frame).toContain("✗ Unknown command: /unknown_cmd. Type /help for available commands.");
  });

  it("safely ignores empty and whitespace-only input", async () => {
    let callCount = 0;
    const mockAgent = new MockAgent();
    mockAgent.runFn = async function* () {
      callCount++;
      yield { type: "text", content: "Response" };
      yield { type: "done" };
    };

    const { stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "");
    await delay(50);
    await typeAndSubmit(stdin, "   ");
    await delay(50);

    expect(callCount).toBe(0);
  });

  it("displays elevated risk indicator when prompt requests dependency changes", async () => {
    const mockAgent = new MockAgent();
    mockAgent.runFn = async function* () {
      yield { type: "text", content: "Dependencies updated." };
      yield { type: "done" };
    };

    const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
    await delay(50);

    await typeAndSubmit(stdin, "npm install axios and configure it");
    await delay(100);

    const frame = lastFrame();
    expect(frame).toContain("Elevated-risk task");
    expect(frame).toContain("Checkpoint required");
  });

  it("handles /sessions, /resume, and /delete-session commands", async () => {
    const mockAgent = new MockAgent();

    // Mock SessionStore
    const savedSessions = new Map<string, PersistedSessionData>();
    savedSessions.set("session-demo-1", {
      version: 1,
      sessionId: "session-demo-1",
      workingDirectory: process.cwd(),
      provider: "gemini",
      model: "gemini-2.5-flash",
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      taskCount: 2,
      status: "completed",
      completedTaskSummaries: [
        {
          taskIndex: 1,
          request: "Previous task 1",
          status: "completed",
          completedFiles: [],
          verifiedCommands: [],
          completedRequirements: [],
          remainingRequirements: []
        }
      ],
      messages: [
        { role: "user", content: "Previous question" },
        { role: "assistant", content: "Previous answer" }
      ]
    });
    savedSessions.set("session-missing-dir", {
      version: 1,
      sessionId: "session-missing-dir",
      workingDirectory: "/nonexistent/path/for/test",
      provider: "gemini",
      model: "gemini-2.5-flash",
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      taskCount: 1,
      status: "completed",
      completedTaskSummaries: [],
      messages: []
    });

    const mockStore: SessionStore = {
      save: async (session: PersistedSessionData) => {
        savedSessions.set(session.sessionId, session);
      },
      load: async (sessionId: string) => {
        const found = savedSessions.get(sessionId);
        if (!found) throw new Error(`Session not found: ${sessionId}`);
        return found;
      },
      list: async () => {
        return Array.from(savedSessions.values()).map((s) => ({
          sessionId: s.sessionId,
          workingDirectory: s.workingDirectory,
          provider: s.provider,
          model: s.model,
          startedAt: s.startedAt,
          updatedAt: s.updatedAt,
          taskCount: s.taskCount,
          status: s.status,
          latestTaskSummary: s.completedTaskSummaries?.[0]
        }));
      },
      delete: async (sessionId: string) => {
        return savedSessions.delete(sessionId);
      }
    };

    const mockGitRepo = new DefaultGitRepository(async () => ({
      stdout: "",
      stderr: "",
      exitCode: 1
    }));

    const { lastFrame, stdin } = render(
      <App
        agent={mockAgent}
        cwd={process.cwd()}
        sessionStore={mockStore}
        gitRepository={mockGitRepo}
      />
    );
    await delay(50);

    // Test /sessions
    await typeAndSubmit(stdin, "/sessions");
    await delay(100);
    expect(lastFrame()).toContain("Saved Sessions");
    // Test /sessions page 2 when sessions exceed page limit
    for (let i = 2; i <= 15; i++) {
      savedSessions.set(`session-demo-${i}`, {
        version: 1,
        sessionId: `session-demo-${i}`,
        workingDirectory: process.cwd(),
        provider: "gemini",
        model: "gemini-2.5-flash",
        taskCount: i,
        status: "idle",
        completedTaskSummaries: [],
        messages: [],
        startedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    }
    await typeAndSubmit(stdin, "/sessions 2");
    await delay(100);
    expect(lastFrame()).toContain("Showing 11–16 of 16 sessions (Page 2 of 2)");

    // Test /resume with missing directory
    await typeAndSubmit(stdin, "/resume session-missing-dir");
    await delay(100);
    expect(lastFrame()).toContain("⚠ Working directory no longer exists");

    // Test /resume session-demo-1
    await typeAndSubmit(stdin, "/resume session-demo-1");
    await delay(100);
    const resumeFrame = lastFrame();
    expect(resumeFrame).toContain("Resumed session");
    expect(resumeFrame).toContain("session-demo-1");
    expect(resumeFrame).toContain("Previous tasks:");
    expect(resumeFrame).toContain("✓ Previous task 1");

    // Test /delete-session session-demo-1
    await typeAndSubmit(stdin, "/delete-session session-demo-1");
    await delay(100);
    expect(lastFrame()).toContain("✓ Deleted session: session-demo-1");
  });

  it("renders plan execution orchestration events cleanly in CLI stream", async () => {
    const mockAgent = new MockAgent();
    mockAgent.runFn = async function* () {
      yield {
        type: "plan_execution_started",
        planId: "plan-test-1",
        totalSteps: 2
      };
      yield {
        type: "plan_step_started",
        planId: "plan-test-1",
        stepId: "step-1",
        stepIndex: 0,
        title: "Inspect codebase"
      };
      yield {
        type: "plan_step_completed",
        planId: "plan-test-1",
        stepId: "step-1",
        stepIndex: 0,
        durationMs: 150
      };
      yield {
        type: "plan_step_skipped",
        planId: "plan-test-1",
        stepId: "step-2",
        stepIndex: 1,
        reason: "Prerequisite not required"
      };
      yield {
        type: "plan_execution_completed",
        planId: "plan-test-1",
        completedSteps: 1,
        totalSteps: 2,
        durationMs: 300
      };
      yield { type: "done" };
    };

    const mockGitRepo = new DefaultGitRepository(async () => ({
      stdout: "",
      stderr: "",
      exitCode: 1
    }));

    const { lastFrame, stdin } = render(
      <App
        agent={mockAgent}
        cwd={process.cwd()}
        gitRepository={mockGitRepo}
      />
    );
    await delay(50);

    await typeAndSubmit(stdin, "Execute approved plan");
    await delay(150);

    const frame = lastFrame();
    expect(frame).toContain("Plan approved. Executing 2 steps...");
    expect(frame).toContain("[1] Inspect codebase");
    expect(frame).toContain("EXECUTING");
    expect(frame).toContain("✓ COMPLETED");
    expect(frame).toContain("⊘ SKIPPED (Prerequisite not required)");
    expect(frame).toContain("✓ Plan completed (1/2 steps).");
  });

  it("handles /replan workflow with prompt and explicit user confirmation", async () => {
    const mockAgent = new MockAgent();
    mockAgent.prepareReplan = async () => ({
      eligible: true,
      reason: "stale_workspace",
      explanation: "Button.tsx changed externally",
      previousPlanId: "plan-stale-99",
      workspaceChanged: true,
      riskChanged: false,
      planStale: true,
      requiresUserConfirmation: true,
      replanDepth: 1,
      maxReplanDepth: 3,
      isLimitReached: false,
      previousPlan: {
        planId: "plan-stale-99",
        runId: "run-99",
        createdAt: Date.now(),
        userRequestSummary: "Update button style",
        objective: "Update button styling",
        steps: [
          {
            stepId: "step-1",
            order: 1,
            title: "Inspect style",
            objective: "Read style",
            type: "inspect",
            dependencies: [],
            riskLevel: "low",
            verificationRequired: false,
            status: "completed"
          }
        ],
        risks: [],
        status: "superseded"
      }
    });

    mockAgent.executeReplan = async () => ({
      previousPlanId: "plan-stale-99",
      newPlanId: "plan-adapted-100",
      status: "created",
      reason: "stale_workspace",
      createdAt: Date.now(),
      newPlan: {
        planId: "plan-adapted-100",
        runId: "run-replan-100",
        createdAt: Date.now(),
        userRequestSummary: "Update button style",
        objective: "Update button styling",
        steps: [
          {
            stepId: "step-1",
            order: 1,
            title: "Re-inspect style after external edit",
            objective: "Read style",
            type: "inspect",
            dependencies: [],
            riskLevel: "low",
            verificationRequired: false,
            status: "pending"
          }
        ],
        risks: [],
        status: "ready",
        parentPlanId: "plan-stale-99",
        replanDepth: 1
      }
    });

    const mockGitRepo = new DefaultGitRepository(async () => ({
      stdout: "",
      stderr: "",
      exitCode: 1
    }));

    const { lastFrame, stdin } = render(
      <App
        agent={mockAgent}
        cwd={process.cwd()}
        gitRepository={mockGitRepo}
      />
    );
    await delay(50);

    // 1. Run /replan
    await typeAndSubmit(stdin, "/replan");
    await delay(100);

    let frame = lastFrame();
    expect(frame).toContain("Replanning Assessment:");
    expect(frame).toContain("plan-stale-99");
    expect(frame).toContain("Button.tsx changed externally");
    expect(frame).toContain("Create a new execution plan using the current workspace? [y/N]");

    // 2. Confirm replan with 'y'
    await typeAndSubmit(stdin, "y");
    await delay(150);

    frame = lastFrame();
    expect(frame).toContain("✓ Created replacement plan: plan-adapted-100");
    expect(frame).toContain("Re-inspect style after external edit");
  });

  it("handles /replan cancellation when user responds 'n'", async () => {
    const mockAgent = new MockAgent();
    mockAgent.prepareReplan = async () => ({
      eligible: true,
      reason: "user_requested",
      explanation: "User requested replanning",
      previousPlanId: "plan-active-1",
      workspaceChanged: false,
      riskChanged: false,
      planStale: false,
      requiresUserConfirmation: true,
      replanDepth: 1,
      maxReplanDepth: 3,
      isLimitReached: false
    });

    const mockGitRepo = new DefaultGitRepository(async () => ({
      stdout: "",
      stderr: "",
      exitCode: 1
    }));

    const { lastFrame, stdin } = render(
      <App
        agent={mockAgent}
        cwd={process.cwd()}
        gitRepository={mockGitRepo}
      />
    );
    await delay(50);

    await typeAndSubmit(stdin, "/replan");
    await delay(100);

    let frame = lastFrame();
    expect(frame).toContain("Create a new execution plan using the current workspace? [y/N]");

    // Respond 'n'
    await typeAndSubmit(stdin, "n");
    await delay(100);

    frame = lastFrame();
    expect(frame).toContain("Replanning cancelled.");
  });

  it("renders execution feedback and step retries during plan execution", async () => {
    const mockAgent = new MockAgent();
    mockAgent.runFn = async function* () {
      yield {
        type: "execution_feedback_detected",
        runId: "run-fb-1",
        planId: "plan-fb-1",
        stepId: "step-1",
        feedbackId: "fb-1",
        kind: "tool_failure",
        severity: "warning",
        summary: "Syntax error on line 12, attempting retry",
        recommendedAction: "retry",
        timestamp: Date.now()
      };
      yield {
        type: "step_retry_started",
        runId: "run-fb-1",
        planId: "plan-fb-1",
        stepId: "step-1",
        attempt: 2,
        maxAttempts: 3,
        reason: "Syntax error on line 12",
        timestamp: Date.now()
      };
      yield {
        type: "step_retry_completed",
        runId: "run-fb-1",
        planId: "plan-fb-1",
        stepId: "step-1",
        attempt: 2,
        success: true,
        timestamp: Date.now()
      };
      yield { type: "done" };
    };

    const { lastFrame, stdin } = render(
      <App agent={mockAgent} cwd="/test/dir" />
    );
    await delay(50);

    await typeAndSubmit(stdin, "Implement feature");
    await delay(200);

    const frame = lastFrame();
    expect(frame).toContain("⚠ Feedback: Syntax error on line 12, attempting retry");
    expect(frame).toContain("⟳ Retrying Step step-1 (attempt 2/3): Syntax error on line 12");
    expect(frame).toContain("✓ Step retry succeeded on attempt 2");
  });

  it("renders plan_blocked prompt and handles user choosing continue ('c')", async () => {
    const mockAgent = new MockAgent();
    mockAgent.getTaskPlan = () => ({
      planId: "plan-blocked-1",
      runId: "run-blocked-1",
      createdAt: Date.now(),
      userRequestSummary: "Refactor auth",
      objective: "Refactor authentication flow",
      status: "blocked",
      steps: [
        {
          stepId: "step-1",
          order: 1,
          title: "Update auth middleware",
          objective: "Update middleware",
          type: "modify",
          dependencies: [],
          riskLevel: "normal",
          verificationRequired: true,
          status: "failed",
          failureReason: "Lint error in auth.ts"
        }
      ],
      risks: []
    });

    mockAgent.runFn = async function* () {
      yield {
        type: "plan_blocked",
        runId: "run-blocked-1",
        planId: "plan-blocked-1",
        blockedStepId: "step-1",
        reason: "Lint error in auth.ts",
        affectedSteps: ["step-1"],
        recommendedAction: "replan",
        timestamp: Date.now()
      };
    };

    const { lastFrame, stdin } = render(
      <App agent={mockAgent} cwd="/test/dir" />
    );
    await delay(50);

    await typeAndSubmit(stdin, "Run auth update");
    await delay(200);

    let frame = lastFrame();
    expect(frame).toContain("⚠ Plan execution blocked");
    expect(frame).toContain("Plan: plan-blocked-1");
    expect(frame).toContain("[c] Continue — resume incomplete steps after fresh safety checks");
    expect(frame).toContain("[r] Replan  — create a new plan from the current workspace");
    expect(frame).toContain("[x] Cancel  — stop execution");
    expect(frame).toContain("[c] Continue [r] Replan [x] Cancel");
    expect(frame).toContain("Choice [x]:");

    // Respond with 'c' to continue
    await typeAndSubmit(stdin, "c");
    await delay(150);

    frame = lastFrame();
    expect(frame).toContain("↻ Resuming plan plan-blocked-1");
  });

  it("renders plan_blocked prompt and handles user choosing replan ('r')", async () => {
    const mockAgent = new MockAgent();
    mockAgent.getTaskPlan = () => ({
      planId: "plan-blocked-replan",
      runId: "run-blocked-replan",
      createdAt: Date.now(),
      userRequestSummary: "Refactor auth",
      objective: "Refactor authentication flow",
      status: "blocked",
      steps: [],
      risks: []
    });

    mockAgent.prepareReplan = async () => ({
      eligible: true,
      reason: "step_failed",
      previousPlanId: "plan-blocked-replan",
      workspaceChanged: false,
      riskChanged: false,
      planStale: true,
      requiresUserConfirmation: true,
      replanDepth: 1,
      maxReplanDepth: 5,
      isLimitReached: false
    });

    mockAgent.runFn = async function* () {
      yield {
        type: "plan_blocked",
        runId: "run-blocked-replan",
        planId: "plan-blocked-replan",
        blockedStepId: "step-1",
        reason: "Verification failed",
        affectedSteps: ["step-1"],
        recommendedAction: "replan",
        timestamp: Date.now()
      };
    };

    const { lastFrame, stdin } = render(
      <App agent={mockAgent} cwd="/test/dir" />
    );
    await delay(50);

    await typeAndSubmit(stdin, "Run task");
    await delay(200);

    let frame = lastFrame();
    expect(frame).toContain("⚠ Plan execution blocked");

    // Respond with 'r' to replan
    await typeAndSubmit(stdin, "r");
    await delay(150);

    frame = lastFrame();
    expect(frame).toContain("→ Existing plan preserved");
    expect(frame).toContain("→ Creating replacement plan");
    expect(frame).toContain("Replanning Assessment:");
  });

  it("renders plan_blocked prompt and handles user choosing cancel by default", async () => {
    const mockAgent = new MockAgent();
    mockAgent.getTaskPlan = () => ({
      planId: "plan-blocked-2",
      runId: "run-blocked-2",
      createdAt: Date.now(),
      userRequestSummary: "Refactor database",
      objective: "Refactor database models",
      status: "blocked",
      steps: [],
      risks: []
    });

    mockAgent.runFn = async function* () {
      yield {
        type: "plan_blocked",
        runId: "run-blocked-2",
        planId: "plan-blocked-2",
        blockedStepId: "step-1",
        reason: "Workspace drifted",
        affectedSteps: ["step-1"],
        recommendedAction: "replan",
        timestamp: Date.now()
      };
    };

    const { lastFrame, stdin } = render(
      <App agent={mockAgent} cwd="/test/dir" />
    );
    await delay(50);

    await typeAndSubmit(stdin, "Run migration");
    await delay(200);

    let frame = lastFrame();
    expect(frame).toContain("⚠ Plan execution blocked");
    expect(frame).toContain("Plan: plan-blocked-2");
    expect(frame).toContain("[c] Continue — resume incomplete steps after fresh safety checks");
    expect(frame).toContain("[r] Replan  — create a new plan from the current workspace");
    expect(frame).toContain("[x] Cancel  — stop execution");

    // Respond with 'x' (or default) to cancel
    await typeAndSubmit(stdin, "x");
    await delay(150);

    frame = lastFrame();
    expect(frame).toContain("✓ Plan cancelled");
  });

  it("defaults invalid user input on blocked plan prompt to cancel", async () => {
    const mockAgent = new MockAgent();
    mockAgent.getTaskPlan = () => ({
      planId: "plan-blocked-invalid",
      runId: "run-blocked-invalid",
      createdAt: Date.now(),
      userRequestSummary: "Refactor auth",
      objective: "Refactor auth flow",
      status: "blocked",
      steps: [],
      risks: []
    });

    mockAgent.runFn = async function* () {
      yield {
        type: "plan_blocked",
        runId: "run-blocked-invalid",
        planId: "plan-blocked-invalid",
        blockedStepId: "step-1",
        reason: "Blocked step",
        affectedSteps: ["step-1"],
        recommendedAction: "cancel",
        timestamp: Date.now()
      };
    };

    const { lastFrame, stdin } = render(
      <App agent={mockAgent} cwd="/test/dir" />
    );
    await delay(50);

    await typeAndSubmit(stdin, "Do auth");
    await delay(200);

    // Provide invalid choice string "invalid_choice"
    await typeAndSubmit(stdin, "invalid_choice");
    await delay(150);

    const frame = lastFrame();
    expect(frame).toContain("✓ Plan cancelled");
  });

  it("renders final_reconciliation_failed prompt with missing and unexpected files", async () => {
    const mockAgent = new MockAgent();
    mockAgent.getTaskPlan = () => ({
      planId: "plan-recon-cli",
      runId: "run-recon-cli",
      createdAt: Date.now(),
      userRequestSummary: "Create auth files",
      objective: "Auth files",
      status: "blocked",
      steps: [],
      risks: []
    });

    mockAgent.runFn = async function* () {
      yield {
        type: "final_reconciliation_failed",
        result: {
          reconciliationId: "recon-1",
          runId: "run-recon-cli",
          planId: "plan-recon-cli",
          status: "inconsistent",
          checkedAt: Date.now(),
          expectedFiles: ["src/auth.ts"],
          modifiedFiles: [],
          unexpectedFiles: ["unexpected.log"],
          missingFiles: ["src/auth.ts"],
          changedFiles: ["unexpected.log"],
          branchChanged: false,
          workspaceChanged: true,
          verificationPassed: true,
          consistent: false,
          failureReason: "Missing expected files: src/auth.ts"
        },
        timestamp: Date.now()
      };
    };

    const { lastFrame, stdin } = render(
      <App agent={mockAgent} cwd="/test/dir" />
    );
    await delay(50);

    await typeAndSubmit(stdin, "Run auth");
    await delay(200);

    let frame = lastFrame();
    expect(frame).toContain("⚠ Final workspace reconciliation failed");
    expect(frame).toContain("Missing expected files:");
    expect(frame).toContain("• src/auth.ts");
    expect(frame).toContain("Unexpected changes:");
    expect(frame).toContain("• unexpected.log");
    expect(frame).toContain("[r] Recover");
    expect(frame).toContain("[p] Replan");
    expect(frame).toContain("[c] Re-check workspace");
    expect(frame).toContain("[x] Cancel");

    // Choose [c] to re-check
    await typeAndSubmit(stdin, "c");
    await delay(150);

    frame = lastFrame();
    expect(frame).toContain("↻ Resuming plan plan-recon-cli");
  });

  it("handles [r] Recover selection, presents assessment, and executes recovery upon approval", async () => {
    const mockAgent = new MockAgent();
    mockAgent.getTaskPlan = () => ({
      planId: "plan-recon-rec",
      runId: "run-recon-rec",
      createdAt: Date.now(),
      userRequestSummary: "Create auth files",
      objective: "Auth files",
      status: "blocked",
      steps: [],
      risks: []
    });

    (mockAgent as unknown as { assessExecutionRecovery: () => Promise<unknown> }).assessExecutionRecovery = async () => ({
      eligible: true,
      strategy: "repair",
      riskLevel: "elevated",
      riskReasons: ["File modification required"],
      workspaceDrift: false,
      affectedSteps: ["step-1"],
      affectedFiles: ["src/auth.ts"],
      requiresExplicitApproval: true,
      reason: "Missing expected file: src/auth.ts",
      recoveryDepth: 0,
      maxRecoveryDepth: 5,
      isLimitReached: false
    });

    (mockAgent as unknown as { executeExecutionRecovery: () => AsyncIterable<unknown> }).executeExecutionRecovery = async function* () {
      yield {
        type: "recovery_started",
        recoveryId: "rec-1",
        runId: "run-recon-rec",
        planId: "plan-recon-rec",
        strategy: "repair",
        timestamp: Date.now()
      };
      yield {
        type: "recovery_step_started",
        recoveryId: "rec-1",
        stepIndex: 1,
        totalSteps: 1,
        title: "Repair src/auth.ts",
        timestamp: Date.now()
      };
      yield {
        type: "recovery_step_completed",
        recoveryId: "rec-1",
        stepIndex: 1,
        totalSteps: 1,
        title: "Repair src/auth.ts",
        success: true,
        timestamp: Date.now()
      };
      yield {
        type: "recovery_reconciliation_completed",
        recoveryId: "rec-1",
        result: {
          reconciliationId: "rec-recon-1",
          runId: "run-recon-rec",
          planId: "plan-recon-rec",
          status: "consistent",
          checkedAt: Date.now(),
          expectedFiles: ["src/auth.ts"],
          modifiedFiles: ["src/auth.ts"],
          unexpectedFiles: [],
          missingFiles: [],
          changedFiles: ["src/auth.ts"],
          branchChanged: false,
          workspaceChanged: true,
          verificationPassed: true,
          consistent: true
        },
        timestamp: Date.now()
      };
      yield {
        type: "recovery_completed",
        result: {
          recoveryId: "rec-1",
          runId: "run-recon-rec",
          planId: "plan-recon-rec",
          strategy: "repair",
          status: "completed",
          startedAt: Date.now() - 100,
          completedAt: Date.now(),
          durationMs: 100,
          affectedSteps: ["step-1"],
          repairedFiles: ["src/auth.ts"],
          recoveryDepth: 0
        },
        timestamp: Date.now()
      };
    };

    mockAgent.runFn = async function* () {
      yield {
        type: "final_reconciliation_failed",
        result: {
          reconciliationId: "recon-1",
          runId: "run-recon-rec",
          planId: "plan-recon-rec",
          status: "inconsistent",
          checkedAt: Date.now(),
          expectedFiles: ["src/auth.ts"],
          modifiedFiles: [],
          unexpectedFiles: [],
          missingFiles: ["src/auth.ts"],
          changedFiles: [],
          branchChanged: false,
          workspaceChanged: false,
          verificationPassed: true,
          consistent: false,
          failureReason: "Missing expected file: src/auth.ts"
        },
        timestamp: Date.now()
      };
    };

    const { lastFrame, stdin } = render(
      <App agent={mockAgent} cwd="/test/dir" />
    );
    await delay(50);

    await typeAndSubmit(stdin, "Run auth");
    await delay(200);

    let frame = lastFrame();
    expect(frame).toContain("⚠ Final workspace reconciliation failed");
    expect(frame).toContain("[r] Recover");

    // Choose [r] to recover
    await typeAndSubmit(stdin, "r");
    await delay(150);

    frame = lastFrame();
    expect(frame).toContain("Recovery assessment");
    expect(frame).toContain("Strategy: repair");
    expect(frame).toContain("Proceed with recovery? [y/N]:");
    expect(frame).toContain("[y] Proceed [n] Cancel [Esc] Cancel");

    // Approve with "y"
    await typeAndSubmit(stdin, "y");
    await delay(150);

    frame = lastFrame();
    expect(frame).toContain("Recovery started");
    expect(frame).toContain("Repair src/auth.ts ... ✓");
    expect(frame).toContain("✓ Workspace consistent");
    expect(frame).toContain("✓ Recovery completed");
  });

  it("cancels recovery cleanly when user declines approval", async () => {
    const mockAgent = new MockAgent();
    mockAgent.getTaskPlan = () => ({
      planId: "plan-recon-rec-no",
      runId: "run-recon-rec-no",
      createdAt: Date.now(),
      userRequestSummary: "Create auth files",
      objective: "Auth files",
      status: "blocked",
      steps: [],
      risks: []
    });

    (mockAgent as unknown as { assessExecutionRecovery: () => Promise<unknown> }).assessExecutionRecovery = async () => ({
      eligible: true,
      strategy: "repair",
      riskLevel: "elevated",
      riskReasons: ["File modification required"],
      workspaceDrift: false,
      affectedSteps: ["step-1"],
      affectedFiles: ["src/auth.ts"],
      requiresExplicitApproval: true,
      reason: "Missing expected file: src/auth.ts",
      recoveryDepth: 0,
      maxRecoveryDepth: 5,
      isLimitReached: false
    });

    mockAgent.runFn = async function* () {
      yield {
        type: "final_reconciliation_failed",
        result: {
          reconciliationId: "recon-1",
          runId: "run-recon-rec-no",
          planId: "plan-recon-rec-no",
          status: "inconsistent",
          checkedAt: Date.now(),
          expectedFiles: ["src/auth.ts"],
          modifiedFiles: [],
          unexpectedFiles: [],
          missingFiles: ["src/auth.ts"],
          changedFiles: [],
          branchChanged: false,
          workspaceChanged: false,
          verificationPassed: true,
          consistent: false,
          failureReason: "Missing expected file: src/auth.ts"
        },
        timestamp: Date.now()
      };
    };

    const { lastFrame, stdin } = render(
      <App agent={mockAgent} cwd="/test/dir" />
    );
    await delay(50);

    await typeAndSubmit(stdin, "Run auth");
    await delay(200);

    // Choose [r] to recover
    await typeAndSubmit(stdin, "r");
    await delay(150);

    let frame = lastFrame();
    expect(frame).toContain("Proceed with recovery? [y/N]:");

    // Decline with "n"
    await typeAndSubmit(stdin, "n");
    await delay(150);

    frame = lastFrame();
    expect(frame).toContain("✓ Recovery cancelled");
  });

  it("handles recovery outcome determined and prompts for continuation when steps remain", async () => {
    const mockAgent = new MockAgent();
    const plan = {
      planId: "plan-5w-cli-1",
      runId: "run-5w-cli-1",
      createdAt: Date.now(),
      userRequestSummary: "Multi-step build",
      objective: "Build app",
      status: "blocked" as const,
      steps: [
        {
          stepId: "step-1",
          order: 1,
          title: "Step 1 Repair",
          objective: "Repair",
          type: "modify" as const,
          dependencies: [],
          riskLevel: "normal" as const,
          verificationRequired: false,
          status: "completed" as const,
          expectedFiles: ["src/app.ts"]
        },
        {
          stepId: "step-2",
          order: 2,
          title: "Step 2 Next",
          objective: "Next",
          type: "modify" as const,
          dependencies: ["step-1"],
          riskLevel: "low" as const,
          verificationRequired: false,
          status: "pending" as const
        }
      ],
      risks: []
    };

    mockAgent.getTaskPlan = () => plan;

    (mockAgent as unknown as { assessExecutionRecovery: () => Promise<unknown> }).assessExecutionRecovery = async () => ({
      eligible: true,
      strategy: "repair",
      riskLevel: "normal",
      riskReasons: [],
      workspaceDrift: false,
      affectedSteps: ["step-1"],
      affectedFiles: ["src/app.ts"],
      requiresExplicitApproval: true,
      reason: "Missing expected file: src/app.ts",
      recoveryDepth: 0,
      maxRecoveryDepth: 5,
      isLimitReached: false
    });

    (mockAgent as unknown as { executeExecutionRecovery: () => AsyncIterable<unknown> }).executeExecutionRecovery = async function* () {
      yield {
        type: "recovery_outcome_determined",
        recoveryId: "rec-5w-1",
        runId: "run-5w-cli-1",
        planId: "plan-5w-cli-1",
        outcome: "recovered",
        result: {
          recoveryId: "rec-5w-1",
          runId: "run-5w-cli-1",
          planId: "plan-5w-cli-1",
          strategy: "repair",
          status: "completed",
          outcome: "recovered",
          startedAt: Date.now() - 50,
          completedAt: Date.now(),
          durationMs: 50,
          affectedSteps: ["step-1"],
          repairedFiles: ["src/app.ts"],
          completedRecoveryActions: [],
          failedRecoveryActions: [],
          workspaceConsistent: true,
          finalPlanStatus: "executing",
          recoveryDepth: 0
        },
        timestamp: Date.now()
      };
    };

    (mockAgent as unknown as { prepareRecoveryContinuation: () => Promise<unknown> }).prepareRecoveryContinuation = async () => ({
      eligible: true,
      canContinue: true,
      planId: "plan-5w-cli-1",
      runId: "run-5w-cli-1",
      recoveryOutcome: "recovered",
      remainingSteps: [plan.steps[1]],
      completedSteps: [plan.steps[0]],
      skippedSteps: [],
      reconciliationConsistent: true,
      requiresExplicitApproval: true
    });

    (mockAgent as unknown as { continueRecoveredPlan: () => AsyncIterable<unknown> }).continueRecoveredPlan = async function* () {
      yield {
        type: "recovery_continuation_started",
        continuationId: "cont-1",
        runId: "run-5w-cli-1",
        planId: "plan-5w-cli-1",
        resumedStepIds: ["step-2"],
        timestamp: Date.now()
      };
      yield {
        type: "plan_step_started",
        planId: "plan-5w-cli-1",
        stepId: "step-2",
        stepIndex: 1,
        title: "Step 2 Next",
        timestamp: Date.now()
      };
      yield {
        type: "plan_step_completed",
        planId: "plan-5w-cli-1",
        stepId: "step-2",
        stepIndex: 1,
        durationMs: 20,
        timestamp: Date.now()
      };
      yield {
        type: "recovery_continuation_completed",
        continuationId: "cont-1",
        runId: "run-5w-cli-1",
        planId: "plan-5w-cli-1",
        result: {
          continuationId: "cont-1",
          runId: "run-5w-cli-1",
          planId: "plan-5w-cli-1",
          recoveryOutcome: "recovered",
          decision: "continue",
          status: "completed",
          startingPlanStatus: "blocked",
          finalPlanStatus: "completed",
          resumedStepIds: ["step-2"],
          completedStepIds: ["step-1", "step-2"],
          skippedStepIds: [],
          startedAt: Date.now() - 50,
          completedAt: Date.now(),
          durationMs: 50
        },
        timestamp: Date.now()
      };
    };

    mockAgent.runFn = async function* () {
      yield {
        type: "final_reconciliation_failed",
        result: {
          reconciliationId: "recon-5w-cli",
          runId: "run-5w-cli-1",
          planId: "plan-5w-cli-1",
          status: "inconsistent",
          checkedAt: Date.now(),
          expectedFiles: ["src/app.ts"],
          modifiedFiles: [],
          unexpectedFiles: [],
          missingFiles: ["src/app.ts"],
          changedFiles: [],
          branchChanged: false,
          workspaceChanged: false,
          verificationPassed: true,
          consistent: false,
          failureReason: "Missing expected file: src/app.ts"
        },
        timestamp: Date.now()
      };
    };

    const { lastFrame, stdin } = render(
      <App agent={mockAgent} cwd="/test/dir" />
    );
    await delay(50);

    await typeAndSubmit(stdin, "Build app");
    await delay(200);

    // Choose [r] to recover
    await typeAndSubmit(stdin, "r");
    await delay(150);

    // Confirm recovery with "y"
    await typeAndSubmit(stdin, "y");
    await delay(150);

    let frame = lastFrame();
    expect(frame).toContain("Recovery outcome: RECOVERED");
    expect(frame).toContain("Continue remaining plan steps? [y/N]:");
    expect(frame).toContain("[y] Continue [n] Cancel [Esc] Cancel");

    // Approve continuation with "c" (Continue)
    await typeAndSubmit(stdin, "c");
    await delay(150);

    frame = lastFrame();
    expect(frame).toContain("Starting continuation...");
    expect(frame).toContain("[2/2] Step 2 Next ...");
    expect(frame).toContain("✓ COMPLETED");
    expect(frame).toContain("✓ Plan completed");
  });

  it("handles recovery outcome 'still_blocked' and presents decision choices", async () => {
    const mockAgent = new MockAgent();
    const plan = {
      planId: "plan-5w-cli-2",
      runId: "run-5w-cli-2",
      createdAt: Date.now(),
      userRequestSummary: "Broken app",
      objective: "Fix app",
      status: "blocked" as const,
      steps: [],
      risks: []
    };

    mockAgent.getTaskPlan = () => plan;

    (mockAgent as unknown as { assessExecutionRecovery: () => Promise<unknown> }).assessExecutionRecovery = async () => ({
      eligible: true,
      strategy: "repair",
      riskLevel: "normal",
      riskReasons: [],
      workspaceDrift: false,
      affectedSteps: [],
      affectedFiles: ["src/broken.ts"],
      requiresExplicitApproval: true,
      reason: "Missing src/broken.ts",
      recoveryDepth: 0,
      maxRecoveryDepth: 5,
      isLimitReached: false
    });

    (mockAgent as unknown as { executeExecutionRecovery: () => AsyncIterable<unknown> }).executeExecutionRecovery = async function* () {
      yield {
        type: "recovery_outcome_determined",
        recoveryId: "rec-5w-2",
        runId: "run-5w-cli-2",
        planId: "plan-5w-cli-2",
        outcome: "still_blocked",
        result: {
          recoveryId: "rec-5w-2",
          runId: "run-5w-cli-2",
          planId: "plan-5w-cli-2",
          strategy: "repair",
          status: "blocked",
          outcome: "still_blocked",
          startedAt: Date.now() - 50,
          completedAt: Date.now(),
          durationMs: 50,
          affectedSteps: [],
          repairedFiles: [],
          completedRecoveryActions: [],
          failedRecoveryActions: [],
          blockingReasons: ["Type check failed: 2 errors"],
          workspaceConsistent: false,
          finalPlanStatus: "blocked",
          recoveryDepth: 0
        },
        timestamp: Date.now()
      };
    };

    mockAgent.runFn = async function* () {
      yield {
        type: "final_reconciliation_failed",
        result: {
          reconciliationId: "recon-5w-cli-2",
          runId: "run-5w-cli-2",
          planId: "plan-5w-cli-2",
          status: "inconsistent",
          checkedAt: Date.now(),
          expectedFiles: ["src/broken.ts"],
          modifiedFiles: [],
          unexpectedFiles: [],
          missingFiles: ["src/broken.ts"],
          changedFiles: [],
          branchChanged: false,
          workspaceChanged: false,
          verificationPassed: false,
          consistent: false,
          failureReason: "Missing expected file: src/broken.ts"
        },
        timestamp: Date.now()
      };
    };

    const { lastFrame, stdin } = render(
      <App agent={mockAgent} cwd="/test/dir" />
    );
    await delay(50);

    await typeAndSubmit(stdin, "Fix app");
    await delay(200);

    // Choose [r] to recover
    await typeAndSubmit(stdin, "r");
    await delay(150);

    // Confirm recovery with "y"
    await typeAndSubmit(stdin, "y");
    await delay(150);

    const frame = lastFrame();
    expect(frame).toContain("Recovery outcome: STILL BLOCKED");
    expect(frame).toContain("Type check failed: 2 errors");
    expect(frame).toContain("[r] Replan");
    expect(frame).toContain("[c] Re-check");
    expect(frame).toContain("[x] Cancel");
  });

  it("Phase 5AC: derives UI state cleanly from runtime events during interactive CLI turns", async () => {
    const { createInitialUIState, reduceUIState, selectApplicationShellProps } = await import("@fecode/agent");

    let uiState = createInitialUIState({
      cwd: "/test/prod-cli",
      sessionId: "session-prod-cli"
    });

    expect(uiState.status).toBe("idle");
    let shellProps = selectApplicationShellProps(uiState);
    expect(shellProps.status).toBe("idle");
    expect(shellProps.cwd).toBe("/test/prod-cli");

    // Reduce run_started
    uiState = reduceUIState(uiState, {
      type: "run_started",
      runId: "run-prod-cli-1"
    });

    expect(uiState.status).toBe("executing");
    shellProps = selectApplicationShellProps(uiState);
    expect(shellProps.status).toBe("executing");
    expect(shellProps.runId).toBe("run-prod-cli-1");

    // Reduce plan_step_waiting_approval
    uiState = reduceUIState(uiState, {
      type: "plan_step_waiting_approval",
      runId: "run-prod-cli-1",
      planId: "plan-1",
      stepId: "step-1",
      request: {
        id: "req-1",
        toolName: "edit_file",
        category: "write",
        arguments: { path: "src/app.ts" },
        reason: "Write permission needed"
      },
      timestamp: Date.now()
    });

    expect(uiState.status).toBe("awaiting_step_approval");
    shellProps = selectApplicationShellProps(uiState);
    expect(shellProps.hasPendingApproval).toBe(true);

    // Reduce approval granted
    uiState = reduceUIState(uiState, {
      type: "execution_handoff_approved",
      runId: "run-prod-cli-1",
      planId: "plan-1",
      stepId: "step-1",
      checkpointId: "cp-1",
      approvedBy: "user",
      timestamp: Date.now()
    });

    expect(uiState.status).toBe("executing");
    shellProps = selectApplicationShellProps(uiState);
    expect(shellProps.hasPendingApproval).toBe(false);

    // Reduce plan completion
    uiState = reduceUIState(uiState, {
      type: "plan_execution_completed",
      runId: "run-prod-cli-1",
      planId: "plan-1",
      completedSteps: 1,
      totalSteps: 1,
      durationMs: 250,
      timestamp: Date.now()
    });

    expect(uiState.status).toBe("completed");
    shellProps = selectApplicationShellProps(uiState);
    expect(shellProps.status).toBe("completed");
  });

  describe("CLI UX Improvements: Feedback & Prompt Queuing", () => {
    it("shows ThinkingIndicator when agent is generating", async () => {
      let resolveRun: (() => void) | undefined;
      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* () {
        yield { type: "text", content: "Working on task..." };
        await new Promise<void>((resolve) => {
          resolveRun = resolve;
        });
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      await typeAndSubmit(stdin, "Long task");
      await delay(100);

      const frame = lastFrame() ?? "";
      expect(frame).toContain("Agent is working...");
      expect(frame).toContain("Type next task (will be queued)...");

      if (resolveRun) resolveRun();
      await delay(100);
    });

    it("transitions live ThinkingIndicator through Thinking, Searching, and Writing phases", async () => {
      let stepGate: (() => void) | undefined;
      const waitGate = () =>
        new Promise<void>((resolve) => {
          stepGate = resolve;
        });

      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* () {
        await waitGate();
        yield {
          type: "tool_call",
          call: { id: "c1", name: "read_file", arguments: { path: "src/app.ts" } }
        };
        await waitGate();
        yield { type: "tool_result", callId: "c1", result: { success: true } };
        yield {
          type: "tool_call",
          call: { id: "c2", name: "edit_file", arguments: { path: "src/app.ts" } }
        };
        await waitGate();
        yield { type: "tool_result", callId: "c2", result: { success: true } };
        yield { type: "text", content: "Done editing." };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      await typeAndSubmit(stdin, "Update app.ts");
      await delay(60);
      expect(lastFrame() ?? "").toContain("Thinking…");

      stepGate?.();
      await delay(60);
      expect(lastFrame() ?? "").toContain("Searching…");

      stepGate?.();
      await delay(60);
      expect(lastFrame() ?? "").toContain("Writing…");

      stepGate?.();
      await delay(80);
      expect(lastFrame() ?? "").toContain("Done editing.");
    });

    it("queues second prompt while generating, displays queue banner, and auto-submits on completion", async () => {
      let finishFirstTask: (() => void) | undefined;
      const executedTasks: string[] = [];

      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* (input: AgentInput) {
        executedTasks.push(input.message);
        if (input.message === "task one") {
          yield { type: "text", content: "Result 1" };
          await new Promise<void>((resolve) => {
            finishFirstTask = resolve;
          });
          yield { type: "done" };
        } else {
          yield { type: "text", content: "Result 2" };
          yield { type: "done" };
        }
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      // Start task one
      await typeAndSubmit(stdin, "task one");
      await delay(100);

      expect(executedTasks).toEqual(["task one"]);

      // Enter task two while task one is still running
      await typeAndSubmit(stdin, "task two");
      await delay(100);

      // Verify task two is queued in UI and not yet executed
      const queueFrame = lastFrame() ?? "";
      expect(queueFrame).toContain("Waiting for current task to complete...");
      expect(queueFrame).toContain("Queued: task two");
      expect(queueFrame).toContain("Ctrl+C to cancel");
      expect(executedTasks).toEqual(["task one"]);

      // Complete task one
      if (finishFirstTask) finishFirstTask();
      await delay(200);

      // Task two should now auto-submit and execute!
      expect(executedTasks).toEqual(["task one", "task two"]);
      const finalFrame = lastFrame() ?? "";
      expect(finalFrame).toContain("Result 2");
    });

    it("cancels queued prompt when Ctrl+C is pressed", async () => {
      let finishFirstTask: (() => void) | undefined;
      const executedTasks: string[] = [];

      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* (input: AgentInput) {
        executedTasks.push(input.message);
        yield { type: "text", content: "Working..." };
        await new Promise<void>((resolve) => {
          finishFirstTask = resolve;
        });
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      await typeAndSubmit(stdin, "initial task");
      await delay(100);

      await typeAndSubmit(stdin, "mistyped task");
      await delay(100);

      expect(lastFrame() ?? "").toContain("Queued: mistyped task");

      // Press Ctrl+C to cancel queued prompt
      stdin.write("\x03"); // Ctrl+C
      await delay(100);

      // Queued prompt should be removed from UI
      expect(lastFrame() ?? "").not.toContain("Queued: mistyped task");

      // Finish first task
      if (finishFirstTask) finishFirstTask();
      await delay(200);

      // Only initial task was executed
      expect(executedTasks).toEqual(["initial task"]);
    });

    it("properly captures <think> tags into thinking block and does not leak </think> into response", async () => {
      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* () {
        yield {
          type: "text",
          content: "<think>\nAnalyzing the project structure...\nAll good.\n</think>\nHere is the architecture overview."
        };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      await typeAndSubmit(stdin, "Explain architecture");
      await delay(200);

      const frame = lastFrame() ?? "";
      expect(frame).toContain("Here is the architecture overview.");
      expect(frame).not.toContain("</think>");
      expect(frame).not.toContain("<think>");
    });

    it("stabilizes reasoning tokens during in-progress thinking without leaking or flashing raw tags", async () => {
      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* () {
        yield { type: "text", content: "<think>\nInvestigating database" };
        await delay(50);
        yield { type: "text", content: " schema and relations...\n" };
        await delay(50);
        yield { type: "text", content: "</think>\nDatabase schema verified." };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      await typeAndSubmit(stdin, "Check schema");
      await delay(250);

      const frame = lastFrame() ?? "";
      expect(frame).toContain("Database schema verified.");
      expect(frame).toContain("Thought for");
      expect(frame).toContain("Investigating database schema");
      expect(frame).not.toContain("<think>");
      expect(frame).not.toContain("</think>");
    });

    it("supports keyboard scrolling through previous turns using PageUp and PageDown/End without getting locked to bottom", async () => {
      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* (input: AgentInput) {
        yield { type: "text", content: `Response for: ${input.message}` };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      // Submit first turn
      await typeAndSubmit(stdin, "First question");
      await delay(200);

      // Submit second turn
      await typeAndSubmit(stdin, "Second question");
      await delay(200);

      let frame = lastFrame() ?? "";
      expect(frame).toContain("Response for: Second question");

      // Press PageUp to scroll up to previous turn
      stdin.write("\u001B[5~");
      await delay(50);

      frame = lastFrame() ?? "";
      expect(frame).toContain("Scrolled");
      expect(frame).toContain("First question");

      // Press PageDown to return to bottom
      stdin.write("\u001B[6~");
      await delay(50);

      frame = lastFrame() ?? "";
      expect(frame).toContain("Second question");
      expect(frame).not.toContain("Scrolled to turn");

      // Press PageUp again, then press Escape to return to bottom
      stdin.write("\u001B[5~");
      await delay(50);
      frame = lastFrame() ?? "";
      expect(frame).toContain("Scrolled to turn");

      stdin.write("\u001B");
      await delay(50);
      frame = lastFrame() ?? "";
      expect(frame).toContain("Second question");
      expect(frame).not.toContain("Scrolled to turn");
    });

    it("supports mouse wheel scrolling through turns and allows scrolling while an approval prompt is active", async () => {
      const mockAgent = new MockAgent();
      const resolver = new InteractiveApprovalResolver();

      mockAgent.runFn = async function* (input: AgentInput) {
        if (input.message === "Turn 1") {
          yield { type: "text", content: "Result of turn 1" };
          yield { type: "done" };
          return;
        }

        yield {
          type: "approval_required",
          request: {
            id: "req-scroll-1",
            toolName: "edit_file",
            category: "write",
            arguments: { path: "src/main.ts" },
            reason: "Modify main.ts"
          }
        };

        const decision = await resolver.resolve({
          id: "req-scroll-1",
          toolName: "edit_file",
          category: "write",
          arguments: { path: "src/main.ts" }
        });

        if (decision.approved) {
          yield { type: "text", content: "Edit approved and applied" };
        } else {
          yield { type: "text", content: "Edit denied" };
        }
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(
        <App agent={mockAgent} cwd="/test" approvalResolver={resolver} />
      );
      await delay(50);

      // Submit turn 1
      await typeAndSubmit(stdin, "Turn 1");
      await delay(200);

      // Submit turn 2 (triggers approval prompt)
      await typeAndSubmit(stdin, "Turn 2 edit");
      await delay(200);

      let frame = lastFrame() ?? "";
      expect(frame).toContain("Modify main.ts");

      // While approval prompt is open, user scrolls up using mouse wheel (\u001B[<64;20;10M)
      stdin.write("\u001B[<64;20;10M");
      await delay(50);

      frame = lastFrame() ?? "";
      expect(frame).toContain("Scrolled");
      expect(frame).toContain("Turn 1");

      // Scroll back down using mouse wheel (\u001B[<65;20;10M)
      stdin.write("\u001B[<65;20;10M");
      await delay(50);

      frame = lastFrame() ?? "";
      expect(frame).toContain("Modify main.ts");
      expect(frame).not.toContain("Scrolled to turn");

      // Scroll up again with PageUp, then return with Escape
      stdin.write("\u001B[5~");
      await delay(50);
      frame = lastFrame() ?? "";
      expect(frame).toContain("Scrolled");

      stdin.write("\u001B");
      await delay(50);
      frame = lastFrame() ?? "";
      expect(frame).toContain("Modify main.ts");

      // Approve prompt with 'y'
      stdin.write("y");
      await delay(200);

      frame = lastFrame() ?? "";
      expect(frame).toContain("Edit approved and applied");
    });

    it("supports scrolling through past turns using Up and Down arrow keys while idle and during generation", async () => {
      let sendNextChunk: ((chunk: string) => void) | undefined;
      let finishTask: (() => void) | undefined;

      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* (input: AgentInput) {
        if (input.message === "Question 1") {
          yield { type: "text", content: "Answer to question 1" };
          yield { type: "done" };
          return;
        }

        yield { type: "text", content: "Starting generation 2..." };
        const chunkQueue: string[] = [];
        await new Promise<void>((resolve) => {
          sendNextChunk = (c) => chunkQueue.push(c);
          finishTask = resolve;
        });
        for (const c of chunkQueue) {
          yield { type: "text", content: c };
        }
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      // Submit turn 1
      await typeAndSubmit(stdin, "Question 1");
      await delay(200);

      let frame = lastFrame() ?? "";
      expect(frame).toContain("Answer to question 1");

      // Now start turn 2
      await typeAndSubmit(stdin, "Question 2");
      await delay(100);

      frame = lastFrame() ?? "";
      expect(frame).toContain("Agent is working...");

      // Press Up Arrow (\u001B[A) to scroll up while agent is working
      stdin.write("\u001B[A");
      await delay(50);

      frame = lastFrame() ?? "";
      expect(frame).toContain("Scrolled to turn 1 of 2");
      expect(frame).toContain("Question 1");
      expect(frame).toContain("Answer to question 1");

      // While user is scrolled up, agent streams new tokens in background
      if (sendNextChunk) {
        sendNextChunk(" Streaming more lines in background...");
      }
      await delay(100);

      // User's view must REMAIN stable on Turn 1 and NOT snap down
      frame = lastFrame() ?? "";
      expect(frame).toContain("Scrolled to turn 1 of 2");
      expect(frame).toContain("Answer to question 1");

      // Press Down Arrow (\u001B[B) to return towards bottom
      stdin.write("\u001B[B");
      await delay(50);

      frame = lastFrame() ?? "";
      expect(frame).not.toContain("Scrolled to turn");
      expect(frame).toContain("Agent is working...");

      // Complete task
      if (finishTask) finishTask();
      await delay(200);
    });

    it("resets scrollOffset when user types into the task input while scrolled up", async () => {
      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* (input: AgentInput) {
        yield { type: "text", content: `Echo: ${input.message}` };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      await typeAndSubmit(stdin, "History turn 1");
      await delay(200);

      await typeAndSubmit(stdin, "History turn 2");
      await delay(200);

      // Scroll up using Up Arrow
      stdin.write("\u001B[A");
      await delay(50);

      let frame = lastFrame() ?? "";
      expect(frame).toContain("Scrolled to turn 1 of 2");
      expect(frame).toContain("History turn 1");

      // Typing a letter into input resets scroll offset immediately
      stdin.write("h");
      await delay(50);

      frame = lastFrame() ?? "";
      expect(frame).not.toContain("Scrolled to turn");
      expect(frame).toContain("History turn 2");
    });

    it("renders long multi-line responses in full without omitting lines", async () => {
      const mockAgent = new MockAgent();
      const longResponse = Array.from({ length: 40 }, (_, i) => `Line ${i + 1}: detailed output`).join("\n");
      mockAgent.runFn = async function* () {
        yield { type: "text", content: longResponse };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(
        <App agent={mockAgent} cwd="/test" clampResponses={true} />
      );
      await delay(50);

      await typeAndSubmit(stdin, "Generate long report");
      await delay(200);

      const frame = lastFrame() ?? "";
      expect(frame).toContain("Line 1: detailed output");
      expect(frame).toContain("Line 40: detailed output");
      expect(frame).not.toContain("line(s) omitted; use ↓ / PageDown to scroll");
    });

    it("navigates previously submitted prompts using Ctrl+P and Ctrl+N", async () => {
      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* (input: AgentInput) {
        yield { type: "text", content: `Done: ${input.message}` };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      // Submit prompt 1
      await typeAndSubmit(stdin, "first command");
      await delay(200);

      // Submit prompt 2
      await typeAndSubmit(stdin, "second command");
      await delay(200);

      // Press Ctrl+P (\x10) to recall latest prompt
      stdin.write("\x10");
      await delay(50);

      let frame = lastFrame() ?? "";
      expect(frame).toContain("second command");

      // Press Ctrl+P again to recall earlier prompt
      stdin.write("\x10");
      await delay(50);

      frame = lastFrame() ?? "";
      expect(frame).toContain("first command");

      // Press Ctrl+N (\x0E) to navigate forward to second prompt
      stdin.write("\x0E");
      await delay(50);

      frame = lastFrame() ?? "";
      expect(frame).toContain("second command");
    });

    it("collapses multi-line bracketed paste without premature line submission and preserves newlines on submit", async () => {
      const mockAgent = new MockAgent();
      const submitted: string[] = [];
      mockAgent.runFn = async function* (input: AgentInput) {
        submitted.push(input.message);
        yield { type: "text", content: "Result" };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      // Paste text wrapped in bracketed paste markers with internal newlines
      stdin.write("\x1B[200~line1\nline2\x1B[201~");
      await delay(50);

      // Verify that query contains the collapsed paste token without premature submission
      const frame = lastFrame() ?? "";
      expect(frame).toContain("[Pasted text #1 +1 line]");

      // Press Enter to submit the combined paste
      stdin.write("\r");
      await delay(200);

      expect(submitted).toEqual(["line1\nline2"]);
    });

    it("dismisses pendingPlanBlocked modal on Ctrl+C without exiting", async () => {
      let exited = false;
      const mockAgent = new MockAgent();
      mockAgent.getTaskPlan = () => ({
        planId: "plan-blocked-ctrl-c",
        runId: "run-blocked-ctrl-c",
        createdAt: Date.now(),
        userRequestSummary: "Refactor database",
        objective: "Refactor database models",
        status: "blocked",
        steps: [],
        risks: []
      });

      mockAgent.runFn = async function* () {
        yield {
          type: "plan_blocked",
          runId: "run-blocked-ctrl-c",
          planId: "plan-blocked-ctrl-c",
          blockedStepId: "step-1",
          reason: "Workspace drifted",
          affectedSteps: ["step-1"],
          recommendedAction: "replan",
          timestamp: Date.now()
        };
      };

      const { lastFrame, stdin } = render(
        <App agent={mockAgent} cwd="/test/dir" onExit={() => (exited = true)} />
      );
      await delay(50);

      await typeAndSubmit(stdin, "Run migration");
      await delay(200);

      let frame = lastFrame() ?? "";
      expect(frame).toContain("⚠ Plan execution blocked");
      expect(frame).toContain("What action would you like to take?");

      // Press Ctrl+C while blocked modal is active
      stdin.write("\x03");
      await delay(200);

      frame = lastFrame() ?? "";
      expect(frame).not.toContain("What action would you like to take?");
      expect(frame).toContain("✓ Plan cancelled");
      expect(exited).toBe(false);
    });

    it("dismisses pendingResume modal on Ctrl+C without exiting", async () => {
      let exited = false;
      const mockAgent = new MockAgent();
      mockAgent.prepareResume = async (id: string) => ({
        canResume: true,
        originalRun: {
          schemaVersion: 1,
          runId: id,
          projectId: "proj-test",
          cwd: "/test",
          userRequestSummary: "Test resume Ctrl+C",
          startedAt: Date.now() - 10000,
          finalStatus: "failed",
          executionState: "failed",
          activeSkills: [],
          initialRiskLevel: "normal",
          riskReasons: [],
          requiresCheckpoint: false,
          requiresExplicitApproval: false,
          verificationAttempts: 1,
          maxVerificationAttempts: 3,
          recoveryAttempts: 0,
          maxRecoveryAttempts: 1,
          tools: [],
          commands: [],
          files: { modified: [], created: [], deleted: [] },
          lifecycleTransitions: []
        },
        suggestedParentRunId: id,
        newRunId: "run-resume-ctrl-c-123",
        resumeDepth: 1,
        workspaceChanged: false,
        workspaceDiffReasons: [],
        reassessedRisk: {
          level: "normal",
          reasons: [],
          affectedFiles: 0,
          requiresCheckpoint: false,
          requiresExplicitApproval: false
        },
        reassessedSkills: [],
        requiresUserConfirmation: false,
        explanation: `Resuming task from run ${id}`
      });

      const { lastFrame, stdin } = render(
        <App agent={mockAgent} cwd="/test" onExit={() => (exited = true)} />
      );
      await delay(50);

      await typeAndSubmit(stdin, "/resume run-to-cancel");
      await delay(100);
      expect(lastFrame() ?? "").toContain("Resume this task as a new run? [y/N]");

      // Press Ctrl+C while resume modal is active
      stdin.write("\x03");
      await delay(200);

      const frame = lastFrame() ?? "";
      expect(frame).not.toContain("Resume this task as a new run? [y/N]");
      expect(frame).toContain("✗ Resume cancelled by user.");
      expect(exited).toBe(false);
    });

    it("dismisses pendingRecovery modal on Ctrl+C without exiting", async () => {
      let exited = false;
      const mockAgent = new MockAgent();
      mockAgent.getTaskPlan = () => ({
        planId: "plan-recon-rec-ctrl-c",
        runId: "run-recon-rec-ctrl-c",
        createdAt: Date.now(),
        userRequestSummary: "Create auth files",
        objective: "Auth files",
        status: "blocked",
        steps: [],
        risks: []
      });

      (mockAgent as unknown as { assessExecutionRecovery: () => Promise<unknown> }).assessExecutionRecovery = async () => ({
        eligible: true,
        strategy: "repair",
        riskLevel: "elevated",
        riskReasons: ["File modification required"],
        workspaceDrift: false,
        affectedSteps: ["step-1"],
        affectedFiles: ["src/auth.ts"],
        requiresExplicitApproval: true,
        reason: "Missing expected file: src/auth.ts",
        recoveryDepth: 0,
        maxRecoveryDepth: 5,
        isLimitReached: false
      });

      mockAgent.runFn = async function* () {
        yield {
          type: "final_reconciliation_failed",
          result: {
            reconciliationId: "recon-1",
            runId: "run-recon-rec-ctrl-c",
            planId: "plan-recon-rec-ctrl-c",
            status: "inconsistent",
            checkedAt: Date.now(),
            expectedFiles: ["src/auth.ts"],
            modifiedFiles: [],
            unexpectedFiles: [],
            missingFiles: ["src/auth.ts"],
            changedFiles: [],
            branchChanged: false,
            workspaceChanged: false,
            verificationPassed: true,
            consistent: false,
            failureReason: "Missing expected file: src/auth.ts"
          },
          timestamp: Date.now()
        };
      };

      const { lastFrame, stdin } = render(
        <App agent={mockAgent} cwd="/test/dir" onExit={() => (exited = true)} />
      );
      await delay(50);

      await typeAndSubmit(stdin, "Run auth");
      await delay(200);

      // Choose [r] to recover
      await typeAndSubmit(stdin, "r");
      await delay(200);

      let frame = lastFrame() ?? "";
      expect(frame).toContain("Proceed with recovery? [y/N]:");

      // Press Ctrl+C while recovery modal is active
      stdin.write("\x03");
      await delay(200);

      frame = lastFrame() ?? "";
      expect(frame).not.toContain("Recovery (repair)");
      expect(frame).toContain("✓ Recovery cancelled");
      expect(exited).toBe(false);
    });

    it("prompts on first Ctrl+C while idle and exits on second Ctrl+C within 2 seconds", async () => {
      let exited = false;
      const mockAgent = new MockAgent();
      const { lastFrame, stdin } = render(
        <App agent={mockAgent} cwd="/test" onExit={() => (exited = true)} />
      );
      await delay(50);

      stdin.write("\x03");
      await delay(100);

      expect(exited).toBe(false);
      const frame = lastFrame() ?? "";
      expect(frame).toContain("Press Ctrl+C again to exit");

      // Second Ctrl+C within 2000ms: should trigger onExit
      stdin.write("\x03");
      await delay(100);

      expect(exited).toBe(true);
    });

    it("clears typed query and arms exitPending on first Ctrl+C", async () => {
      let exited = false;
      const mockAgent = new MockAgent();
      const { lastFrame, stdin } = render(
        <App agent={mockAgent} cwd="/test" onExit={() => (exited = true)} />
      );
      await delay(50);

      // Type some characters into the query
      stdin.write("some draft query");
      await delay(50);
      let frame = lastFrame() ?? "";
      expect(frame).toContain("some draft query");

      // Press Ctrl+C
      stdin.write("\x03");
      await delay(100);

      expect(exited).toBe(false);
      frame = lastFrame() ?? "";
      expect(frame).not.toContain("some draft query");
      expect(frame).toContain("Press Ctrl+C again to exit");
      expect(frame).toContain("⚠ Exit requested");
    });

    it("disarms exitPending when any other key is typed after first Ctrl+C", async () => {
      let exited = false;
      const mockAgent = new MockAgent();
      const { lastFrame, stdin } = render(
        <App agent={mockAgent} cwd="/test" onExit={() => (exited = true)} />
      );
      await delay(50);

      // First Ctrl+C arms the trap
      stdin.write("\x03");
      await delay(100);
      let frame = lastFrame() ?? "";
      expect(frame).toContain("Press Ctrl+C again to exit");

      // Press another key (e.g. 'a')
      stdin.write("a");
      await delay(100);

      frame = lastFrame() ?? "";
      expect(frame).not.toContain("Press Ctrl+C again to exit");
      expect(frame).not.toContain("⚠ Exit requested");
      expect(exited).toBe(false);
    });

    it("renders context compaction notice when context_compacted event is emitted", async () => {
      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* () {
        yield { type: "context_compacted", droppedTurnsCount: 3, savedTokens: 12400 };
        yield { type: "text", content: "Response after compaction" };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);
      await typeAndSubmit(stdin, "summarize recent tasks");
      await delay(200);

      const frame = lastFrame() ?? "";
      expect(frame).toContain("Context optimized: 3 earlier turns summarized");
      expect(frame).toContain("saved ~12,400 tokens");
    });

    it("dismisses active modal on Escape key without exiting", async () => {
      let exited = false;
      const mockAgent = new MockAgent();
      mockAgent.prepareResume = async (id: string) => ({
        canResume: true,
        originalRun: {
          schemaVersion: 1,
          runId: id,
          projectId: "proj-test",
          cwd: "/test",
          userRequestSummary: "Test resume Escape",
          startedAt: Date.now() - 10000,
          finalStatus: "failed",
          executionState: "failed",
          activeSkills: [],
          initialRiskLevel: "normal",
          riskReasons: [],
          requiresCheckpoint: false,
          requiresExplicitApproval: false,
          verificationAttempts: 1,
          maxVerificationAttempts: 3,
          recoveryAttempts: 0,
          maxRecoveryAttempts: 1,
          tools: [],
          commands: [],
          files: { modified: [], created: [], deleted: [] },
          lifecycleTransitions: []
        },
        suggestedParentRunId: id,
        newRunId: "run-resume-escape-123",
        resumeDepth: 1,
        workspaceChanged: false,
        workspaceDiffReasons: [],
        reassessedRisk: {
          level: "normal",
          reasons: [],
          affectedFiles: 0,
          requiresCheckpoint: false,
          requiresExplicitApproval: false
        },
        reassessedSkills: [],
        requiresUserConfirmation: false,
        explanation: `Resuming task from run ${id}`
      });

      const { lastFrame, stdin } = render(
        <App agent={mockAgent} cwd="/test" onExit={() => (exited = true)} />
      );
      await delay(50);

      await typeAndSubmit(stdin, "/resume run-to-cancel");
      await delay(100);
      expect(lastFrame() ?? "").toContain("Resume this task as a new run? [y/N]");

      // Press Escape while resume modal is active
      stdin.write("\u001B");
      await delay(200);

      const frame = lastFrame() ?? "";
      expect(frame).not.toContain("Resume this task as a new run? [y/N]");
      expect(frame).toContain("✗ Resume cancelled by user.");
      expect(exited).toBe(false);
    });

    it("toggles help view on '?' when query is empty and navigates between views using hotkeys", async () => {
      const mockAgent = new MockAgent();
      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      // Press '?' on empty prompt
      stdin.write("?");
      await delay(100);

      let frame = lastFrame() ?? "";
      expect(frame).toContain("Available Commands:"); // HelpView is active

      // Press 'r' while in HelpView to switch to Runs view
      stdin.write("r");
      await delay(100);

      frame = lastFrame() ?? "";
      expect(frame).toContain("Recent Runs"); // RunHistoryView is active

      // Press 'd' while in RunHistoryView to switch to Diagnostics view
      stdin.write("d");
      await delay(100);

      frame = lastFrame() ?? "";
      expect(frame).toContain("No diagnostic information available"); // DiagnosticsView is active

      // Press 'Esc' to return to Main view
      stdin.write("\u001B");
      await delay(100);

      frame = lastFrame() ?? "";
      expect(frame).not.toContain("No diagnostic information available");
      expect(frame).toContain("Describe task or type /help...");
    });

    it("allows typing normal prompts starting with 'p', 'r', or 'd' without triggering hotkey navigation", async () => {
      const mockAgent = new MockAgent();
      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      // Type "please check"
      await typeAndSubmit(stdin, "please check");
      await delay(200);

      const frame = lastFrame() ?? "";
      expect(frame).toContain("please check");
      expect(frame).not.toContain("Available Commands:");
    });
  });

  describe("Isolated Secondary Views and Durable Runs History", () => {
    it("does not render conversation turns underneath when in secondary views", async () => {
      const mockAgent = new MockAgent();
      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      // Submit initial task prompt
      await typeAndSubmit(stdin, "inspect project code");
      await delay(100);

      let frame = lastFrame() ?? "";
      expect(frame).toContain("inspect project code");

      // Switch to /help view
      await typeAndSubmit(stdin, "/help");
      await delay(100);

      frame = lastFrame() ?? "";
      expect(frame).toContain("Available Commands:");
      // Conversational turns must NOT be rendered underneath HelpView
      expect(frame).not.toContain("inspect project code");

      // Press Escape to return to main view
      stdin.write("\u001B");
      await delay(100);

      frame = lastFrame() ?? "";
      expect(frame).not.toContain("Available Commands:");
      // Conversational turns are restored in main view
      expect(frame).toContain("inspect project code");
    });

    it("populates RunHistoryView with full list of durable historical runs without duplicate turns", async () => {
      const mockAgent = new MockAgent();
      const sampleRuns: import("@fecode/agent").DurableRunRecord[] = [
        {
          schemaVersion: 1,
          runId: "run-alpha-101",
          projectId: "proj-test",
          cwd: "/test",
          userRequestSummary: "First historical task",
          startedAt: Date.now() - 15000,
          completedAt: Date.now() - 10000,
          durationMs: 5000,
          finalStatus: "completed",
          executionState: "completed",
          activeSkills: [],
          initialRiskLevel: "normal",
          riskReasons: [],
          requiresCheckpoint: false,
          requiresExplicitApproval: false,
          verificationAttempts: 0,
          maxVerificationAttempts: 3,
          recoveryAttempts: 0,
          maxRecoveryAttempts: 1,
          tools: [],
          commands: [],
          files: { modified: [], created: [], deleted: [] },
          lifecycleTransitions: []
        },
        {
          schemaVersion: 1,
          runId: "run-beta-202",
          projectId: "proj-test",
          cwd: "/test",
          userRequestSummary: "Second historical task",
          startedAt: Date.now() - 8000,
          completedAt: Date.now() - 2000,
          durationMs: 6000,
          finalStatus: "failed",
          executionState: "failed",
          activeSkills: [],
          initialRiskLevel: "elevated",
          riskReasons: [],
          requiresCheckpoint: true,
          requiresExplicitApproval: false,
          verificationAttempts: 1,
          maxVerificationAttempts: 3,
          recoveryAttempts: 0,
          maxRecoveryAttempts: 1,
          tools: [],
          commands: [],
          files: { modified: [], created: [], deleted: [] },
          lifecycleTransitions: []
        }
      ];

      mockAgent.listHistoricalRuns = async () => sampleRuns;
      mockAgent.getHistoricalRun = async (id: string) =>
        sampleRuns.find((r) => r.runId === id) || null;

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      // Submit /runs command
      await typeAndSubmit(stdin, "/runs");
      await delay(100);

      let frame = lastFrame() ?? "";
      expect(frame).toContain("Recent Runs");
      expect(frame).not.toContain("No recorded historical runs found.");
      expect(frame).toContain("run-alpha-101");
      expect(frame).toContain("run-beta-202");
      expect(frame).toContain("First historical task");
      expect(frame).toContain("Second historical task");

      // Press Escape to return to main view
      stdin.write("\u001B");
      await delay(100);

      frame = lastFrame() ?? "";
      expect(frame).not.toContain("Recent Runs");

      // Run /run <id> to inspect single run, which should render in main view
      await typeAndSubmit(stdin, "/run run-alpha-101");
      await delay(100);

      frame = lastFrame() ?? "";
      expect(frame).toContain("Project:   proj-test");
      expect(frame).toContain("run-alpha-101");
    });

    it("isolates historical runs by project in /runs and displays cross-project runs with /runs --all", async () => {
      const mockAgent = new MockAgent();
      const currentPid = await getProjectIdentifier("/test");
      const sampleRuns: import("@fecode/agent").DurableRunRecord[] = [
        {
          schemaVersion: 1,
          runId: "run-local-proj-1",
          projectId: currentPid,
          cwd: "/test",
          userRequestSummary: "Local project task",
          startedAt: 1716900000000,
          completedAt: 1716900005000,
          durationMs: 5000,
          finalStatus: "completed",
          executionState: "completed",
          activeSkills: [],
          initialRiskLevel: "low",
          riskReasons: [],
          requiresCheckpoint: false,
          requiresExplicitApproval: false,
          verificationAttempts: 1,
          maxVerificationAttempts: 3,
          recoveryAttempts: 0,
          maxRecoveryAttempts: 1,
          tools: [],
          commands: [],
          files: { modified: [], created: [], deleted: [] },
          lifecycleTransitions: []
        },
        {
          schemaVersion: 1,
          runId: "run-foreign-2",
          projectId: "foreign-proj-hash",
          cwd: "/other/workspace",
          userRequestSummary: "Foreign project task",
          startedAt: 1716900006000,
          completedAt: 1716900010000,
          durationMs: 4000,
          finalStatus: "completed",
          executionState: "completed",
          activeSkills: [],
          initialRiskLevel: "low",
          riskReasons: [],
          requiresCheckpoint: false,
          requiresExplicitApproval: false,
          verificationAttempts: 1,
          maxVerificationAttempts: 3,
          recoveryAttempts: 0,
          maxRecoveryAttempts: 1,
          tools: [],
          commands: [],
          files: { modified: [], created: [], deleted: [] },
          lifecycleTransitions: []
        }
      ];

      mockAgent.listHistoricalRuns = async (options) => {
        if (options?.allProjects) {
          return sampleRuns;
        }
        if (options?.projectId) {
          return sampleRuns.filter((r) => r.projectId === options.projectId);
        }
        return sampleRuns;
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      // Default /runs should only return the local project's run
      await typeAndSubmit(stdin, "/runs");
      await delay(100);

      let frame = lastFrame() ?? "";
      expect(frame).toContain("Recent Runs");
      expect(frame).toContain("run-local-proj-1");
      expect(frame).toContain("Local project task");
      expect(frame).not.toContain("run-foreign-2");
      expect(frame).not.toContain("Foreign project task");

      // /runs --all should return runs across all projects
      await typeAndSubmit(stdin, "/runs --all");
      await delay(100);

      frame = lastFrame() ?? "";
      expect(frame).toContain("Recent Runs (All Projects)");
      expect(frame).toContain("run-local-proj-1");
      expect(frame).toContain("run-foreign-2");
      expect(frame).toContain("Foreign project task");
    });
  });

  describe("StatusBar Plan Step Progress", () => {
    it("wires activeStep, totalSteps, and activeStepTitle to StatusBar during plan execution", async () => {
      const mockAgent = new MockAgent();
      let resolveStep!: () => void;
      const stepBlocker = new Promise<void>((resolve) => {
        resolveStep = resolve;
      });

      mockAgent.runFn = async function* () {
        yield {
          type: "plan_created",
          plan: {
            planId: "plan-sb-1",
            runId: "run-sb-1",
            createdAt: Date.now(),
            userRequestSummary: "Refactor database models",
            objective: "Refactor database models",
            status: "ready",
            steps: [
              {
                stepId: "step-1",
                order: 1,
                title: "Inspect database schema",
                objective: "Inspect database schema",
                type: "inspect",
                dependencies: [],
                riskLevel: "low",
                verificationRequired: false,
                status: "in_progress"
              },
              {
                stepId: "step-2",
                order: 2,
                title: "Migrate user table",
                objective: "Migrate user table",
                type: "modify",
                dependencies: ["step-1"],
                riskLevel: "normal",
                verificationRequired: true,
                status: "pending"
              }
            ],
            risks: []
          }
        };
        yield {
          type: "plan_execution_started",
          planId: "plan-sb-1",
          totalSteps: 2,
          timestamp: Date.now()
        };
        yield {
          type: "plan_step_started",
          planId: "plan-sb-1",
          stepId: "step-1",
          stepIndex: 0,
          title: "Inspect database schema",
          timestamp: Date.now()
        };
        // Hold step execution to inspect StatusBar
        await stepBlocker;
        yield {
          type: "plan_step_completed",
          planId: "plan-sb-1",
          stepId: "step-1",
          stepIndex: 0,
          durationMs: 500
        };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      await typeAndSubmit(stdin, "Refactor database models");
      await delay(200);

      const frame = lastFrame() ?? "";
      expect(frame).toContain("Executing Step 1/2: Inspect database schema");

      // Release step and finish
      resolveStep();
      await delay(100);
    });
  });

  describe("StatusBar Token Telemetry", () => {
    it("does not render context token telemetry in StatusBar", async () => {
      const mockAgent = new MockAgent();
      mockAgent.getState = () => ({
        messages: [
          { role: "user", content: "Inspect codebase" },
          { role: "tool", content: "A".repeat(40000) }
        ]
      });

      const { lastFrame } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      const frame = lastFrame() ?? "";
      expect(frame).not.toMatch(/\/128k tokens/);
      expect(frame).not.toMatch(/\(\d+%\)/);
    });

    it("shows running background servers with port and active foreground commands in the footer", async () => {
      const mockAgent = new MockAgent();
      let releaseTool!: () => void;
      const toolBlocker = new Promise<void>((resolve) => {
        releaseTool = resolve;
      });

      mockAgent.runFn = async function* () {
        yield {
          type: "tool_call",
          call: {
            id: "call-install",
            name: "execute_command",
            arguments: { command: "npm install" }
          }
        };
        await toolBlocker;
        yield {
          type: "tool_result",
          callId: "call-install",
          result: { success: true, output: { exitCode: 0 } }
        };
        yield { type: "text", content: "Installed." };
        yield { type: "done" };
      };

      const taskManager = getGlobalTaskManager();
      const tmpCwd = await fs.mkdtemp(path.join(os.tmpdir(), "fecode-footer-bg-"));
      let bgTaskId: string | undefined;

      try {
        const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
        await delay(50);

        const bgTask = await taskManager.spawn(
          'node -e "console.log(\'Local: http://localhost:4173/\'); setInterval(() => {}, 1000);"',
          { cwd: tmpCwd }
        );
        bgTaskId = bgTask.id;

        await delay(350);
        const idleWithBgFrame = lastFrame() ?? "";
        expect(idleWithBgFrame).toContain("bg:");
        expect(idleWithBgFrame).toContain(":4173");

        await typeAndSubmit(stdin, "install deps");
        await delay(80);
        const activeFgFrame = lastFrame() ?? "";
        expect(activeFgFrame).toContain("Running: npm install");
        expect(activeFgFrame).toContain(":4173");

        releaseTool();
        await delay(80);

        await taskManager.kill(bgTask.id);
        bgTaskId = undefined;
        await delay(50);
        const cleanedFrame = lastFrame() ?? "";
        expect(cleanedFrame).not.toContain(":4173");
      } finally {
        if (bgTaskId) {
          await taskManager.kill(bgTaskId).catch(() => {});
        }
        await fs.rm(tmpCwd, { recursive: true, force: true });
      }
    });
  });

  describe("Header Indicators in CLI App", () => {
    it("displays elapsed timer in Header while task is executing without leaking session UUID", async () => {
      const mockAgent = new MockAgent();
      let resolveStep!: () => void;
      const stepBlocker = new Promise<void>((resolve) => {
        resolveStep = resolve;
      });

      mockAgent.runFn = async function* () {
        await stepBlocker;
        yield { type: "text", content: "Done" };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(
        <App agent={mockAgent} cwd="/test" sessionId="sess-test-998877" />
      );
      await delay(50);

      // When idle, Header should remain clean without leaking session UUID
      let frame = lastFrame() ?? "";
      expect(frame).toContain("FeCode");
      expect(frame).not.toContain("Session: sess-test-9988");

      // Submit a task
      await typeAndSubmit(stdin, "run long task");
      await delay(600);

      frame = lastFrame() ?? "";
      // During execution, elapsed timer should be passed and rendered
      expect(frame).toMatch(/\d+s\s+● running/);

      resolveStep();
      await delay(100);
    });

    it("dismisses command suggestions when space is typed after a slash command", async () => {
      const mockAgent = new MockAgent();
      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      // Type /plan without space
      for (const ch of "/plan") {
        stdin.write(ch);
        await delay(15);
      }
      await delay(50);
      let frame = lastFrame() ?? "";
      expect(frame).toContain("Display current active task plan");

      // Type space after /plan
      stdin.write(" ");
      await delay(50);
      frame = lastFrame() ?? "";
      expect(frame).not.toContain("Display current active task plan");
    });

    it("filters command suggestions cleanly when typing / followed by p without layout duplication", async () => {
      const mockAgent = new MockAgent();
      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      // Type /
      stdin.write("/");
      await delay(50);
      let frame = lastFrame() ?? "";
      // Prompt should appear before suggestions dropdown
      const promptSlashPos = frame.indexOf("❯ /");
      const suggestionsTopBorder = frame.indexOf("╭");
      expect(promptSlashPos).toBeGreaterThanOrEqual(0);
      expect(suggestionsTopBorder).toBeGreaterThanOrEqual(0);
      expect(promptSlashPos).toBeLessThan(suggestionsTopBorder);

      // Now type p
      stdin.write("p");
      await delay(50);
      frame = lastFrame() ?? "";

      // Exactly ONE header and ONE task prompt in frame
      const headerMatches = frame.match(/FeCode\s+fecode/g);
      expect(headerMatches).toHaveLength(1);
      const promptMatches = frame.match(/❯\s+\/p/g);
      expect(promptMatches).toHaveLength(1);

      // Filtered to /plan
      expect(frame).toContain("/plan");
      expect(frame).toContain("Display current active task plan");
    });

    it("preserves single layout header and stays within viewport when typing / and pressing backspace", async () => {
      const mockAgent = new MockAgent();
      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      const initialFrame = lastFrame() ?? "";
      expect(initialFrame).toContain("FeCode");
      const initialHeaderMatches = initialFrame.match(/FeCode\s+fecode/g);
      expect(initialHeaderMatches).toHaveLength(1);

      // Type /
      stdin.write("/");
      await delay(50);
      const slashFrame = lastFrame() ?? "";

      // Prompt and command palette should be visible
      expect(slashFrame).toContain("❯ /");
      expect(slashFrame).toContain("╭");
      expect(slashFrame).toContain("/help");

      // Header must still appear exactly ONCE
      const slashHeaderMatches = slashFrame.match(/FeCode\s+fecode/g);
      expect(slashHeaderMatches).toHaveLength(1);

      // Total lines rendered while palette is open must remain well-budgeted (<= 20 lines)
      const slashLineCount = slashFrame.split("\n").length;
      expect(slashLineCount).toBeLessThanOrEqual(20);

      // Press Backspace
      stdin.write("\x7f");
      await delay(50);
      const backspaceFrame = lastFrame() ?? "";

      // Must be back to idle state
      expect(backspaceFrame).toContain("❯ Describe task or type /help...");
      expect(backspaceFrame).not.toContain("╭");

      // Header must appear exactly ONCE (no duplicate banners)
      const backspaceHeaderMatches = backspaceFrame.match(/FeCode\s+fecode/g);
      expect(backspaceHeaderMatches).toHaveLength(1);

      // Logo lines must appear exactly once
      const logoMatches = backspaceFrame.match(/███████╗███████╗/g);
      expect(logoMatches).toHaveLength(1);

      // Frame height must stay well-budgeted
      const backspaceLineCount = backspaceFrame.split("\n").length;
      expect(backspaceLineCount).toBeLessThanOrEqual(20);
    });

    it("submits navigated slash command suggestion on Enter instead of raw prefix", async () => {
      const mockAgent = new MockAgent();
      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      // Type /h
      stdin.write("/");
      await delay(15);
      stdin.write("h");
      await delay(50);

      let frame = lastFrame() ?? "";
      expect(frame).toContain("/help");
      expect(frame).toContain("/history");

      // Press Enter to execute the selected suggestion (/help)
      stdin.write("\r");
      await delay(100);

      frame = lastFrame() ?? "";
      // Should NOT say Unknown command: /h
      expect(frame).not.toContain("Unknown command: /h");
      // Should execute /help (opening help view with Available Commands:)
      expect(frame).toContain("Available Commands:");
    });

    it("submits suggestion navigated via arrow down on Enter", async () => {
      const mockAgent = new MockAgent();
      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      // Type /h
      stdin.write("/");
      await delay(15);
      stdin.write("h");
      await delay(50);

      let frame = lastFrame() ?? "";
      expect(frame).toContain("/help");
      expect(frame).toContain("/history");

      // Press Down Arrow to navigate to /history
      stdin.write("\u001B[B");
      await delay(50);

      // Press Enter to execute /history
      stdin.write("\r");
      await delay(100);

      frame = lastFrame() ?? "";
      // Should NOT say Unknown command: /h
      expect(frame).not.toContain("Unknown command: /h");
      // Should have executed /history (turn prompt is /history)
      expect(frame).toContain("/history");
    });

    it("renders sanitized provider fallback notice when provider_fallback_attempt event occurs", async () => {
      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* () {
        yield {
          type: "provider_fallback_attempt",
          fromProvider: "gemini",
          toProvider: "openai",
          reason: "Gemini quota exceeded (429 ResourceExhausted)",
          attempt: 1,
          maxAttempts: 2
        };
        yield {
          type: "text",
          content: "Response from fallback provider"
        };
        yield {
          type: "done"
        };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      await typeAndSubmit(stdin, "Write tests");
      await delay(200);

      const frame = lastFrame() ?? "";
      expect(frame).toContain("Quota reached on gemini. Falling back to openai...");
      expect(frame).toContain("Response from fallback provider");
    });

    it("discards partial response text and renders interrupted notice on mid-stream fallback", async () => {
      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* () {
        yield {
          type: "text",
          content: "Partial uncommitted text from dying provider"
        };
        yield {
          type: "provider_fallback_attempt",
          fromProvider: "gemini",
          toProvider: "openai",
          reason: "Quota exceeded 429",
          attempt: 1,
          maxAttempts: 2,
          partialTextInterrupted: true
        };
        yield {
          type: "text",
          content: "Clean fresh restart from OpenAI"
        };
        yield {
          type: "done"
        };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      await typeAndSubmit(stdin, "Write tests");
      await delay(200);

      const frame = lastFrame() ?? "";
      expect(frame).toContain("[Interrupted] Quota reached on gemini. Restarting response with openai...");
      expect(frame).toContain("Clean fresh restart from OpenAI");
      expect(frame).not.toContain("Partial uncommitted text from dying provider");
    });

    it("batches token stream updates and renders completed turns without performance regressions across multiple turns", async () => {
      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* () {
        yield { type: "text", content: "Chunk 1 " };
        yield { type: "text", content: "Chunk 2 " };
        yield { type: "text", content: "Chunk 3" };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      await typeAndSubmit(stdin, "test stream batching");
      await delay(200);

      const frame = lastFrame() ?? "";
      expect(frame).toContain("Chunk 1 Chunk 2 Chunk 3");
    });

    it("collapses multi-line bracketed paste in input and expands on submit to agent.run()", async () => {
      let receivedMessage = "";
      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* (input: AgentInput) {
        receivedMessage = input.message;
        yield { type: "text", content: "Processed paste." };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      const pastedSnippet = "line1\nline2\nline3\nline4\nline5";
      const bracketed = `\x1b[200~${pastedSnippet}\x1b[201~`;

      stdin.write(bracketed);
      await delay(50);

      const inputFrame = lastFrame() ?? "";
      expect(inputFrame).toContain("[Pasted text #1 +4 lines]");

      stdin.write("\r");
      await delay(200);

      const submittedFrame = lastFrame() ?? "";
      // UI turn prompt retains the collapsed chip
      expect(submittedFrame).toContain("[Pasted text #1 +4 lines]");
      // Agent received the 100% full uncollapsed message
      expect(receivedMessage).toBe(pastedSnippet);
      expect(submittedFrame).toContain("Processed paste.");
    });

    it("leaves single-line bracketed paste inline without tokenizing", async () => {
      let receivedMessage = "";
      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* (input: AgentInput) {
        receivedMessage = input.message;
        yield { type: "text", content: "Done." };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      stdin.write("\x1b[200~single line command\x1b[201~");
      await delay(50);

      expect(lastFrame() ?? "").toContain("single line command");
      expect(lastFrame() ?? "").not.toContain("[Pasted text #");

      stdin.write("\r");
      await delay(200);

      expect(receivedMessage).toBe("single line command");
    });

    it("handles unbracketed multi-line paste safely without truncation", async () => {
      let receivedMessage = "";
      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* (input: AgentInput) {
        receivedMessage = input.message;
        yield { type: "text", content: "Done." };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      stdin.write("first line\nsecond line\nthird line");
      await delay(50);

      expect(lastFrame() ?? "").toContain("[Pasted text #1 +2 lines]");

      stdin.write("\r");
      await delay(200);

      expect(receivedMessage).toBe("first line\nsecond line\nthird line");
    });

    it("handles multi-chunk bracketed paste across stdin chunks without fracturing into multiple tokens", async () => {
      let receivedMessage = "";
      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* (input: AgentInput) {
        receivedMessage = input.message;
        yield { type: "text", content: "Done." };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      // Chunk 1: [200~ + lines without [201~
      stdin.write("\x1b[200~chunk 1 line 1\nchunk 1 line 2\n");
      await delay(30);

      // Chunk 2: middle text without markers
      stdin.write("chunk 2 line 3\nchunk 2 line 4\n");
      await delay(30);

      // Chunk 3: end text with [201~
      stdin.write("chunk 3 line 5\x1b[201~");
      await delay(50);

      const inputFrame = lastFrame() ?? "";
      // Must collapse into a SINGLE token with 4 extra lines, NOT multiple tokens
      expect(inputFrame).toContain("[Pasted text #1 +4 lines]");
      expect(inputFrame).not.toContain("[Pasted text #2");

      stdin.write("\r");
      await delay(200);

      expect(receivedMessage).toBe(
        "chunk 1 line 1\nchunk 1 line 2\nchunk 2 line 3\nchunk 2 line 4\nchunk 3 line 5"
      );
    });

    it("hides CurrentStepView while ApprovalPrompt is open and avoids duplicate command display", async () => {
      const mockAgent = new MockAgent();
      const resolver = new InteractiveApprovalResolver();

      mockAgent.runFn = async function* () {
        yield {
          type: "tool_call",
          call: {
            id: "call-cmd-1",
            name: "execute_command",
            arguments: { command: "node -e 'console.log(1)'" }
          }
        };
        yield {
          type: "approval_required",
          request: {
            id: "req-no-dup",
            toolName: "execute_command",
            category: "execute",
            arguments: { command: "node -e 'console.log(1)'" },
            reason: "Tool 'execute_command' requires approval for execute permission."
          }
        };
        await resolver.resolve({
          id: "req-no-dup",
          toolName: "execute_command",
          category: "execute",
          arguments: { command: "node -e 'console.log(1)'" },
          reason: "Tool 'execute_command' requires approval for execute permission."
        });
        yield {
          type: "tool_result",
          callId: "call-cmd-1",
          result: { callId: "call-cmd-1", success: true, output: "1" }
        };
        yield { type: "text", content: "Finished command." };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(
        <App agent={mockAgent} approvalResolver={resolver} cwd="/test" />
      );
      await delay(50);

      await typeAndSubmit(stdin, "run check");
      await delay(100);

      const approvalFrame = lastFrame() ?? "";
      expect(approvalFrame).toContain("⚠ Run command");
      expect(approvalFrame).toContain("Risk: elevated");
      expect(approvalFrame).not.toContain("Current Operation:");
      expect(approvalFrame).not.toContain("Risk: low");

      stdin.write("y");
      await delay(200);

      const finalFrame = lastFrame() ?? "";
      expect(finalFrame).toContain("Finished command.");
      expect(finalFrame).toContain("completed");
      expect(finalFrame).not.toContain("⚠ approval required");
    });

    it("separates cross-tool narrative text and bounds tool tree under clamped viewport", async () => {
      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* () {
        yield { type: "text", content: "Step one summary." };
        for (let i = 0; i < 12; i++) {
          yield {
            type: "tool_call",
            call: { id: `c-${i}`, name: "edit_file", arguments: { path: "styles.css" } }
          };
          yield {
            type: "tool_result",
            callId: `c-${i}`,
            result: { callId: `c-${i}`, success: true, output: "ok" }
          };
        }
        yield { type: "text", content: "Step two summary." };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(
        <App agent={mockAgent} cwd="/test" clampResponses={true} />
      );
      await delay(50);

      await typeAndSubmit(stdin, "edit styles");
      await delay(150);

      const frame = lastFrame() ?? "";
      expect(frame).toContain("Step one summary.");
      expect(frame).toContain("Step two summary.");
      expect(frame).not.toContain("Step one summary.Step two summary.");
      expect(frame).toContain("earlier file changes");
      expect(frame.match(/FeCode/g)?.length).toBe(1);
    });
  });

  describe("Execution Mode Cycling (Plan / Accept Edits / Auto)", () => {
    it("defaults to Auto mode with one-time notice, cycles with Shift+Tab, and forwards executionMode to agent.run()", async () => {
      const mockAgent = new MockAgent();
      const recordedModes: Array<string | undefined> = [];
      mockAgent.runFn = async function* (input) {
        recordedModes.push(input.executionMode);
        yield { type: "text", content: `Ran in ${input.executionMode}` };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);

      const initialFrame = lastFrame() ?? "";
      expect(initialFrame).toContain("Auto (default)");
      expect(initialFrame).toContain("shift+tab to switch");

      // Shift+Tab: Auto -> Plan -> Accept Edits -> Auto
      stdin.write("\x1b[Z");
      await delay(50);
      const planFrame = lastFrame() ?? "";
      expect(planFrame).toContain("Plan mode (read-only)");
      expect(planFrame).not.toContain("Auto (default)");

      stdin.write("\x1b[Z");
      await delay(50);
      expect(lastFrame() ?? "").toContain("Accept Edits");

      stdin.write("\x1b[Z");
      await delay(50);
      expect(lastFrame() ?? "").toContain("Auto mode");

      // Switch to Plan via /mode command and submit a prompt
      await typeAndSubmit(stdin, "/mode plan");
      await delay(50);
      expect(lastFrame() ?? "").toContain("Switched execution mode to Plan (read-only)");

      await typeAndSubmit(stdin, "Inspect repo");
      await delay(100);
      expect(recordedModes).toEqual(["plan"]);
    });

    it("toggles collapsed tool details cleanly with Ctrl+O", async () => {
      const mockAgent = new MockAgent();
      mockAgent.runFn = async function* () {
        yield { type: "tool_call", call: { id: "r1", name: "read_file", arguments: { path: "src/alpha.ts" } } };
        yield { type: "tool_result", callId: "r1", result: { callId: "r1", success: true, output: "ok" } };
        yield { type: "tool_call", call: { id: "r2", name: "read_file", arguments: { path: "src/beta.ts" } } };
        yield { type: "tool_result", callId: "r2", result: { callId: "r2", success: true, output: "ok" } };
        yield { type: "tool_call", call: { id: "r3", name: "read_file", arguments: { path: "src/gamma.ts" } } };
        yield { type: "tool_result", callId: "r3", result: { callId: "r3", success: true, output: "ok" } };
        yield { type: "tool_call", call: { id: "e1", name: "edit_file", arguments: { path: "src/delta.ts" } } };
        yield { type: "tool_result", callId: "e1", result: { callId: "e1", success: true, output: "ok" } };
        yield { type: "text", content: "All done." };
        yield { type: "done" };
      };

      const { lastFrame, stdin } = render(<App agent={mockAgent} cwd="/test" />);
      await delay(50);
      await typeAndSubmit(stdin, "inspect and edit");
      await delay(120);

      const collapsed = lastFrame() ?? "";
      expect(collapsed).toContain("Ctrl+O expand");
      expect(collapsed).not.toContain("src/alpha.ts");

      // Press Ctrl+O (\x0f)
      stdin.write("\x0f");
      await delay(80);
      const expanded = lastFrame() ?? "";
      expect(expanded).toContain("src/alpha.ts");
      expect(expanded).toContain("Ctrl+O collapse");
    });
  });
});
