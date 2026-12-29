import { describe, it, expect, beforeAll } from "vitest";
import { SkillLoader } from "../loader.js";
import { DefaultSkillRegistry } from "../registry.js";
import { runTriggerPrecisionEval } from "./triggerEval.js";

describe("Phase 4 CI Eval Harness: Trigger Precision & Disambiguation", () => {
  let registry: DefaultSkillRegistry;

  beforeAll(async () => {
    const loader = new SkillLoader();
    const skills = await loader.discoverSkills(loader.getBuiltinSkillsDir());
    registry = new DefaultSkillRegistry();
    for (const skill of skills) {
      registry.register(skill);
    }
  });

  it("achieves >= 90% precision across all 18 skills and negative backend suites", () => {
    const report = runTriggerPrecisionEval(registry);

    expect(report.total).toBeGreaterThanOrEqual(20);
    expect(report.precision).toBeGreaterThanOrEqual(0.9);
    const failedCases = report.results.filter((r) => !r.passed);
    expect(failedCases).toEqual([]);
  });
});
