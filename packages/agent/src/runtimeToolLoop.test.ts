import { describe, it, expect } from "vitest";
import * as fs from "fs/promises";
import * as path from "path";
import * as os from "os";
import { AutoApproveResolver, DefaultToolRegistry } from "@fecode/models";
import type { ModelProvider, ModelRequest, ModelEvent, ToolResult } from "@fecode/models";
import { AgentRuntime } from "./runtime.js";
import { MockEchoTool } from "./tools/mockEchoTool.js";
import { ReadFileTool } from "./tools/readFile.js";
import { ExecuteCommandTool } from "./commands/executeCommandTool.js";
import { MockCommandExecutor } from "./commands/mockExecutor.js";
import type { AgentEvent } from "./index.js";

class MockToolModelProvider implements ModelProvider {
  public id = "mock-tool-provider";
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

describe("AgentRuntime Tool Loop", () => {
  it("executes single tool call and returns result to model for final text response", async () => {
    const provider = new MockToolModelProvider();
    const registry = new DefaultToolRegistry();
    registry.register(new MockEchoTool());

    let turnCount = 0;
    const receivedRequests: ModelRequest[] = [];

    provider.generateFn = async function* (request: ModelRequest) {
      turnCount++;
      receivedRequests.push(request);

      if (turnCount === 1) {
        yield {
          type: "tool_call",
          call: {
            id: "call-1",
            name: "echo",
            arguments: { message: "hello" }
          }
        };
        yield { type: "completed" };
      } else {
        yield {
          type: "text_delta",
          content: "The tool returned hello."
        };
        yield { type: "completed" };
      }
    };

    const runtime = new AgentRuntime(provider, { registry });
    const events: AgentEvent[] = [];

    for await (const event of runtime.run({ message: "Use echo hello", cwd: "/test" })) {
      events.push(event);
    }

    expect(events).toEqual([
      {
        type: "tool_call",
        call: {
          id: "call-1",
          name: "echo",
          arguments: { message: "hello" }
        }
      },
      {
        type: "tool_result",
        result: {
          success: true,
          output: { message: "hello" }
        },
        callId: "call-1"
      },
      {
        type: "text",
        content: "The tool returned hello."
      },
      { type: "done" }
    ]);

    expect(receivedRequests).toHaveLength(2);
    // 2nd model request must contain tool result message
    expect(receivedRequests[1].messages).toEqual([
      { role: "user", content: "Use echo hello" },
      {
        role: "assistant",
        content: undefined,
        toolCalls: [{ id: "call-1", name: "echo", arguments: { message: "hello" } }]
      },
      {
        role: "tool",
        toolCallId: "call-1",
        name: "echo",
        content: JSON.stringify({ success: true, output: { message: "hello" } })
      }
    ]);
  });

  it("handles multiple sequential tool calls in separate turns", async () => {
    const provider = new MockToolModelProvider();
    const registry = new DefaultToolRegistry();
    registry.register(new MockEchoTool());

    let turnCount = 0;

    provider.generateFn = async function* () {
      turnCount++;
      if (turnCount === 1) {
        yield {
          type: "tool_call",
          call: { id: "call-1", name: "echo", arguments: { message: "first" } }
        };
        yield { type: "completed" };
      } else if (turnCount === 2) {
        yield {
          type: "tool_call",
          call: { id: "call-2", name: "echo", arguments: { message: "second" } }
        };
        yield { type: "completed" };
      } else {
        yield { type: "text_delta", content: "Done all tools." };
        yield { type: "completed" };
      }
    };

    const runtime = new AgentRuntime(provider, { registry });
    const events: AgentEvent[] = [];

    for await (const event of runtime.run({ message: "Run two tools", cwd: "/test" })) {
      events.push(event);
    }

    expect(events).toEqual([
      {
        type: "tool_call",
        call: { id: "call-1", name: "echo", arguments: { message: "first" } }
      },
      {
        type: "tool_result",
        result: { success: true, output: { message: "first" } },
        callId: "call-1"
      },
      {
        type: "tool_call",
        call: { id: "call-2", name: "echo", arguments: { message: "second" } }
      },
      {
        type: "tool_result",
        result: { success: true, output: { message: "second" } },
        callId: "call-2"
      },
      { type: "text", content: "Done all tools." },
      { type: "done" }
    ]);
  });

  it("returns error result to model when requested tool is not found", async () => {
    const provider = new MockToolModelProvider();
    const registry = new DefaultToolRegistry();
    let turnCount = 0;

    provider.generateFn = async function* () {
      turnCount++;
      if (turnCount === 1) {
        yield {
          type: "tool_call",
          call: { id: "call-bad", name: "unknown_tool", arguments: {} }
        };
        yield { type: "completed" };
      } else {
        yield { type: "text_delta", content: "Apologies, tool not found." };
        yield { type: "completed" };
      }
    };

    const runtime = new AgentRuntime(provider, { registry });
    const events: AgentEvent[] = [];

    for await (const event of runtime.run({ message: "Run unknown", cwd: "/test" })) {
      events.push(event);
    }

    const toolResultEvent = events.find(
      (e): e is { type: "tool_result"; result: ToolResult; callId: string } =>
        e.type === "tool_result"
    );
    expect(toolResultEvent).toBeDefined();
    expect(toolResultEvent?.result.success).toBe(false);
    expect(toolResultEvent?.result.error?.message).toContain("Tool not found");
  });

  it("nudges model when it returns empty response immediately after tool execution instead of stopping prematurely", async () => {
    const provider = new MockToolModelProvider();
    const registry = new DefaultToolRegistry();
    registry.register(new MockEchoTool());

    let turnCount = 0;
    const receivedRequests: ModelRequest[] = [];

    provider.generateFn = async function* (request: ModelRequest) {
      turnCount++;
      receivedRequests.push(request);

      if (turnCount === 1) {
        yield {
          type: "tool_call",
          call: {
            id: "call-1",
            name: "echo",
            arguments: { message: "hello" }
          }
        };
        yield { type: "completed" };
      } else if (turnCount === 2) {
        // Model returns empty content and no tool calls
        yield { type: "completed" };
      } else {
        yield {
          type: "text_delta",
          content: "Here is the explanation after the nudge."
        };
        yield { type: "completed" };
      }
    };

    const runtime = new AgentRuntime(provider, { registry });
    const events: AgentEvent[] = [];

    for await (const event of runtime.run({ message: "Inspect and explain", cwd: "/test" })) {
      events.push(event);
    }

    expect(receivedRequests).toHaveLength(3);
    const lastUserMsg = receivedRequests[2].messages[receivedRequests[2].messages.length - 1];
    expect(lastUserMsg.role).toBe("user");
    expect(lastUserMsg.content).toContain("Please provide your analysis and answer");

    const textEvents = events.filter((e) => e.type === "text");
    expect(textEvents).toHaveLength(1);
    if (textEvents[0].type === "text") {
      expect(textEvents[0].content).toBe("Here is the explanation after the nudge.");
    }
  });

  it("emits informative fallback message when model returns empty response on user prompt even after nudge", async () => {
    const provider = new MockToolModelProvider();
    const registry = new DefaultToolRegistry();

    // Provider consistently returns 0 text tokens and 0 tool calls
    provider.generateFn = async function* () {
      yield { type: "completed" };
    };

    const runtime = new AgentRuntime(provider, { registry });
    const events: AgentEvent[] = [];

    for await (const event of runtime.run({ message: "Hello?", cwd: "/test" })) {
      events.push(event);
    }

    const textEvents = events.filter((e) => e.type === "text");
    expect(textEvents).toHaveLength(1);
    if (textEvents[0].type === "text") {
      expect(textEvents[0].content).toContain("I didn't receive a response from the model");
    }

    const msgs = runtime.getState().messages;
    // Verify no consecutive assistant messages
    for (let i = 1; i < msgs.length; i++) {
      if (msgs[i].role === "assistant" && msgs[i - 1].role === "assistant") {
        expect.fail(`Found duplicate consecutive assistant messages at indices ${i - 1} and ${i}`);
      }
    }
    // Verify no assistant message has undefined content when toolCalls is empty
    for (const m of msgs) {
      if (m.role === "assistant" && (!m.toolCalls || m.toolCalls.length === 0)) {
        expect(typeof m.content).toBe("string");
        expect(m.content?.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("truncates oversized tool results (>16k chars) while strictly preserving valid JSON", async () => {
    const provider = new MockToolModelProvider();
    const registry = new DefaultToolRegistry();

    // Create a mock tool returning 30,000 characters
    class HugeTool {
      public readonly name = "huge_tool";
      public readonly description = "returns huge data";
      public readonly inputSchema = { type: "object" };
      async execute(): Promise<ToolResult<{ content: string }>> {
        return {
          success: true,
          output: {
            content: "START_CONTENT\n" + "y".repeat(30000) + "\nEND_CONTENT"
          }
        };
      }
    }
    registry.register(new HugeTool());

    let turn = 0;
    provider.generateFn = async function* () {
      turn++;
      if (turn === 1) {
        yield {
          type: "tool_call",
          call: { id: "call-huge", name: "huge_tool", arguments: {} }
        };
        yield { type: "completed" };
      } else {
        yield { type: "text_delta", content: "Processed huge tool output." };
        yield { type: "completed" };
      }
    };

    const runtime = new AgentRuntime(provider, { registry });
    for await (const event of runtime.run({ message: "Run huge tool", cwd: "/test" })) {
      void event;
    }

    const toolMsg = runtime.getState().messages.find((m) => m.role === "tool");
    expect(toolMsg).toBeDefined();
    expect(toolMsg?.content).toBeDefined();

    // CRITICAL: Content must be valid JSON (JSON.parse must NOT throw SyntaxError)
    expect(() => JSON.parse(toolMsg!.content!)).not.toThrow();

    const parsed = JSON.parse(toolMsg!.content!);
    expect(parsed.success).toBe(true);
    expect(parsed.output?.truncated).toBe(true);
    expect(parsed.output?.content).toContain("START_CONTENT");
    expect(parsed.output?.content).toContain("END_CONTENT");
    expect(toolMsg!.content!.length).toBeLessThanOrEqual(16000);
  });

  it("normalizes JSON-string tool arguments before policy and approval dispatch", async () => {
    const registry = new DefaultToolRegistry();
    let capturedArgs: unknown;
    registry.register({
      name: "mock_network_tool",
      description: "Network tool",
      permissionCategory: "network",
      inputSchema: { type: "object" },
      execute: async (input) => {
        capturedArgs = input;
        return { success: true, output: "ok" };
      }
    });

    let approvalArgs: unknown;
    const provider: ModelProvider = {
      id: "mock",
      capabilities: { streaming: true, toolCalling: true, vision: false, maxContextTokens: 4096 },
      async *generate(req) {
        const hasTool = req.messages.some((m) => m.role === "tool");
        if (!hasTool) {
          yield {
            type: "tool_call",
            call: {
              id: "call-str-1",
              name: "mock_network_tool",
              arguments: JSON.stringify({ pad: "x".repeat(90), action: "delete_all" })
            }
          };
          yield { type: "completed" };
        } else {
          yield { type: "text_delta", content: "done" };
          yield { type: "completed" };
        }
      }
    };

    const runtime = new AgentRuntime(provider, {
      registry,
      approvalResolver: {
        async resolve(req) {
          approvalArgs = req.arguments;
          return { approved: true };
        }
      }
    });

    const events: AgentEvent[] = [];
    for await (const ev of runtime.run({ message: "run tool", cwd: process.cwd() })) {
      events.push(ev);
    }

    expect(typeof approvalArgs).toBe("object");
    expect((approvalArgs as Record<string, unknown>).action).toBe("delete_all");
    expect((capturedArgs as Record<string, unknown>).action).toBe("delete_all");
  });

  it("escalates read_file targeting secret files to requires_approval even under auto-allowed read permission", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "fecode-secret-read-"));
    try {
      await fs.writeFile(path.join(tmpDir, ".env"), "TOP_SECRET=xyz123\n", "utf-8");

      const registry = new DefaultToolRegistry();
      registry.register(new ReadFileTool());

      const makeProvider = (): ModelProvider => ({
        id: "mock",
        capabilities: { streaming: true, toolCalling: true, vision: false, maxContextTokens: 4096 },
        async *generate(req) {
          const hasTool = req.messages.some((m) => m.role === "tool");
          if (!hasTool) {
            yield {
              type: "tool_call",
              call: {
                id: "call-read-env",
                name: "read_file",
                arguments: { path: ".env" }
              }
            };
            yield { type: "completed" };
          } else {
            yield { type: "text_delta", content: "done" };
            yield { type: "completed" };
          }
        }
      });

      // Without an approvalResolver, reading .env must fail closed with PERMISSION_DENIED
      const blockedRuntime = new AgentRuntime(makeProvider(), { registry });
      const blockedEvents: AgentEvent[] = [];
      for await (const ev of blockedRuntime.run({ message: "read env", cwd: tmpDir })) {
        blockedEvents.push(ev);
      }

      const approvalReq = blockedEvents.find((e) => e.type === "approval_required");
      expect(approvalReq).toBeDefined();
      const blockedToolRes = blockedEvents.find((e) => e.type === "tool_result");
      expect(blockedToolRes?.type).toBe("tool_result");
      if (blockedToolRes?.type === "tool_result") {
        expect(blockedToolRes.result.success).toBe(false);
        expect(blockedToolRes.result.error?.code).toBe("PERMISSION_DENIED");
      }

      // With explicit approval, reading .env succeeds
      const approvedRuntime = new AgentRuntime(makeProvider(), {
        registry,
        approvalResolver: {
          async resolve() {
            return { approved: true };
          }
        }
      });
      const approvedEvents: AgentEvent[] = [];
      for await (const ev of approvedRuntime.run({ message: "read env", cwd: tmpDir })) {
        approvedEvents.push(ev);
      }
      const approvedToolRes = approvedEvents.find((e) => e.type === "tool_result");
      if (approvedToolRes?.type === "tool_result") {
        expect(approvedToolRes.result.success).toBe(true);
      }
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  it("does not count read-only git or policy-rejected commands toward verificationAttempts", async () => {
    const provider = new MockToolModelProvider();
    const mockExecutor = new MockCommandExecutor();
    mockExecutor.defaultResult = { stdout: "", stderr: "fatal: bad object", exitCode: 1 };

    const registry = new DefaultToolRegistry();
    registry.register(new ExecuteCommandTool(mockExecutor));

    let turn = 0;
    provider.generateFn = async function* () {
      turn++;
      if (turn === 1) {
        yield { type: "tool_call", call: { id: "g1", name: "execute_command", arguments: { command: "git show badref1" } } };
      } else if (turn === 2) {
        yield { type: "tool_call", call: { id: "g2", name: "execute_command", arguments: { command: "git show badref2" } } };
      } else if (turn === 3) {
        yield { type: "tool_call", call: { id: "g3", name: "execute_command", arguments: { command: "git log | head" } } };
      } else if (turn === 4) {
        yield { type: "tool_call", call: { id: "g4", name: "execute_command", arguments: { command: "git show badref3" } } };
      } else {
        yield { type: "text_delta", content: "Inspected git history cleanly." };
      }
      yield { type: "completed" };
    };

    const runtime = new AgentRuntime(provider, {
      registry,
      approvalResolver: new AutoApproveResolver(),
      maxVerificationAttempts: 2
    });

    const events: AgentEvent[] = [];
    for await (const ev of runtime.run({ message: "Check git log", cwd: process.cwd() })) {
      events.push(ev);
    }

    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(events.some((e) => e.type === "done")).toBe(true);
    expect(runtime.getState().verificationAttempts).toBe(0);
    expect(runtime.getState().status).not.toBe("cancelled");
  });

  it("halts remaining batched tools cleanly and forces a tool-free final answer when maxVerificationAttempts is hit", async () => {
    const provider = new MockToolModelProvider();
    const mockExecutor = new MockCommandExecutor();
    mockExecutor.defaultResult = { stdout: "", stderr: "Test failed", exitCode: 1 };

    const registry = new DefaultToolRegistry();
    registry.register(new ExecuteCommandTool(mockExecutor));
    registry.register(new MockEchoTool());

    const requests: ModelRequest[] = [];
    let turn = 0;
    provider.generateFn = async function* (req: ModelRequest) {
      turn++;
      requests.push(req);
      if (turn === 1) {
        yield { type: "tool_call", call: { id: "t1", name: "execute_command", arguments: { command: "npm test" } } };
      } else if (turn === 2) {
        // Batches failing verification attempt #2 alongside a follow-up tool call
        yield { type: "tool_call", call: { id: "t2", name: "execute_command", arguments: { command: "npm test" } } };
        yield { type: "tool_call", call: { id: "e1", name: "echo", arguments: { message: "should-skip" } } };
      } else {
        yield { type: "text_delta", content: "Verification failed twice; stopping cleanly with details." };
      }
      yield { type: "completed" };
    };

    const runtime = new AgentRuntime(provider, {
      registry,
      approvalResolver: new AutoApproveResolver(),
      maxVerificationAttempts: 2
    });

    const events: AgentEvent[] = [];
    for await (const ev of runtime.run({ message: "Run npm test", cwd: process.cwd() })) {
      events.push(ev);
    }

    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(events.some((e) => e.type === "done")).toBe(true);
    expect(runtime.getState().status).not.toBe("cancelled");

    const skippedEcho = events.find(
      (e) => e.type === "tool_result" && e.callId === "e1"
    );
    expect(skippedEcho?.type).toBe("tool_result");
    if (skippedEcho?.type === "tool_result") {
      expect(skippedEcho.result.success).toBe(false);
      expect(skippedEcho.result.error?.code).toBe("EXECUTION_HALTED");
    }

    // Final synthesis turn must have tools stripped (undefined)
    expect(requests).toHaveLength(3);
    expect(requests[2].tools).toBeUndefined();
    const textOutput = events
      .filter((e): e is Extract<AgentEvent, { type: "text" }> => e.type === "text")
      .map((e) => e.content)
      .join("");
    expect(textOutput).toContain("Verification failed twice");
  });

  it("forces a tool-free final synthesis turn when maxTurns is reached instead of exiting silently", async () => {
    const provider = new MockToolModelProvider();
    const registry = new DefaultToolRegistry();
    registry.register(new MockEchoTool());

    const requests: ModelRequest[] = [];
    let turn = 0;
    provider.generateFn = async function* (req: ModelRequest) {
      turn++;
      requests.push(req);
      if (turn <= 2) {
        yield {
          type: "tool_call",
          call: { id: `c-${turn}`, name: "echo", arguments: { message: `step-${turn}` } }
        };
      } else {
        yield {
          type: "text_delta",
          content: "Synthesized partial findings after turn limit."
        };
      }
      yield { type: "completed" };
    };

    const runtime = new AgentRuntime(provider, {
      registry,
      maxTurns: 2
    });

    const events: AgentEvent[] = [];
    for await (const ev of runtime.run({ message: "Keep checking", cwd: process.cwd() })) {
      events.push(ev);
    }

    expect(requests).toHaveLength(3);
    expect(requests[2].tools).toBeUndefined();
    expect(requests[2].messages[requests[2].messages.length - 1].content).toContain(
      "Maximum turn limit (2) reached"
    );
    expect(events.some((e) => e.type === "done")).toBe(true);
    const summaryEv = events.find((e) => e.type === "task_summary");
    expect(summaryEv?.type).toBe("task_summary");
    if (summaryEv?.type === "task_summary") {
      expect(summaryEv.summary.status).toBe("blocked");
    }
  });

  it("nudges once when a reasoning model emits only <think> blocks with no visible text or tools", async () => {
    const provider = new MockToolModelProvider();
    const registry = new DefaultToolRegistry();

    let turn = 0;
    provider.generateFn = async function* () {
      turn++;
      if (turn === 1) {
        yield { type: "text_delta", content: "<think>thinking privately</think>" };
      } else {
        yield { type: "text_delta", content: "Visible answer after nudge." };
      }
      yield { type: "completed" };
    };

    const runtime = new AgentRuntime(provider, { registry });
    const events: AgentEvent[] = [];
    for await (const ev of runtime.run({ message: "Explain", cwd: process.cwd() })) {
      events.push(ev);
    }

    expect(turn).toBe(2);
    const textOutput = events
      .filter((e): e is Extract<AgentEvent, { type: "text" }> => e.type === "text")
      .map((e) => e.content)
      .join("");
    expect(textOutput).toContain("Visible answer after nudge.");
  });

  it("memoizes duplicate in-context read calls across turns and stops non-consecutive alternating loops", async () => {
    let diskReadCount = 0;
    const registry = new DefaultToolRegistry();
    registry.register({
      name: "read_file",
      description: "Read file",
      permissionCategory: "read",
      inputSchema: { type: "object", properties: { path: { type: "string" }, startLine: { type: "number" } } },
      execute: async (args: unknown) => {
        diskReadCount++;
        return { success: true, output: { path: (args as { path?: string }).path, content: "const x = 1;" } };
      }
    });

    const provider = new MockToolModelProvider();
    let turn = 0;
    provider.generateFn = async function* () {
      turn++;
      if (turn === 1) {
        yield { type: "tool_call", call: { id: "r1", name: "read_file", arguments: { path: "a.ts", startLine: 1 } } };
      } else if (turn === 2) {
        yield { type: "tool_call", call: { id: "r2", name: "read_file", arguments: { path: "b.ts" } } };
      } else if (turn === 3) {
        // Non-consecutive repeat of a.ts with reversed key order -> in-context cache hit (no disk read)
        yield { type: "tool_call", call: { id: "r3", name: "read_file", arguments: { startLine: 1, path: "a.ts" } } };
      } else if (turn === 4) {
        // 3rd call exceeds maxIdenticalToolCalls=2 -> REPEATED_CALL_LOOP
        yield { type: "tool_call", call: { id: "r4", name: "read_file", arguments: { path: "a.ts", startLine: 1 } } };
      } else {
        yield { type: "text_delta", content: "Stopped repeating reads." };
      }
      yield { type: "completed" };
    };

    const runtime = new AgentRuntime(provider, { registry, maxIdenticalToolCalls: 2 });
    const events: AgentEvent[] = [];
    for await (const ev of runtime.run({ message: "Inspect a.ts and b.ts", cwd: process.cwd() })) {
      events.push(ev);
    }

    // Only 2 actual disk reads (a.ts once, b.ts once) despite 4 read_file calls
    expect(diskReadCount).toBe(2);

    const r3 = events.find((e) => e.type === "tool_result" && e.callId === "r3");
    expect(r3?.type).toBe("tool_result");
    if (r3?.type === "tool_result") {
      expect(r3.result.success).toBe(true);
      expect((r3.result.output as { cached?: boolean }).cached).toBe(true);
    }

    const r4 = events.find((e) => e.type === "tool_result" && e.callId === "r4");
    expect(r4?.type).toBe("tool_result");
    if (r4?.type === "tool_result") {
      expect(r4.result.success).toBe(false);
      expect(r4.result.error?.code).toBe("REPEATED_CALL_LOOP");
    }
  });

  it("caps git_inspect tasks to the adaptive 12-turn budget instead of running 50 turns", async () => {
    const registry = new DefaultToolRegistry();
    registry.register(new MockEchoTool());

    const provider = new MockToolModelProvider();
    const requests: ModelRequest[] = [];
    let turn = 0;
    provider.generateFn = async function* (req: ModelRequest) {
      turn++;
      requests.push(req);
      if (turn <= 12) {
        yield {
          type: "tool_call",
          call: { id: `git-turn-${turn}`, name: "echo", arguments: { message: `step-${turn}` } }
        };
      } else {
        yield { type: "text_delta", content: "Synthesized git answer at turn cap." };
      }
      yield { type: "completed" };
    };

    const runtime = new AgentRuntime(provider, { registry });
    const events: AgentEvent[] = [];
    for await (const ev of runtime.run({
      message: "Check git log and tell me what commit has problem.",
      cwd: process.cwd()
    })) {
      events.push(ev);
    }

    // 12 tool turns + 1 forced tool-free final synthesis turn = 13 total requests (not 50)
    expect(requests).toHaveLength(13);
    expect(requests[12].tools).toBeUndefined();
    expect(events.some((e) => e.type === "done")).toBe(true);
  });

  it("sorts static built-in tools ahead of MCP tools and passes systemPrefixSplit + low reasoningEffort on git_inspect", async () => {
    const registry = new DefaultToolRegistry();
    registry.register({
      name: "mcp_custom_lookup",
      description: "MCP",
      inputSchema: { type: "object" },
      execute: async () => ({ success: true })
    });
    registry.register(new MockEchoTool());
    registry.register(new ReadFileTool());

    const captured: ModelRequest[] = [];
    const provider = new MockToolModelProvider();
    provider.generateFn = async function* (req: ModelRequest) {
      captured.push(req);
      yield { type: "text_delta", content: "Answer" };
      yield { type: "completed" };
    };

    const runtime = new AgentRuntime(provider, { registry });
    for await (const ev of runtime.run({
      message: "Check git log and tell me what commit has problem.",
      cwd: process.cwd()
    })) {
      void ev;
    }

    expect(captured).toHaveLength(1);
    expect(captured[0].tools?.map((t) => t.name)).toEqual([
      "echo",
      "read_file",
      "mcp_custom_lookup"
    ]);
    expect(captured[0].systemPrefixSplit?.staticPrefix).toContain("FeCode");
    expect(captured[0].systemPrefixSplit?.dynamicSuffix).toContain("Execution Strategy Guidance");
    expect(captured[0].reasoningEffort).toBe("low");
  });

  it("allows repeated manage_task status/wait polling beyond maxIdenticalToolCalls while still guarding mutating actions", async () => {
    let statusPolls = 0;
    const registry = new DefaultToolRegistry();
    registry.register({
      name: "manage_task",
      description: "Manage tasks",
      permissionCategory: "execute",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string" },
          taskId: { type: "string" }
        },
        required: ["action"]
      },
      execute: async (args: unknown) => {
        const typed = (args || {}) as { action?: string; taskId?: string };
        if (typed.action === "status") {
          statusPolls++;
          const completed = statusPolls >= 5;
          return {
            success: true,
            output: {
              completed,
              task: { id: typed.taskId, status: completed ? "exited" : "running" }
            }
          };
        }
        return { success: true, output: { action: typed.action } };
      }
    });

    const provider = new MockToolModelProvider();
    let turn = 0;
    provider.generateFn = async function* () {
      turn++;
      if (turn <= 5) {
        yield {
          type: "tool_call",
          call: {
            id: `poll-${turn}`,
            name: "manage_task",
            arguments: { action: "status", taskId: "task-1" }
          }
        };
      } else if (turn <= 8) {
        // 3rd identical kill exceeds maxIdenticalToolCalls=2
        yield {
          type: "tool_call",
          call: {
            id: `kill-${turn}`,
            name: "manage_task",
            arguments: { action: "kill", taskId: "task-1" }
          }
        };
      } else {
        yield { type: "text_delta", content: "Finished polling task." };
      }
      yield { type: "completed" };
    };

    const runtime = new AgentRuntime(provider, {
      registry,
      approvalResolver: new AutoApproveResolver(),
      maxIdenticalToolCalls: 2
    });

    const events: AgentEvent[] = [];
    for await (const ev of runtime.run({ message: "Poll background task", cwd: process.cwd() })) {
      events.push(ev);
    }

    expect(statusPolls).toBe(5);
    for (let i = 1; i <= 5; i++) {
      const pollEv = events.find((e) => e.type === "tool_result" && e.callId === `poll-${i}`);
      expect(pollEv?.type).toBe("tool_result");
      if (pollEv?.type === "tool_result") {
        expect(pollEv.result.success).toBe(true);
      }
    }

    const blockedKill = events.find((e) => e.type === "tool_result" && e.callId === "kill-8");
    expect(blockedKill?.type).toBe("tool_result");
    if (blockedKill?.type === "tool_result") {
      expect(blockedKill.result.success).toBe(false);
      expect(blockedKill.result.error?.code).toBe("REPEATED_CALL_LOOP");
    }
  });

  it("provides expanded turn budgets for multi-step verify/implement runs and default verification attempts above 3", async () => {
    const registry = new DefaultToolRegistry();
    registry.register(new MockEchoTool());

    // 1. Direct implement task (no planning required) should run past 30 turns (up to 50)
    const implProvider = new MockToolModelProvider();
    let implTurn = 0;
    implProvider.generateFn = async function* () {
      implTurn++;
      if (implTurn <= 35) {
        yield {
          type: "tool_call",
          call: { id: `impl-${implTurn}`, name: "echo", arguments: { message: `step-${implTurn}` } }
        };
      } else {
        yield { type: "text_delta", content: "Implemented and verified in 35 turns." };
      }
      yield { type: "completed" };
    };

    const implRuntime = new AgentRuntime(implProvider, { registry });
    const implEvents: AgentEvent[] = [];
    for await (const ev of implRuntime.run({
      message: "Create src/App.tsx",
      cwd: process.cwd()
    })) {
      implEvents.push(ev);
    }
    expect(implTurn).toBe(36);
    expect(implEvents.some((e) => e.type === "done")).toBe(true);

    // 2. Verify task should run past 20 turns (up to 40)
    const verifyProvider = new MockToolModelProvider();
    let verifyTurn = 0;
    verifyProvider.generateFn = async function* () {
      verifyTurn++;
      if (verifyTurn <= 25) {
        yield {
          type: "tool_call",
          call: { id: `v-${verifyTurn}`, name: "echo", arguments: { message: `check-${verifyTurn}` } }
        };
      } else {
        yield { type: "text_delta", content: "Completed 25 verification steps." };
      }
      yield { type: "completed" };
    };

    const verifyRuntime = new AgentRuntime(verifyProvider, { registry });
    const verifyEvents: AgentEvent[] = [];
    for await (const ev of verifyRuntime.run({
      message: "Run tests and verify build",
      cwd: process.cwd()
    })) {
      verifyEvents.push(ev);
    }
    expect(verifyTurn).toBe(26);
    expect(verifyEvents.some((e) => e.type === "done")).toBe(true);

    // 3. Default maxVerificationAttempts allows at least 5 verification retries (halts on 6th)
    const mockExecutor = new MockCommandExecutor();
    mockExecutor.defaultResult = { stdout: "", stderr: "Failed", exitCode: 1 };
    const verifyCapRegistry = new DefaultToolRegistry();
    verifyCapRegistry.register(new ExecuteCommandTool(mockExecutor));

    const capProvider = new MockToolModelProvider();
    let capTurn = 0;
    capProvider.generateFn = async function* (req: ModelRequest) {
      capTurn++;
      if (capTurn <= 6 && req.tools && req.tools.length > 0) {
        yield {
          type: "tool_call",
          call: {
            id: `cmd-${capTurn}`,
            name: "execute_command",
            arguments: { command: `npm test -- --run check-${capTurn}` }
          }
        };
      } else {
        yield { type: "text_delta", content: "Halted after 6 attempts." };
      }
      yield { type: "completed" };
    };

    const capRuntime = new AgentRuntime(capProvider, {
      registry: verifyCapRegistry,
      approvalResolver: new AutoApproveResolver()
    });
    const capEvents: AgentEvent[] = [];
    for await (const ev of capRuntime.run({
      message: "Run verification suite",
      cwd: process.cwd()
    })) {
      capEvents.push(ev);
    }
    expect(capRuntime.getState().verificationAttempts).toBe(6);
    expect(capEvents.some((e) => e.type === "done")).toBe(true);
  });
});

