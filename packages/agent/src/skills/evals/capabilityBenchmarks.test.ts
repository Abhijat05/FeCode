import { describe, it, expect } from "vitest";
import {
  measureProgressiveTokenEconomics,
  runCapabilityBenchmarks
} from "./capabilityBenchmarks.js";

describe("Phase 4 CI Eval Harness: Capability Benchmarks & Token Economics", () => {
  it("confirms all capability skills encode required 2025/2026 rules and yield measurable A/B uplift", async () => {
    const results = await runCapabilityBenchmarks();

    expect(results.length).toBeGreaterThanOrEqual(5);
    for (const res of results) {
      expect(res.missingSkillTokens).toEqual([]);
      expect(res.failedWithCriteria).toEqual([]);
      expect(res.withPassCount).toBe(res.totalCriteria);
      expect(res.withPassCount).toBeGreaterThan(res.withoutPassCount);
      expect(res.upliftRatio).toBeGreaterThan(0);
    }
  });

  it("verifies progressive catalog saves >65% initial prompt footprint vs inlining all skill bodies", async () => {
    const econ = await measureProgressiveTokenEconomics();

    expect(econ.skillCount).toBe(18);
    expect(econ.catalogChars).toBeLessThanOrEqual(16000);
    expect(econ.savingsRatio).toBeGreaterThan(0.65);
    expect(econ.largestActivatedSkillChars).toBeLessThan(12000);
  });
});
