import { useState, useEffect } from "react";
import { symbols } from "./symbols.js";
import { getToolBadgeInfo } from "./toolBadgingUtils.js";

export const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
export const SPINNER_INTERVAL_MS = 300;
export const SHIMMER_INTERVAL_MS = 55;
export const SHIMMER_CYCLE_MS = 1600;
export const CLOCK_INTERVAL_MS = 50;
export const PHRASE_HOLD_MS = 2500;

export type ActivityState =
  | "thinking"
  | "searching"
  | "writing"
  | "running"
  | "asking"
  | "working";

export interface SpriteCell {
  char: string;
  color?: string;
  bold?: boolean;
}

export type SpriteFrame = readonly SpriteCell[];

export interface ActivityPreset {
  sprites: readonly SpriteFrame[];
  frames: readonly string[];
  intervalMs: number;
  color: string;
  shimmerHalo: string;
  defaultLabel: string;
  phrases?: readonly string[];
  reducedGlyph: string;
}

function toFlatFrames(sprites: readonly SpriteFrame[]): readonly string[] {
  return sprites.map((cells) => cells.map((c) => c.char).join(""));
}

const THINKING_SPRITES: readonly SpriteFrame[] = [
  [{ char: "·", color: "#7C3AED" }],
  [{ char: "✢", color: "#A78BFA" }],
  [{ char: "✦", color: "#DDD6FE", bold: true }],
  [{ char: "✧", color: "#FFFFFF", bold: true }],
  [{ char: "✦", color: "#DDD6FE", bold: true }],
  [{ char: "✢", color: "#A78BFA" }]
];

const SEARCHING_SPRITES: readonly SpriteFrame[] = [
  [{ char: "◜", color: "#38BDF8", bold: true }],
  [{ char: "◠", color: "#BAE6FD", bold: true }],
  [{ char: "◝", color: "#38BDF8", bold: true }],
  [{ char: "◞", color: "#0EA5E9" }],
  [{ char: "◡", color: "#0284C7" }],
  [{ char: "◟", color: "#0EA5E9" }]
];

const WRITING_SPRITES: readonly SpriteFrame[] = [
  [{ char: "╴", color: "#B45309" }],
  [{ char: "─", color: "#F59E0B" }],
  [{ char: "═", color: "#FBBF24", bold: true }],
  [{ char: "≡", color: "#FEF3C7", bold: true }],
  [{ char: "═", color: "#FBBF24", bold: true }],
  [{ char: "─", color: "#D97706" }]
];

const RUNNING_SPRITES: readonly SpriteFrame[] = [
  [{ char: "⣾", color: "#34D399" }],
  [{ char: "⣽", color: "#6EE7B7", bold: true }],
  [{ char: "⣻", color: "#D1FAE5", bold: true }],
  [{ char: "⢿", color: "#34D399", bold: true }],
  [{ char: "⡿", color: "#10B981" }],
  [{ char: "⣟", color: "#10B981" }],
  [{ char: "⣯", color: "#059669" }],
  [{ char: "⣷", color: "#34D399" }]
];

const ASKING_SPRITES: readonly SpriteFrame[] = [
  [{ char: "?", color: "#FFFFFF", bold: true }],
  [{ char: "?", color: "#FBCFE8", bold: true }],
  [{ char: "?", color: "#F472B6", bold: true }],
  [{ char: "?", color: "#9D174D" }],
  [{ char: "?", color: "#F472B6", bold: true }]
];

const WORKING_SPRITES: readonly SpriteFrame[] = [
  [{ char: "·", color: "#0284C7" }],
  [{ char: "✢", color: "#38BDF8" }],
  [{ char: "✦", color: "#BAE6FD", bold: true }],
  [{ char: "✧", color: "#FFFFFF", bold: true }],
  [{ char: "✦", color: "#BAE6FD", bold: true }],
  [{ char: "✢", color: "#38BDF8" }]
];

export const ACTIVITY_PRESETS: Record<ActivityState, ActivityPreset> = {
  thinking: {
    sprites: THINKING_SPRITES,
    frames: toFlatFrames(THINKING_SPRITES),
    intervalMs: 140,
    color: "#A78BFA",
    shimmerHalo: "#DDD6FE",
    defaultLabel: "Thinking…",
    phrases: ["Thinking…", "Analyzing context…", "Planning next step…"],
    reducedGlyph: symbols.dot
  },
  searching: {
    sprites: SEARCHING_SPRITES,
    frames: toFlatFrames(SEARCHING_SPRITES),
    intervalMs: 110,
    color: "#38BDF8",
    shimmerHalo: "#BAE6FD",
    defaultLabel: "Searching…",
    reducedGlyph: symbols.dot
  },
  writing: {
    sprites: WRITING_SPRITES,
    frames: toFlatFrames(WRITING_SPRITES),
    intervalMs: 130,
    color: "#FBBF24",
    shimmerHalo: "#FEF3C7",
    defaultLabel: "Writing…",
    reducedGlyph: symbols.dot
  },
  running: {
    sprites: RUNNING_SPRITES,
    frames: toFlatFrames(RUNNING_SPRITES),
    intervalMs: 90,
    color: "#34D399",
    shimmerHalo: "#A7F3D0",
    defaultLabel: "Running code…",
    reducedGlyph: symbols.play
  },
  asking: {
    sprites: ASKING_SPRITES,
    frames: toFlatFrames(ASKING_SPRITES),
    intervalMs: 160,
    color: "#F472B6",
    shimmerHalo: "#FBCFE8",
    defaultLabel: "Asking you…",
    reducedGlyph: "?"
  },
  working: {
    sprites: WORKING_SPRITES,
    frames: toFlatFrames(WORKING_SPRITES),
    intervalMs: 140,
    color: "#38BDF8",
    shimmerHalo: "#BAE6FD",
    defaultLabel: "Agent is working...",
    reducedGlyph: symbols.dot
  }
};

export interface ActivityStateContext {
  isThinking?: boolean;
  activeToolName?: string;
  hasModal?: boolean;
}

/**
 * Resolves the semantic activity state from live execution signals.
 */
export function resolveActivityState({
  isThinking,
  activeToolName,
  hasModal
}: ActivityStateContext): ActivityState {
  if (hasModal) {
    return "asking";
  }
  if (activeToolName) {
    const category = getToolBadgeInfo(activeToolName).category;
    if (category === "read") return "searching";
    if (category === "mutate") return "writing";
    if (category === "execute") return "running";
    return "working";
  }
  if (isThinking) {
    return "thinking";
  }
  return "working";
}

/**
 * Returns true when the environment requests reduced motion or static output
 * (FE_REDUCED_MOTION, REDUCED_MOTION, or TERM=dumb).
 */
export function isReducedMotionPreferred(): boolean {
  if (typeof process === "undefined" || !process.env) return false;
  const feReduced = process.env.FE_REDUCED_MOTION?.toLowerCase().trim();
  const genericReduced = process.env.REDUCED_MOTION?.toLowerCase().trim();
  if (feReduced === "1" || feReduced === "true") return true;
  if (genericReduced === "1" || genericReduced === "true") return true;
  if (process.env.TERM?.toLowerCase().trim() === "dumb") return true;
  return false;
}

/**
 * Returns true when NO_COLOR / FORCE_COLOR=0 requests monochrome output.
 */
export function isColorDisabled(): boolean {
  if (typeof process === "undefined" || !process.env) return false;
  if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== "") {
    return true;
  }
  if (process.env.FORCE_COLOR?.trim() === "0") {
    return true;
  }
  return false;
}

/**
 * Resolves the label to display for an activity, rotating long-wait sub-phrases
 * after `PHRASE_HOLD_MS` while preserving explicit labels verbatim.
 */
export function getActivityDisplayLabel(
  activity: ActivityState,
  elapsedMs: number = 0,
  explicitLabel?: string,
  holdMs: number = PHRASE_HOLD_MS
): string {
  if (explicitLabel !== undefined) return explicitLabel;
  const preset = ACTIVITY_PRESETS[activity] ?? ACTIVITY_PRESETS.working;
  if (!preset.phrases || preset.phrases.length === 0 || elapsedMs < holdMs) {
    return preset.defaultLabel;
  }
  const index = Math.floor(elapsedMs / holdMs) % preset.phrases.length;
  return preset.phrases[index] ?? preset.defaultLabel;
}

/**
 * Returns the deterministic braille spinner frame for a given epoch millisecond timestamp.
 * Guarantees that independent components animate in identical lockstep.
 */
export function getGlobalSpinnerFrame(now: number = Date.now()): string {
  const frameIndex = Math.floor(now / SPINNER_INTERVAL_MS) % SPINNER_FRAMES.length;
  return SPINNER_FRAMES[frameIndex];
}

/**
 * Returns the multi-cell shaded sprite frame for a given semantic activity state.
 */
export function getActivitySpriteFrame(
  activity: ActivityState,
  now: number = Date.now()
): SpriteFrame {
  const preset = ACTIVITY_PRESETS[activity] ?? ACTIVITY_PRESETS.working;
  const frameIndex = Math.floor(now / preset.intervalMs) % preset.sprites.length;
  return preset.sprites[frameIndex];
}

/**
 * Returns the deterministic flat animation frame string for a given semantic activity state.
 */
export function getActivitySpinnerFrame(
  activity: ActivityState,
  now: number = Date.now()
): string {
  const preset = ACTIVITY_PRESETS[activity] ?? ACTIVITY_PRESETS.working;
  const frameIndex = Math.floor(now / preset.intervalMs) % preset.frames.length;
  return preset.frames[frameIndex];
}

/**
 * Computes the sweeping character highlight index across a status label.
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
 * Follows a linear loop with quiet lead/trail margin so the highlight glides without jumping.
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
  const progress = (((now + phaseOffsetMs) % cycleMs) + cycleMs) % cycleMs / cycleMs;
  const center = -radius + progress * travel;
  const normalizedDist = Math.abs(charIndex - center) / radius;
  if (normalizedDist >= 1) return 0;
  return 0.5 * (1 + Math.cos(Math.PI * normalizedDist));
}

export interface ShimmerCharStyle {
  color: string;
  bold: boolean;
}

const SHIMMER_REST_COLOR = "#6E6E77";
const SHIMMER_PEAK_COLOR = "#FFFFFF";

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

/**
 * Shared animation clock hook driving sprite frames, shimmer sweep, and elapsed timers
 * from a single synchronized interval (no multi-timer drift or extra redraws).
 */
export function useAnimationClock(
  isActive: boolean,
  intervalMs: number = CLOCK_INTERVAL_MS
): number {
  const reducedMotion = isReducedMotionPreferred();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!isActive || reducedMotion) return;
    setNow(Date.now());
    const timer = setInterval(() => {
      setNow(Date.now());
    }, intervalMs);
    return () => clearInterval(timer);
  }, [isActive, intervalMs, reducedMotion]);

  return now;
}

/**
 * React hook that returns the synchronized global spinner frame string,
 * automatically updating on intervals while active, or a static glyph under reduced motion.
 */
export function useGlobalSpinner(isActive: boolean): string {
  const reducedMotion = isReducedMotionPreferred();
  const [frame, setFrame] = useState(() =>
    !isActive ? "" : reducedMotion ? symbols.dot : getGlobalSpinnerFrame()
  );

  useEffect(() => {
    if (!isActive || reducedMotion) return;
    setFrame(getGlobalSpinnerFrame());
    const timer = setInterval(() => {
      setFrame(getGlobalSpinnerFrame());
    }, SPINNER_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isActive, reducedMotion]);

  if (!isActive) return "";
  return reducedMotion ? symbols.dot : frame;
}

/**
 * React hook returning the per-state multi-cell shaded sprite cells for Thinking/Searching/Writing/Running/Asking.
 */
export function useActivitySprite(
  isActive: boolean,
  activity: ActivityState = "working"
): SpriteFrame {
  const reducedMotion = isReducedMotionPreferred();
  const preset = ACTIVITY_PRESETS[activity] ?? ACTIVITY_PRESETS.working;
  const reducedFrame: SpriteFrame = [
    { char: preset.reducedGlyph, color: preset.color, bold: true }
  ];
  const [sprite, setSprite] = useState<SpriteFrame>(() =>
    !isActive ? [] : reducedMotion ? reducedFrame : getActivitySpriteFrame(activity)
  );

  useEffect(() => {
    if (!isActive || reducedMotion) return;
    setSprite(getActivitySpriteFrame(activity));
    const timer = setInterval(() => {
      setSprite(getActivitySpriteFrame(activity));
    }, preset.intervalMs);
    return () => clearInterval(timer);
  }, [isActive, activity, preset.intervalMs, reducedMotion]);

  if (!isActive) return [];
  return reducedMotion ? reducedFrame : sprite;
}

/**
 * React hook returning the flat per-state animated glyph string.
 */
export function useActivitySpinner(
  isActive: boolean,
  activity: ActivityState = "working"
): string {
  const reducedMotion = isReducedMotionPreferred();
  const preset = ACTIVITY_PRESETS[activity] ?? ACTIVITY_PRESETS.working;
  const [frame, setFrame] = useState(() =>
    !isActive ? "" : reducedMotion ? preset.reducedGlyph : getActivitySpinnerFrame(activity)
  );

  useEffect(() => {
    if (!isActive || reducedMotion) return;
    setFrame(getActivitySpinnerFrame(activity));
    const timer = setInterval(() => {
      setFrame(getActivitySpinnerFrame(activity));
    }, preset.intervalMs);
    return () => clearInterval(timer);
  }, [isActive, activity, preset.intervalMs, reducedMotion]);

  if (!isActive) return "";
  return reducedMotion ? preset.reducedGlyph : frame;
}

/**
 * React hook returning a traveling highlight character offset across `labelLength`,
 * or -1 when inactive or under reduced-motion preference.
 */
export function useShimmerOffset(isActive: boolean, labelLength: number): number {
  const reducedMotion = isReducedMotionPreferred();
  const [offset, setOffset] = useState(() =>
    !isActive || reducedMotion ? -1 : getShimmerOffset(labelLength)
  );

  useEffect(() => {
    if (!isActive || reducedMotion || labelLength <= 0) {
      setOffset(-1);
      return;
    }
    setOffset(getShimmerOffset(labelLength));
    const timer = setInterval(() => {
      setOffset(getShimmerOffset(labelLength));
    }, SHIMMER_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isActive, labelLength, reducedMotion]);

  if (!isActive || reducedMotion) return -1;
  return offset;
}
