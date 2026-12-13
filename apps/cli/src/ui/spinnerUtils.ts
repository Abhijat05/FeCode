import { useState, useEffect } from "react";
import { symbols } from "./symbols.js";

export const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
export const SPINNER_INTERVAL_MS = 300;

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
 * Returns the deterministic braille spinner frame for a given epoch millisecond timestamp.
 * Guarantees that independent components animate in identical lockstep.
 */
export function getGlobalSpinnerFrame(now: number = Date.now()): string {
  const frameIndex = Math.floor(now / SPINNER_INTERVAL_MS) % SPINNER_FRAMES.length;
  return SPINNER_FRAMES[frameIndex];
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
