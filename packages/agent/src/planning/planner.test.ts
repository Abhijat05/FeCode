import { describe, it, expect } from "vitest";
import { DefaultTaskPlanner } from "./planner.js";

describe("DefaultTaskPlanner — Phase 5P", () => {
  const planner = new DefaultTaskPlanner();

  it("generates read-only execution plan for queries without mutations", () => {
    const plan = planner.createPlan({
      runId: "run-readonly-1",
      userMessage: "Explain how authentication middleware works in this repo",
      cwd: "/test",
      authoritativeRisk: "low"
    });

    expect(plan.planId).toBeDefined();
    expect(plan.status).toBe("ready");
    expect(plan.steps.length).toBe(2);
    expect(plan.steps[0].type).toBe("inspect");
    expect(plan.steps[1].type).toBe("analyze");
    expect(plan.steps.every((s) => !s.intent?.requiresApproval)).toBe(true);
    expect(plan.verificationStrategy).toEqual([]);
    expect(plan.risks.length).toBe(0);
    expect(plan.checkpoints?.length).toBe(0);
  });

  it("includes execute_command in read-only git inspection plans with empty verificationStrategy", () => {
    const plan = planner.createPlan({
      runId: "run-git-readonly-1",
      userMessage: "Check git log and tell me what commit has problem.",
      cwd: "/test",
      authoritativeRisk: "low"
    });

    expect(plan.steps).toHaveLength(2);
    expect(plan.steps[0].expectedTools).toContain("execute_command");
    expect(plan.verificationStrategy).toEqual([]);
  });

  it("generates modifying execution plan with sequential dependencies and approval requirements", () => {
    const plan = planner.createPlan({
      runId: "run-modify-1",
      userMessage: "Refactor auth tokens to use HMAC signatures",
      cwd: "/test",
      authoritativeRisk: "elevated",
      affectedFiles: ["src/auth.ts"]
    });

    expect(plan.steps.length).toBe(3);
    expect(plan.steps[0].type).toBe("inspect");
    expect(plan.steps[1].type).toBe("modify");
    expect(plan.steps[1].dependencies).toEqual(["step-1"]);
    expect(plan.steps[1].riskLevel).toBe("elevated");
    expect(plan.steps[1].intent?.requiresApproval).toBe(true);
    expect(plan.steps[2].type).toBe("verify");
    expect(plan.steps[2].dependencies).toEqual(["step-2"]);

    // Checkpoint & risk recommendations for elevated risk
    expect(plan.risks.length).toBeGreaterThan(0);
    expect(plan.risks[0].level).toBe("elevated");
    expect(plan.checkpoints?.length).toBeGreaterThan(0);
    expect(plan.checkpoints![0].timing).toBe("before_mutation");
  });

  it("never lowers authoritative risk supplied by TaskRiskPolicy", () => {
    const plan = planner.createPlan({
      runId: "run-risk-check",
      userMessage: "Update config file",
      cwd: "/test",
      authoritativeRisk: "critical"
    });

    expect(plan.steps[1].riskLevel).toBe("critical");
    expect(plan.risks.some((r) => r.level === "critical")).toBe(true);
  });

  it("classifies common edit requests with no legacy keyword match as mutating, not read-only", () => {
    // Before the fix, isReadOnlyIntent only matched 14 hardcoded substrings;
    // a request like this matched none of them and was silently planned as
    // read-only-only, so the agent never produced the requested change.
    const plan = planner.createPlan({
      runId: "run-mutation-keyword-1",
      userMessage: "Add input validation to the login handler",
      cwd: "/test",
      authoritativeRisk: "normal"
    });

    expect(plan.steps.length).toBe(3);
    expect(plan.steps[1].type).toBe("modify");
  });

  it("does not false-positive on 'fix'/'build' as substrings of unrelated words", () => {
    // "suffix" and "building" contain "fix"/"build" as substrings; the old
    // .includes() check would have wrongly classified this as a mutating
    // request. Word-boundary matching must not trigger on them.
    const plan = planner.createPlan({
      runId: "run-substring-1",
      userMessage: "Explain how the filename suffix is computed while building the index",
      cwd: "/test",
      authoritativeRisk: "low"
    });

    expect(plan.steps.length).toBe(2);
    expect(plan.steps[0].type).toBe("inspect");
    expect(plan.steps[1].type).toBe("analyze");
  });

  it("defaults ambiguous requests with no mutation or read-only signal to the mutating plan shape", () => {
    const plan = planner.createPlan({
      runId: "run-ambiguous-1",
      userMessage: "Make the submit button blue",
      cwd: "/test",
      authoritativeRisk: "normal"
    });

    expect(plan.steps.length).toBe(3);
    expect(plan.steps[1].type).toBe("modify");
  });

  it("creates a fresh plan on replan with incremented replanCount and invalidationReason", () => {
    const oldPlan = planner.createPlan({
      runId: "run-replan-orig",
      userMessage: "Update dependencies",
      cwd: "/test",
      authoritativeRisk: "normal"
    });

    const newPlan = planner.replan(oldPlan, {
      runId: "run-replan-orig",
      userMessage: "Update dependencies",
      cwd: "/test",
      reason: "Unexpected package lock conflict"
    });

    expect(newPlan.planId).not.toBe(oldPlan.planId);
    expect(newPlan.replanCount).toBe(1);
    expect(newPlan.invalidationReason).toBe("Unexpected package lock conflict");
  });
});
