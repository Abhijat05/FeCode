import { describe, it, expect } from "vitest";
import { sanitizeUiText } from "./terminalSanitizer.js";

describe("sanitizeUiText", () => {
  it("strips OSC, CSI, C1, DEL, and lone carriage returns from Ink UI text", () => {
    const hostile =
      "\x1b]0;Spoof Title\x07\x1b[31mRed\x1b[0m \x9b2J\x9d52;c;evil\x9c\x7fline1\rline2\r\nline3";
    expect(sanitizeUiText(hostile)).toBe("Red line1\nline2\nline3");
    expect(sanitizeUiText(hostile, { singleLine: true })).toBe("Red line1 line2 line3");
  });
});
