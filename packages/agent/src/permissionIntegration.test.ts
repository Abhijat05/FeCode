import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs/promises";
import * as path from "path";
import * as os from "os";
import type { ModelProvider, ModelRequest, ModelEvent } from "@fecode/models";
import { DefaultToolRegistry, AutoApproveResolver, AutoDenyResolver } from "@fecode/models";
import { AgentRuntime } from "./runtime.js";
import { ListDirectoryTool } from "./tools/listDirectory.js";
import { ReadFileTool } from "./tools/readFile.js";
import { WriteFileTool } from "./tools/writeFile.js";
import { ExecuteCommandTool } from "./commands/executeCommandTool.js";
import { MockWriteTool } from "./tools/mockWriteTool.js";
import type { AgentEvent } from "./index.js";

class MockPermissionModelProvider implements ModelProvider {
  public id = "mock-permission-provider";
  public capabilities = {
    streaming: true,
    toolCalling: true,
    vision: false,
    maxContextTokens: 4096
  };

  public generateFn?: (
    request: ModelRequest,
    signal?: AbortSignal
  ) => AsyncIterable<ModelEvent>;

  async *generate(
    request: ModelRequest,
    signal?: AbortSignal
  ): AsyncIterable<ModelEvent> {
    if (this.generateFn) {
      yield* this.generateFn(request, signal);
      return;
    }
  }
}

describe("Permission and Approval Integration Tests", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "fecode-perm-test-"));
    await fs.writeFile(path.join(tmpDir, "sample.txt"), "hello world");
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("1. Read tools (read_file, list_directory) execute automatically without approval_required events", async () => {
    const provider = new MockPermissionModelProvider();
    const registry = new DefaultToolRegistry();
    registry.register(new ListDirectoryTool());
    registry.register(new ReadFileTool());

    let turn = 0;
    provider.generateFn = async function* () {
      turn++;
      if (turn === 1) {
        yield {
          type: "tool_call",
          call: { id: "call-read-1", name: "read_file", arguments: { path: "sample.txt" } }
        };
        yield { type: "completed" };
      } else {
        yield { type: "text_delta", content: "File content read successfully." };
        yield { type: "completed" };
      }
    };

    const runtime = new AgentRuntime(provider, { registry });
    const events: AgentEvent[] = [];

    for await (const event of runtime.run({ message: "Read sample.txt", cwd: tmpDir })) {
      events.push(event);
    }

    const approvalEvents = events.filter((e) => e.type === "approval_required");
    expect(approvalEvents).toHaveLength(0);

    const resultEvent = events.find((e) => e.type === "tool_result");
    expect(resultEvent).toBeDefined();
    if (resultEvent && resultEvent.type === "tool_result") {
      expect(resultEvent.result.success).toBe(true);
    }
  });

  it("2. Write tools (mock_write) emit approval_required and execute when approved", async () => {
    const provider = new MockPermissionModelProvider();
    const registry = new DefaultToolRegistry();
    registry.register(new MockWriteTool());

    let turn = 0;
    provider.generateFn = async function* () {
      turn++;
      if (turn === 1) {
        yield {
          type: "tool_call",
          call: { id: "call-write-1", name: "mock_write", arguments: { path: "new.txt", content: "test" } }
        };
        yield { type: "completed" };
      } else {
        yield { type: "text_delta", content: "Write approved and completed." };
        yield { type: "completed" };
      }
    };

    const runtime = new AgentRuntime(provider, {
      registry,
      approvalResolver: new AutoApproveResolver()
    });

    const events: AgentEvent[] = [];
    for await (const event of runtime.run({ message: "Write new.txt", cwd: tmpDir })) {
      events.push(event);
    }

    const approvalEvent = events.find((e) => e.type === "approval_required");
    expect(approvalEvent).toBeDefined();
    if (approvalEvent && approvalEvent.type === "approval_required") {
      expect(approvalEvent.request.toolName).toBe("mock_write");
      expect(approvalEvent.request.category).toBe("write");
    }

    const resultEvent = events.find((e) => e.type === "tool_result");
    expect(resultEvent).toBeDefined();
    if (resultEvent && resultEvent.type === "tool_result") {
      expect(resultEvent.result.success).toBe(true);
    }
  });

  it("3. Write tools (mock_write) emit approval_required and return PERMISSION_DENIED when denied", async () => {
    const provider = new MockPermissionModelProvider();
    const registry = new DefaultToolRegistry();
    registry.register(new MockWriteTool());

    let turn = 0;
    provider.generateFn = async function* () {
      turn++;
      if (turn === 1) {
        yield {
          type: "tool_call",
          call: { id: "call-write-1", name: "mock_write", arguments: { path: "new.txt", content: "test" } }
        };
        yield { type: "completed" };
      } else {
        yield { type: "text_delta", content: "Understood, write was denied." };
        yield { type: "completed" };
      }
    };

    const runtime = new AgentRuntime(provider, {
      registry,
      approvalResolver: new AutoDenyResolver()
    });

    const events: AgentEvent[] = [];
    for await (const event of runtime.run({ message: "Write new.txt", cwd: tmpDir })) {
      events.push(event);
    }

    const approvalEvent = events.find((e) => e.type === "approval_required");
    expect(approvalEvent).toBeDefined();

    const resultEvent = events.find((e) => e.type === "tool_result");
    expect(resultEvent).toBeDefined();
    if (resultEvent && resultEvent.type === "tool_result") {
      expect(resultEvent.result.success).toBe(false);
      expect(resultEvent.result.error?.code).toBe("PERMISSION_DENIED");
    }

    const textEvent = events.find((e) => e.type === "text");
    expect(textEvent).toBeDefined();
    expect(runtime.getState().status).toBe("completed");
  });

  it("4. Plan mode filters non-read tools and denies mutating tool calls", async () => {
    const provider = new MockPermissionModelProvider();
    const registry = new DefaultToolRegistry();
    registry.register(new ReadFileTool());
    registry.register(new WriteFileTool());
    registry.register(new ExecuteCommandTool());

    let seenTools: string[] = [];
    let seenSystem = "";
    let turn = 0;
    provider.generateFn = async function* (req) {
      turn++;
      seenTools = (req.tools || []).map((t) => t.name);
      seenSystem = req.system || "";
      if (turn === 1) {
        yield {
          type: "tool_call",
          call: { id: "call-write-plan", name: "write_file", arguments: { path: "new.txt", content: "blocked" } }
        };
        yield { type: "completed" };
      } else {
        yield { type: "text_delta", content: "Plan ready." };
        yield { type: "completed" };
      }
    };

    const runtime = new AgentRuntime(provider, { registry });
    const events: AgentEvent[] = [];
    for await (const event of runtime.run({ message: "Implement feature", cwd: tmpDir, executionMode: "plan" })) {
      events.push(event);
    }

    expect(seenTools).toEqual(["read_file"]);
    expect(seenSystem).toContain("Execution Mode: Plan (Read-Only)");
    const resultEvent = events.find((e) => e.type === "tool_result");
    expect(resultEvent).toBeDefined();
    if (resultEvent && resultEvent.type === "tool_result") {
      expect(resultEvent.result.success).toBe(false);
      expect(resultEvent.result.error?.code).toBe("PERMISSION_DENIED");
    }
  });

  it("5. Accept Edits mode auto-approves workspace edits (with SafeEditValidator) while still prompting for execute_command", async () => {
    const provider = new MockPermissionModelProvider();
    const registry = new DefaultToolRegistry();
    registry.register(new WriteFileTool());
    registry.register(new ExecuteCommandTool());

    let turn = 0;
    provider.generateFn = async function* () {
      turn++;
      if (turn === 1) {
        yield {
          type: "tool_call",
          call: { id: "call-write-ae", name: "write_file", arguments: { path: "created.txt", content: "hello" } }
        };
        yield {
          type: "tool_call",
          call: { id: "call-secret-ae", name: "write_file", arguments: { path: ".env", content: "SECRET=1" } }
        };
        yield {
          type: "tool_call",
          call: { id: "call-cmd-ae", name: "execute_command", arguments: { command: "node -v" } }
        };
        yield { type: "completed" };
      } else {
        yield { type: "text_delta", content: "Done." };
        yield { type: "completed" };
      }
    };

    const runtime = new AgentRuntime(provider, {
      registry,
      approvalResolver: new AutoDenyResolver()
    });
    const events: AgentEvent[] = [];
    for await (const event of runtime.run({ message: "Edit and check", cwd: tmpDir, executionMode: "accept_edits" })) {
      events.push(event);
    }

    const createdContent = await fs.readFile(path.join(tmpDir, "created.txt"), "utf-8");
    expect(createdContent).toBe("hello");

    const approvalEvents = events.filter((e) => e.type === "approval_required");
    expect(approvalEvents).toHaveLength(1);
    if (approvalEvents[0]?.type === "approval_required") {
      expect(approvalEvents[0].request.toolName).toBe("execute_command");
    }

    const results = events.filter((e) => e.type === "tool_result");
    const secretRes = results.find((e) => e.type === "tool_result" && e.callId === "call-secret-ae");
    if (secretRes && secretRes.type === "tool_result") {
      expect(secretRes.result.success).toBe(false);
      expect(secretRes.result.error?.code).toBe("SECRET_FILE");
    }
  });

  it("6. Auto mode auto-approves edits and commands but still requires approval for secret/private file reads", async () => {
    await fs.writeFile(path.join(tmpDir, ".env"), "API_KEY=supersecret");

    const provider = new MockPermissionModelProvider();
    const registry = new DefaultToolRegistry();
    registry.register(new ReadFileTool());
    registry.register(new WriteFileTool());
    registry.register(new MockWriteTool());

    let turn = 0;
    provider.generateFn = async function* () {
      turn++;
      if (turn === 1) {
        yield {
          type: "tool_call",
          call: { id: "call-auto-write", name: "mock_write", arguments: { path: "ok.txt", content: "1" } }
        };
        yield {
          type: "tool_call",
          call: { id: "call-auto-secret", name: "read_file", arguments: { path: ".env" } }
        };
        yield { type: "completed" };
      } else {
        yield { type: "text_delta", content: "Finished." };
        yield { type: "completed" };
      }
    };

    const runtime = new AgentRuntime(provider, {
      registry,
      approvalResolver: new AutoDenyResolver()
    });
    const events: AgentEvent[] = [];
    for await (const event of runtime.run({ message: "Work automatically", cwd: tmpDir, executionMode: "auto" })) {
      events.push(event);
    }

    const approvalEvents = events.filter((e) => e.type === "approval_required");
    expect(approvalEvents).toHaveLength(1);
    if (approvalEvents[0]?.type === "approval_required") {
      expect(approvalEvents[0].request.toolName).toBe("read_file");
    }

    const results = events.filter((e) => e.type === "tool_result");
    const writeRes = results.find((e) => e.type === "tool_result" && e.callId === "call-auto-write");
    const secretRes = results.find((e) => e.type === "tool_result" && e.callId === "call-auto-secret");
    if (writeRes && writeRes.type === "tool_result") {
      expect(writeRes.result.success).toBe(true);
    }
    if (secretRes && secretRes.type === "tool_result") {
      expect(secretRes.result.success).toBe(false);
      expect(secretRes.result.error?.code).toBe("PERMISSION_DENIED");
    }
  });
});
