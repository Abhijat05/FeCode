import { describe, it, expect } from "vitest";
import { render } from "ink-testing-library";
import {
  ActivityIndicator,
  ActivitySprite,
  ShimmerText,
  getActivityDisplayLabel,
  getActivitySpinnerFrame,
  getCharShimmerWeight,
  getShimmerCharStyle,
  interpolateHexColor,
  isColorDisabled,
  isReducedMotionPreferred
} from "./index.js";

describe("@fecode/tui-activity-indicator standalone package", () => {
  it("renders all five semantic activity presets and general working state", () => {
    const cases = [
      { activity: "thinking", expected: "Thinking…" },
      { activity: "searching", expected: "Searching…" },
      { activity: "writing", expected: "Writing…" },
      { activity: "running", expected: "Running code…" },
      { activity: "asking", expected: "Asking you…" },
      { activity: "working", expected: "Working…" }
    ] as const;

    for (const c of cases) {
      const frame =
        render(<ActivityIndicator isActive={true} activity={c.activity} />).lastFrame() ?? "";
      expect(frame).toContain(c.expected);
    }
  });

  it("renders optional detail, formatted tokens, and elapsed seconds", () => {
    const frame =
      render(
        <ActivityIndicator
          isActive={true}
          activity="writing"
          detail="src/very-long-component-filename.tsx"
          elapsedMs={3200}
          tokenCount={14200}
        />
      ).lastFrame() ?? "";
    expect(frame).toContain("Writing…");
    expect(frame).toContain("3s · 14.2k tokens");
    expect(frame).toContain("…");
  });

  it("returns empty output when inactive or scrolled", () => {
    expect(render(<ActivityIndicator isActive={false} />).lastFrame()).toBe("");
    expect(render(<ActivityIndicator isActive={true} isScrolled={true} />).lastFrame()).toBe("");
    expect(render(<ActivitySprite isActive={false} />).lastFrame()).toBe("");
  });

  it("rotates long-wait thinking phrases after hold duration", () => {
    expect(getActivityDisplayLabel("thinking", 0)).toBe("Thinking…");
    expect(getActivityDisplayLabel("thinking", 2500)).toBe("Analyzing context…");
    expect(getActivityDisplayLabel("thinking", 5000)).toBe("Planning next step…");
    expect(getActivityDisplayLabel("thinking", 5000, "Custom label")).toBe("Custom label");
  });

  it("supports reduced motion and monochrome NO_COLOR mode cleanly", () => {
    const prevMotion = process.env.REDUCED_MOTION;
    process.env.REDUCED_MOTION = "1";
    try {
      expect(isReducedMotionPreferred()).toBe(true);
      const frame =
        render(<ActivityIndicator isActive={true} activity="writing" />).lastFrame() ?? "";
      expect(frame).toContain("● Writing…");
    } finally {
      if (prevMotion === undefined) delete process.env.REDUCED_MOTION;
      else process.env.REDUCED_MOTION = prevMotion;
    }

    const prevColor = process.env.NO_COLOR;
    process.env.NO_COLOR = "1";
    try {
      expect(isColorDisabled()).toBe(true);
      const monoFrame =
        render(<ShimmerText text="Searching…" />).lastFrame() ?? "";
      expect(monoFrame).toBe("Searching…");
    } finally {
      if (prevColor === undefined) delete process.env.NO_COLOR;
      else process.env.NO_COLOR = prevColor;
    }
  });

  it("computes deterministic sprite frames and cosine shimmer colors", () => {
    expect(getActivitySpinnerFrame("searching", 0)).toBe("◜");
    expect(getActivitySpinnerFrame("writing", 390)).toBe("≡");
    expect(interpolateHexColor("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(getCharShimmerWeight(0, 0, 0)).toBe(0);
    expect(getShimmerCharStyle(10, 4, "#DDD6FE", 800).color).toMatch(/^#[0-9a-fA-F]{6}$/);
  });
});
