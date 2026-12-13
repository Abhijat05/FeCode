import { useEffect, useState } from "react";
import {
  ACTIVITY_PRESETS,
  CLOCK_INTERVAL_MS,
  PHRASE_HOLD_MS,
  SHIMMER_INTERVAL_MS,
  SPINNER_FRAMES,
  SPINNER_INTERVAL_MS
} from "./presets.js";
import { getShimmerOffset } from "./shimmer.js";
import type { ActivityState, SpriteFrame } from "./types.js";

const REDUCED_DOT_GLYPH = "●";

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
 */
export function getGlobalSpinnerFrame(now: number = Date.now()): string {
  const frameIndex = Math.floor(now / SPINNER_INTERVAL_MS) % SPINNER_FRAMES.length;
  return SPINNER_FRAMES[frameIndex];
}

/**
 * Returns the shaded sprite frame for a given semantic activity state.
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
 * Shared animation clock hook driving sprite frames, shimmer sweep, and elapsed timers
 * from a single synchronized interval.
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

export function useGlobalSpinner(isActive: boolean): string {
  const reducedMotion = isReducedMotionPreferred();
  const [frame, setFrame] = useState(() =>
    !isActive ? "" : reducedMotion ? REDUCED_DOT_GLYPH : getGlobalSpinnerFrame()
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
  return reducedMotion ? REDUCED_DOT_GLYPH : frame;
}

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
