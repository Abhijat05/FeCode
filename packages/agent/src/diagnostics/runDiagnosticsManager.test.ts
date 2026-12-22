import { describe, it, expect } from "vitest";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { DefaultRunDiagnosticsManager } from "./runDiagnosticsManager.js";
import { formatRunDiagnostics } from "./formatter.js";
import { AgentRuntime } from "../runtime.js";
import { DefaultRunHistoryStore } from "../history/runHistoryStore.js";
import type { ModelEvent, ModelProvider } from "@fecode/models";

describe("DefaultRunDiagnosticsManager — Phase 5M", () => {
  it("tracks a full run record lifecycle with timing and metadata", () => {
    const manager = new DefaultRunDiagnosticsManager();
    const runId = "run-test-1";

    manager.startRun({
      runId,
      cwd: "/workspace/project",
      userRequest: "Fix auth bugs with token sk-abcdef1234567890abcdef12345",
      riskLevel: "normal",
      riskReasons: ["1 file modified"],
      requiresCheckpoint: false,
      maxVerificationAttempts: 3
    });

    manager.recordSkills(runId, ["typescript", "security"]);
    manager.recordStateChange(runId, {
      timestamp: Date.now(),
      from: "idle",
      to: "planning",
      reason: "Started"
    });
    manager.recordStateChange(runId, {
      timestamp: Date.now(),
      from: "planning",
      to: "executing",
      reason: "Executing tools"
    });

    manager.recordToolStart(runId, "read_file", "call-1", "src/auth.ts");
    manager.recordToolComplete(runId, "call-1", true);

    manager.recordToolStart(runId, "edit_file", "call-2", "src/auth.ts");
    manager.recordFileChange(runId, "src/auth.ts", "modified");
    manager.recordToolComplete(runId, "call-2", true);

    manager.recordStateChange(runId, {
      timestamp: Date.now(),
      from: "executing",
      to: "verifying",
      reason: "Running test"
    });

    manager.recordVerificationStart(runId, "npm test", 1);
    manager.recordVerificationComplete(runId, "npm test", 1, true, 0, false);

    manager.recordStateChange(runId, {
      timestamp: Date.now(),
      from: "verifying",
      to: "completed",
      reason: "Completed"
    });

    const summary = manager.completeRun(runId, "completed");
    expect(summary).toBeDefined();
    expect(summary?.runId).toBe(runId);
    expect(summary?.finalStatus).toBe("completed");
    expect(summary?.activeSkills).toEqual(["typescript", "security"]);
    expect(summary?.files.modified).toEqual(["src/auth.ts"]);
    expect(summary?.tools.length).toBe(2);
    expect(summary?.tools[0].toolName).toBe("read_file");
    expect(summary?.tools[0].durationMs).toBeGreaterThanOrEqual(0);
    expect(summary?.commands.length).toBe(1);
    expect(summary?.commands[0].succeeded).toBe(true);
    expect(summary?.durationMs).toBeGreaterThanOrEqual(0);

    // Security: ensure API key in request is redacted
    expect(summary?.userRequestSummary).not.toContain("sk-abcdef1234567890abcdef12345");
    expect(summary?.userRequestSummary).toContain("[REDACTED_API_KEY]");
  });

  it("returns defensive copies preventing external mutation of internal state", () => {
    const manager = new DefaultRunDiagnosticsManager();
    const runId = "run-defensive";

    manager.startRun({
      runId,
      cwd: "/workspace",
      userRequest: "Test request"
    });

    const summary1 = manager.getRunSummary(runId);
    expect(summary1).toBeDefined();
    if (summary1) {
      summary1.activeSkills.push("hacked-skill");
      summary1.files.modified.push("hacked-file.ts");
    }

    const summary2 = manager.getRunSummary(runId);
    expect(summary2?.activeSkills).toEqual([]);
    expect(summary2?.files.modified).toEqual([]);
  });

  it("safely handles unknown run IDs without throwing", () => {
    const manager = new DefaultRunDiagnosticsManager();
    expect(manager.getRunSummary("unknown-run-id")).toBeUndefined();
    expect(manager.getRunEvents("unknown-run-id")).toBeUndefined();
    expect(manager.getLatestRunSummary()).toBeUndefined();
    expect(manager.listRuns()).toEqual([]);
  });

  it("enforces bounded memory retention by evicting oldest runs", () => {
    const manager = new DefaultRunDiagnosticsManager({ maxRetainedRuns: 3 });

    manager.startRun({ runId: "run-1", cwd: "/w", userRequest: "Task 1" });
    manager.startRun({ runId: "run-2", cwd: "/w", userRequest: "Task 2" });
    manager.startRun({ runId: "run-3", cwd: "/w", userRequest: "Task 3" });
    manager.startRun({ runId: "run-4", cwd: "/w", userRequest: "Task 4" });

    const runs = manager.listRuns();
    expect(runs.length).toBe(3);
    expect(runs.map((r) => r.runId)).toEqual(["run-2", "run-3", "run-4"]);
    expect(manager.getRunSummary("run-1")).toBeUndefined();
  });

  it("records and sanitizes provider fallback events in run summary", () => {
    const manager = new DefaultRunDiagnosticsManager();
    const runId = "fallback-run-1";
    manager.startRun({ runId, cwd: "/w", userRequest: "Task needing fallback" });

    manager.recordFallbackDecision(runId, {
      fromProvider: "gemini",
      toProvider: "openai",
      reason: "Gemini quota reached (429) using key sk-abcdef1234567890abcdef12",
      category: "quota_exhaustion",
      attempt: 1,
      maxAttempts: 2,
      timestamp: 123456789
    });

    const summary = manager.getRunSummary(runId);
    expect(summary?.fallbackCount).toBe(1);
    expect(summary?.lastUsedProvider).toBe("openai");
    expect(summary?.fallbackEvents?.[0].fromProvider).toBe("gemini");
    expect(summary?.fallbackEvents?.[0].toProvider).toBe("openai");
    expect(summary?.fallbackEvents?.[0].reason).not.toContain("sk-abcdef1234567890abcdef12");
    expect(summary?.fallbackEvents?.[0].reason).toContain("[REDACTED_API_KEY]");
  });

  it("captures model request TTFT, duration, retry count, and cached/reasoning tokens through runtime & history", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "fecode-5al-diag-"));
    try {
      const diagnosticsManager = new DefaultRunDiagnosticsManager();
      const historyStore = new DefaultRunHistoryStore({ storageDir: tmpDir });
      const mockProvider: ModelProvider & { getLastRetryCount(): number } = {
        id: "gemini",
        model: "gemini-2.5-flash",
        capabilities: {
          streaming: true,
          toolCalling: true,
          vision: true,
          maxContextTokens: 1048576
        },
        getLastRetryCount() {
          return 1;
        },
        async *generate(): AsyncIterable<ModelEvent> {
          await new Promise((r) => setTimeout(r, 10));
          yield { type: "text_delta", content: "Hello telemetry" };
          yield {
            type: "completed",
            usage: {
              inputTokens: 120,
              outputTokens: 30,
              totalTokens: 150,
              cachedTokens: 80,
              reasoningTokens: 12
            }
          };
        }
      };

      const runtime = new AgentRuntime(mockProvider, {
        diagnosticsManager,
        historyStore
      });

      for await (const _ev of runtime.run({ message: "Test telemetry", cwd: process.cwd() })) {
        // consume
      }

      const summary = runtime.getRunSummary();
      expect(summary?.providerId).toBe("gemini");
      expect(summary?.modelName).toBe("gemini-2.5-flash");
      expect(summary?.totalModelRequests).toBe(1);
      expect(summary?.totalModelRetries).toBe(1);
      expect(summary?.averageTtftMs).toBeGreaterThanOrEqual(5);
      expect(summary?.averageModelDurationMs).toBeGreaterThanOrEqual(summary?.averageTtftMs ?? 0);
      expect(summary?.tokenUsage).toEqual({
        inputTokens: 120,
        outputTokens: 30,
        totalTokens: 150,
        cachedTokens: 80,
        reasoningTokens: 12
      });
      expect(summary?.modelRequests?.[0].status).toBe("completed");
      expect(summary?.modelRequests?.[0].ttftMs).toBeGreaterThanOrEqual(5);

      const formatted = formatRunDiagnostics(summary!);
      expect(formatted).toContain("Provider: gemini (gemini-2.5-flash)");
      expect(formatted).toContain("Model Telemetry:");
      expect(formatted).toContain("cached=80");
      expect(formatted).toContain("reasoning=12");

      const persisted = await historyStore.listRuns();
      expect(persisted.length).toBe(1);
      expect(persisted[0].tokenUsage).toEqual(summary?.tokenUsage);
      expect(persisted[0].totalModelRequests).toBe(1);
      expect(persisted[0].totalModelRetries).toBe(1);
      expect(persisted[0].providerId).toBe("gemini");
      expect(persisted[0].modelName).toBe("gemini-2.5-flash");
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("redacts secrets from failureReason, cancellationReason, riskReasons, and events", () => {
    const manager = new DefaultRunDiagnosticsManager();
    manager.startRun({
      runId: "run-diag-redact",
      cwd: "/repo",
      userRequest: "Deploy",
      riskReasons: ["Found sk_live_1234567890abcdef and https://admin:pw@internal.local/v1"]
    });
    manager.recordEvent("run-diag-redact", {
      type: "text",
      content: "Failed with nvapi-secretkey123456 and ?key=secretval"
    });
    const summary = manager.completeRun(
      "run-diag-redact",
      "failed",
      "Error using SARVAM_API_KEY=sk_sarvam_abcdef1234567890"
    );

    expect(summary?.riskReasons[0]).not.toContain("sk_live_1234567890abcdef");
    expect(summary?.riskReasons[0]).not.toContain("admin:pw");
    expect(summary?.failureReason).not.toContain("sk_sarvam_abcdef1234567890");
    const events = manager.getRunEvents("run-diag-redact");
    expect(JSON.stringify(events)).not.toContain("nvapi-secretkey123456");
    expect(JSON.stringify(events)).not.toContain("secretval");
  });
});
