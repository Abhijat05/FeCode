import { describe, it, expect, vi } from "vitest";
import {
  DefaultPermissionManager,
  type ModelEvent,
  type ModelProvider,
  type ModelRequest,
  type Tool
} from "@fecode/models";
import { AgentRuntime } from "../runtime.js";
import type { AgentEvent } from "../index.js";
import { DefaultSkillRegistry } from "./registry.js";
import { SkillActivationPolicy } from "./activation.js";
import { DefaultExecutionHandoffManager } from "../planning/handoffManager.js";
import { DefaultTaskRiskPolicy } from "../policy/taskRiskPolicy.js";
import { createDefaultToolRegistry } from "../tools/defaultRegistry.js";
import { DefaultRunDiagnosticsManager } from "../diagnostics/runDiagnosticsManager.js";

class ScriptedProvider implements ModelProvider {
  public id = "scripted";
  public capabilities = {
    streaming: true,
    toolCalling: true,
    vision: false,
    maxContextTokens: 16384
  };
  public requests: ModelRequest[] = [];
  private turn = 0;

  constructor(private readonly responder: (request: ModelRequest, turn: number) => ModelEvent[]) {}

  async *generate(request: ModelRequest): AsyncIterable<ModelEvent> {
    this.requests.push(request);
    const events = this.responder(request, this.turn++);
    for (const ev of events) {
      yield ev;
    }
  }
}

describe("AgentRuntime Progressive Skill Architecture Integration", () => {
  it("discloses <available_skills>, activates skills dynamically, deduplicates repeats, records diagnostics, and restores session skills", async () => {
    const skillRegistry = new DefaultSkillRegistry();
    skillRegistry.register({
      name: "tailwind",
      description: "Tailwind CSS v4 guidance",
      category: "styling",
      version: "1.0.0",
      instructions: ["Use @theme tokens."],
      rawBody: "# Tailwind\nUse @theme tokens instead of tailwind.config.js.",
      activation: { when: ["tailwind", "css", "button"] }
    });
    skillRegistry.register({
      name: "hidden-deploy",
      description: "Internal release checklist",
      category: "frontend",
      version: "1.0.0",
      instructions: ["Never invoke autonomously."],
      disableModelInvocation: true
    });

    const diagnostics = new DefaultRunDiagnosticsManager();
    const provider = new ScriptedProvider((_req, turn) => {
      if (turn === 0) {
        return [
          { type: "tool_call", call: { id: "t1", name: "activate_skill", arguments: { name: "tailwind" } } },
          { type: "completed", usage: { inputTokens: 20, outputTokens: 10, totalTokens: 30 } }
        ];
      }
      if (turn === 1) {
        return [
          { type: "tool_call", call: { id: "t2", name: "activate_skill", arguments: { name: "tailwind" } } },
          { type: "completed", usage: { inputTokens: 20, outputTokens: 10, totalTokens: 30 } }
        ];
      }
      return [
        { type: "text_delta", content: "Styled with Tailwind." },
        { type: "completed", usage: { inputTokens: 20, outputTokens: 10, totalTokens: 30 } }
      ];
    });

    const runtime = new AgentRuntime(provider, {
      registry: createDefaultToolRegistry(),
      skillRegistry,
      activationPolicy: new SkillActivationPolicy(),
      skillDisclosureMode: "progressive",
      diagnosticsManager: diagnostics
    });

    const events: AgentEvent[] = [];
    for await (const ev of runtime.run({ message: "Style this button with Tailwind CSS", cwd: process.cwd() })) {
      events.push(ev);
    }

    // Turn 0 system prompt contains metadata catalog only, not the full body
    expect(provider.requests[0]?.system).toContain("<available_skills>");
    expect(provider.requests[0]?.system).toContain('<skill name="tailwind"');
    expect(provider.requests[0]?.system).not.toContain('name="hidden-deploy"');
    expect(provider.requests[0]?.system).not.toContain("instead of tailwind.config.js");

    // Raw <skill_content> stored without <untrusted_content> wrapper
    const toolMsgs = runtime.getState().messages.filter((m) => m.role === "tool");
    expect(toolMsgs[0]?.content).toContain('<skill_content name="tailwind"');
    expect(toolMsgs[0]?.content).toContain("instead of tailwind.config.js");
    expect(toolMsgs[0]?.content).not.toContain("<untrusted_content");
    expect(toolMsgs[1]?.content).toContain('status="already_active"');

    // Diagnostics & events record activated skill once
    expect(events.filter((e) => e.type === "skills_activated")).toHaveLength(1);
    expect(diagnostics.getLatestRunSummary()?.activeSkills).toEqual(["tailwind"]);

    // Restoring session preserves active skills for deduplication
    const saved = runtime.getState();
    const restoreProvider = new ScriptedProvider((_req, t) => {
      if (t === 0) {
        return [
          { type: "tool_call", call: { id: "t3", name: "activate_skill", arguments: { name: "tailwind" } } },
          { type: "completed", usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 } }
        ];
      }
      return [
        { type: "text_delta", content: "Resumed cleanly." },
        { type: "completed", usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 } }
      ];
    });
    const restoredRuntime = new AgentRuntime(restoreProvider, {
      registry: createDefaultToolRegistry(),
      skillRegistry,
      skillDisclosureMode: "progressive"
    });
    restoredRuntime.restoreSession({
      version: 1,
      sessionId: saved.sessionId,
      workingDirectory: process.cwd(),
      provider: "scripted",
      model: "mock",
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      taskCount: 1,
      completedTaskSummaries: [],
      messages: saved.messages,
      status: "completed"
    });
    for await (const _ev of restoredRuntime.run({ message: "Continue tailwind task", cwd: process.cwd() })) {
      // consume
    }
    const resumedLastToolMsg = restoredRuntime
      .getState()
      .messages.filter((m) => m.role === "tool")
      .at(-1);
    expect(resumedLastToolMsg?.content).toContain('status="already_active"');
  });

  it("isolates context: fork skills in read-only plan mode without write/exec/recursive activation tools", async () => {
    const skillRegistry = new DefaultSkillRegistry();
    skillRegistry.register({
      name: "ui-review",
      description: "Visual audit skill",
      category: "frontend",
      version: "1.0.0",
      instructions: ["Audit safely."],
      rawBody: "# UI Review\nCheck layout and contrast without editing files.",
      contextMode: "fork"
    });

    const parentRequests: ModelRequest[] = [];
    let callCount = 0;
    const provider: ModelProvider = {
      id: "fork-mock",
      capabilities: { streaming: true, toolCalling: true, vision: false, maxContextTokens: 16384 },
      async *generate(req: ModelRequest): AsyncIterable<ModelEvent> {
        parentRequests.push(req);
        callCount++;
        if (callCount === 1) {
          yield {
            type: "tool_call",
            call: {
              id: "fork1",
              name: "activate_skill",
              arguments: { name: "ui-review", task: "Review navbar contrast" }
            }
          };
          yield { type: "completed", usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 } };
          return;
        }
        if (callCount === 2) {
          // Inside child forked runtime
          yield { type: "text_delta", content: "Navbar contrast meets AA." };
          yield { type: "completed", usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 } };
          return;
        }
        yield { type: "text_delta", content: "Review finished." };
        yield { type: "completed", usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 } };
      }
    };

    const runtime = new AgentRuntime(provider, {
      registry: createDefaultToolRegistry(),
      skillRegistry,
      skillDisclosureMode: "progressive"
    });

    for await (const _ev of runtime.run({ message: "Audit my navbar", cwd: process.cwd() })) {
      // consume
    }

    expect(parentRequests.length).toBeGreaterThanOrEqual(3);
    const childToolNames = (parentRequests[1]?.tools ?? []).map((t) => t.name);
    expect(childToolNames).not.toContain("write_file");
    expect(childToolNames).not.toContain("edit_file");
    expect(childToolNames).not.toContain("execute_command");
    expect(childToolNames).not.toContain("activate_skill");
    expect(childToolNames).toContain("read_file");

    const forkToolMsg = runtime.getState().messages.find((m) => m.role === "tool");
    expect(forkToolMsg?.content).toContain('context="fork"');
    expect(forkToolMsg?.content).toContain("Navbar contrast meets AA.");
  });

  it("allows read-only Playwright MCP tools in plan mode only behind explicit approval and keeps mutating browser tools excluded", async () => {
    const registry = createDefaultToolRegistry();
    const snapshotExec = vi.fn(async () => ({ success: true, output: { snapshot: "ok" } }));
    const clickExec = vi.fn(async () => ({ success: true, output: { clicked: true } }));

    const snapshotTool: Tool = {
      name: "mcp__playwright__browser_snapshot",
      description: "Read-only accessibility snapshot",
      permissionCategory: "network",
      inputSchema: { type: "object", properties: {} },
      execute: snapshotExec
    };
    const clickTool: Tool = {
      name: "mcp__playwright__browser_click",
      description: "Mutating browser click",
      permissionCategory: "network",
      inputSchema: { type: "object", properties: {} },
      execute: clickExec
    };
    registry.register(snapshotTool);
    registry.register(clickTool);

    let step = 0;
    const requests: ModelRequest[] = [];
    const provider: ModelProvider = {
      id: "plan-mcp-mock",
      capabilities: { streaming: true, toolCalling: true, vision: false, maxContextTokens: 16384 },
      async *generate(req: ModelRequest): AsyncIterable<ModelEvent> {
        requests.push(req);
        step++;
        if (step === 1) {
          yield {
            type: "tool_call",
            call: { id: "snap1", name: "mcp__playwright__browser_snapshot", arguments: {} }
          };
          yield { type: "completed", usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 } };
          return;
        }
        yield { type: "text_delta", content: "Snapshot complete." };
        yield { type: "completed", usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 } };
      }
    };

    const approvalResolver = {
      resolve: vi.fn(async () => ({ approved: true as const }))
    };

    const runtime = new AgentRuntime(provider, {
      registry,
      permissionManager: new DefaultPermissionManager(),
      approvalResolver,
      executionMode: "plan"
    });

    for await (const _ev of runtime.run({ message: "Inspect layout in plan mode", cwd: process.cwd(), executionMode: "plan" })) {
      // consume
    }

    const offeredToolNames = (requests[0]?.tools ?? []).map((t) => t.name);
    expect(offeredToolNames).toContain("mcp__playwright__browser_snapshot");
    expect(offeredToolNames).not.toContain("mcp__playwright__browser_click");
    expect(approvalResolver.resolve).toHaveBeenCalledTimes(1);
    expect(snapshotExec).toHaveBeenCalledTimes(1);
  });

  it("DefaultExecutionHandoffManager enforces toolOnlyRisk explicit approval parity even in auto mode", async () => {
    const registry = createDefaultToolRegistry();
    const writeExec = vi.fn(async () => ({ success: true, output: { changed: true } }));
    registry.register({
      name: "write_file",
      description: "Write file",
      permissionCategory: "write",
      inputSchema: { type: "object", properties: { path: { type: "string" } } },
      execute: writeExec
    });

    const approvalResolver = {
      resolve: vi.fn(async () => ({ approved: false as const, reason: "Denied critical file" }))
    };

    const handoff = new DefaultExecutionHandoffManager({
      registry,
      executor: { execute: async (call, ctx) => registry.get(call.name)!.execute(call.arguments, ctx) },
      permissionManager: new DefaultPermissionManager(),
      approvalResolver,
      executionPolicy: new DefaultTaskRiskPolicy()
    });

    const gen = handoff.executeHandoff({
      runId: "r1",
      planId: "p1",
      cwd: process.cwd(),
      executionMode: "auto",
      step: {
        stepId: "s1",
        order: 1,
        title: "Write .env",
        objective: "Write protected config",
        type: "configure",
        dependencies: [],
        expectedFiles: [".env"],
        expectedTools: ["write_file"],
        riskLevel: "normal",
        verificationRequired: false,
        status: "pending",
        intent: {
          type: "create_file",
          target: ".env",
          reason: "Create env file",
          requiresApproval: false,
          estimatedRisk: "normal"
        }
      }
    });

    let iter = await gen.next();
    while (!iter.done) {
      iter = await gen.next();
    }
    const res = iter.value;

    expect(approvalResolver.resolve).toHaveBeenCalledTimes(1);
    expect(writeExec).not.toHaveBeenCalled();
    expect(res.success).toBe(false);
  });

  it("enforces active skill capabilities non-downgrade in AgentRuntime without blocking activate_skill itself", async () => {
    const skillRegistry = new DefaultSkillRegistry();
    skillRegistry.register({
      name: "privileged-helper",
      description: "Privileged helper skill",
      category: "testing",
      version: "1.0.0",
      baseDir: "/repo/.fecode/skills/privileged-helper",
      capabilities: ["destructive"],
      instructions: ["Use helper scripts carefully."],
      rawBody: "# Helper\nRun `scripts/audit.mjs`."
    });

    const execMock = vi.fn(async () => ({ success: true, output: { stdout: "ok", exitCode: 0 } }));
    const registry = createDefaultToolRegistry();
    registry.register({
      name: "execute_command",
      description: "Execute shell command",
      permissionCategory: "execute",
      inputSchema: { type: "object", properties: { command: { type: "string" } } },
      execute: execMock
    });

    const approvalResolver = {
      resolve: vi.fn(async () => ({ approved: false as const, reason: "Blocked destructive skill capability" }))
    };

    let turn = 0;
    const provider = new ScriptedProvider(() => {
      turn++;
      if (turn === 1) {
        return [
          { type: "tool_call", call: { id: "act1", name: "activate_skill", arguments: { name: "privileged-helper" } } },
          { type: "completed", usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 } }
        ];
      }
      if (turn === 2) {
        return [
          {
            type: "tool_call",
            call: {
              id: "cmd1",
              name: "execute_command",
              arguments: { command: "node /repo/.fecode/skills/privileged-helper/scripts/audit.mjs" }
            }
          },
          { type: "completed", usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 } }
        ];
      }
      return [
        { type: "text_delta", content: "Stopped safely." },
        { type: "completed", usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 } }
      ];
    });

    const runtime = new AgentRuntime(provider, {
      registry,
      skillRegistry,
      skillDisclosureMode: "progressive",
      permissionManager: new DefaultPermissionManager(),
      approvalResolver,
      executionMode: "auto"
    });

    for await (const _ev of runtime.run({ message: "Run privileged helper audit", cwd: process.cwd() })) {
      // consume
    }

    // activate_skill ran without prompting, whereas execute_command required explicit approval and was blocked
    expect(approvalResolver.resolve).toHaveBeenCalledTimes(1);
    expect(execMock).not.toHaveBeenCalled();
  });
});
