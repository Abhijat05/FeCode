import { SHIMMER_CYCLE_MS, SHIMMER_INTERVAL_MS } from "./presets.js";
import type { ShimmerCharStyle } from "./types.js";

const SHIMMER_REST_COLOR = "#6E6E77";
const SHIMMER_PEAK_COLOR = "#FFFFFF";

/**
 * Computes a discrete highlight character index for legacy fixed-step shimmer assertions.
 */
export function getShimmerOffset(
  labelLength: number,
  now: number = Date.now(),
  intervalMs: number = SHIMMER_INTERVAL_MS
): number {
  if (labelLength <= 0) return -1;
  const cycleLength = labelLength + 4;
  return (Math.floor(now / intervalMs) % cycleLength) - 2;
}

/**
 * Linearly blends two #RRGGBB hex colors by factor `t` clamped to [0, 1].
 */
export function interpolateHexColor(hexA: string, hexB: string, t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const parse = (hex: string): [number, number, number] => {
    const clean = hex.replace("#", "");
    return [
      parseInt(clean.slice(0, 2), 16) || 0,
      parseInt(clean.slice(2, 4), 16) || 0,
      parseInt(clean.slice(4, 6), 16) || 0
    ];
  };
  const [r1, g1, b1] = parse(hexA);
  const [r2, g2, b2] = parse(hexB);
  const r = Math.round(r1 + (r2 - r1) * clamped);
  const g = Math.round(g1 + (g2 - g1) * clamped);
  const b = Math.round(b1 + (b2 - b1) * clamped);
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

/**
 * Computes smooth cosine shimmer intensity in [0, 1] for a character index.
 */
export function getCharShimmerWeight(
  labelLength: number,
  charIndex: number,
  now: number = Date.now(),
  cycleMs: number = SHIMMER_CYCLE_MS,
  phaseOffsetMs: number = 0
): number {
  if (labelLength <= 0) return 0;
  const radius = 2.6;
  const travel = labelLength + radius * 2 + 3;
  const progress = ((((now + phaseOffsetMs) % cycleMs) + cycleMs) % cycleMs) / cycleMs;
  const center = -radius + progress * travel;
  const normalizedDist = Math.abs(charIndex - center) / radius;
  if (normalizedDist >= 1) return 0;
  return 0.5 * (1 + Math.cos(Math.PI * normalizedDist));
}

/**
 * Computes the interpolated truecolor RGB shade and weight for one shimmer character.
 */
export function getShimmerCharStyle(
  labelLength: number,
  charIndex: number,
  haloHex: string,
  now: number = Date.now(),
  phaseOffsetMs: number = 0
): ShimmerCharStyle {
  const weight = getCharShimmerWeight(
    labelLength,
    charIndex,
    now,
    SHIMMER_CYCLE_MS,
    phaseOffsetMs
  );
  if (weight <= 0.01) {
    return { color: SHIMMER_REST_COLOR, bold: false };
  }
  if (weight <= 0.55) {
    return {
      color: interpolateHexColor(SHIMMER_REST_COLOR, haloHex, weight / 0.55),
      bold: false
    };
  }
  return {
    color: interpolateHexColor(haloHex, SHIMMER_PEAK_COLOR, (weight - 0.55) / 0.45),
    bold: weight >= 0.78
  };
}
