import { describe, it, expect } from "vitest";
import { formatTokenCount } from "./telemetryUtils.js";

describe("telemetryUtils", () => {
  describe("formatTokenCount", () => {
    it("formats small numbers as plain strings", () => {
      expect(formatTokenCount(0)).toBe("0");
      expect(formatTokenCount(450)).toBe("450");
    });

    it("formats thousands with k suffix", () => {
      expect(formatTokenCount(1200)).toBe("1.2k");
      expect(formatTokenCount(14200)).toBe("14.2k");
      expect(formatTokenCount(128000)).toBe("128k");
    });

    it("formats millions with M suffix", () => {
      expect(formatTokenCount(1000000)).toBe("1.0M");
      expect(formatTokenCount(2500000)).toBe("2.5M");
    });
  });
});
