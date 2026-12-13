import React, { useEffect, useRef } from "react";
import { Box, Text } from "ink";
import { ACTIVITY_PRESETS, CLOCK_INTERVAL_MS } from "./presets.js";
import {
  getActivityDisplayLabel,
  getActivitySpriteFrame,
  isColorDisabled,
  isReducedMotionPreferred,
  useAnimationClock
} from "./motion.js";
import { getShimmerCharStyle } from "./shimmer.js";
import type { ActivityState } from "./types.js";

const SHIMMER_STATIC_MUTED = "#A1A1AA";
const DETAIL_MUTED = "#8E8E93";
const METRICS_MUTED = "#52525B";

function defaultFormatTokens(tokens: number): string {
  if (tokens < 0 || Number.isNaN(tokens)) return "0";
  if (tokens < 1000) return `${Math.round(tokens)}`;
  if (tokens < 1_000_000) {
    const k = tokens / 1000;
    return k >= 100 ? `${Math.round(k)}k` : `${k.toFixed(1)}k`;
  }
  const m = tokens / 1_000_000;
  return m >= 10 ? `${Math.round(m)}M` : `${m.toFixed(1)}M`;
}

function defaultTruncateDetail(str: string, maxLength: number): string {
  if (!str || maxLength <= 0) return "";
  if (str.length <= maxLength) return str;
  if (maxLength === 1) return "…";
  return `${str.slice(0, maxLength - 1)}…`;
}

export interface ActivitySpriteProps {
  isActive?: boolean;
  activity?: ActivityState;
  now?: number;
  trailingSpace?: boolean;
}

/**
 * Renders the animated (or reduced-motion static) glyph for a semantic activity state.
 */
export const ActivitySprite: React.FC<ActivitySpriteProps> = ({
  isActive = true,
  activity = "working",
  now,
  trailingSpace = false
}) => {
  if (!isActive) return null;
  const reducedMotion = isReducedMotionPreferred();
  const colorDisabled = isColorDisabled();
  const preset = ACTIVITY_PRESETS[activity] ?? ACTIVITY_PRESETS.working;
  const spriteFrame = reducedMotion
    ? [{ char: preset.reducedGlyph, color: preset.color, bold: true }]
    : getActivitySpriteFrame(activity, now ?? Date.now());

  return (
    <Text>
      {spriteFrame.map((cell, idx) => (
        <Text
          key={`sp-${idx}`}
          color={colorDisabled ? undefined : (cell.color ?? preset.color)}
          bold={colorDisabled ? false : cell.bold}
        >
          {cell.char}
        </Text>
      ))}
      {trailingSpace ? " " : ""}
    </Text>
  );
};

export interface ShimmerTextProps {
  text: string;
  haloColor?: string;
  now?: number;
  shimmer?: boolean;
  phaseOffsetMs?: number;
}

/**
 * Renders text with a continuous truecolor cosine shimmer wave (with reduced-motion & NO_COLOR fallbacks).
 */
export const ShimmerText: React.FC<ShimmerTextProps> = ({
  text,
  haloColor = "#E4E4E7",
  now,
  shimmer = true,
  phaseOffsetMs = 0
}) => {
  const reducedMotion = isReducedMotionPreferred();
  const colorDisabled = isColorDisabled();

  if (!shimmer || reducedMotion || colorDisabled) {
    return (
      <Text color={colorDisabled ? undefined : SHIMMER_STATIC_MUTED}>
        {text}
      </Text>
    );
  }

  const timestamp = now ?? Date.now();
  return (
    <>
      {text.split("").map((char, idx) => {
        const style = getShimmerCharStyle(
          text.length,
          idx,
          haloColor,
          timestamp,
          phaseOffsetMs
        );
        return (
          <Text key={`s-${idx}`} color={style.color} bold={style.bold}>
            {char}
          </Text>
        );
      })}
    </>
  );
};

export interface ActivityIndicatorProps {
  isActive: boolean;
  isScrolled?: boolean;
  activity?: ActivityState;
  label?: string;
  detail?: string;
  maxDetailLength?: number;
  elapsedMs?: number;
  tokenCount?: number;
  shimmer?: boolean;
  shimmerPhaseOffsetMs?: number;
  formatTokens?: (tokens: number) => string;
  truncateDetail?: (detail: string, maxLength: number) => string;
}

/**
 * Standalone multi-state activity loader combining semantic terminal sprites,
 * long-wait phrase rotation, truecolor cosine shimmer, and optional detail/metrics.
 */
export const ActivityIndicator: React.FC<ActivityIndicatorProps> = ({
  isActive,
  isScrolled = false,
  activity = "working",
  label,
  detail,
  maxDetailLength = 28,
  elapsedMs,
  tokenCount,
  shimmer = true,
  shimmerPhaseOffsetMs = 0,
  formatTokens = defaultFormatTokens,
  truncateDetail = defaultTruncateDetail
}) => {
  const isAnimating = isActive && !isScrolled;
  const reducedMotion = isReducedMotionPreferred();
  const colorDisabled = isColorDisabled();
  const preset = ACTIVITY_PRESETS[activity] ?? ACTIVITY_PRESETS.working;
  const clockInterval =
    shimmer && !reducedMotion && !colorDisabled
      ? CLOCK_INTERVAL_MS
      : preset.intervalMs;
  const now = useAnimationClock(isAnimating, clockInterval);
  const startTimeRef = useRef<number | null>(null);

  useEffect(() => {
    if (isAnimating) {
      if (startTimeRef.current === null) {
        startTimeRef.current = Date.now();
      }
    } else {
      startTimeRef.current = null;
    }
  }, [isAnimating]);

  if (!isAnimating) return null;

  const currentElapsed =
    elapsedMs !== undefined
      ? elapsedMs
      : reducedMotion || startTimeRef.current === null
        ? 0
        : Math.max(0, now - startTimeRef.current);
  const displayLabel = getActivityDisplayLabel(activity, currentElapsed, label);
  const elapsedSec =
    currentElapsed >= 1000 ? Math.floor(currentElapsed / 1000) : null;
  const elapsedPart = elapsedSec !== null ? `${elapsedSec}s` : "";
  const tokenPart =
    tokenCount !== undefined && tokenCount > 0
      ? `${formatTokens(tokenCount)} tokens`
      : "";
  const metrics = [elapsedPart, tokenPart].filter(Boolean).join(" · ");
  const metricsSuffix = metrics ? ` (${metrics})` : "";
  const compactDetail = detail ? ` ${truncateDetail(detail, maxDetailLength)}` : "";

  return (
    <Box height={1}>
      <ActivitySprite
        isActive={isAnimating}
        activity={activity}
        now={now}
        trailingSpace={true}
      />
      <Text wrap="truncate-end">
        <ShimmerText
          text={displayLabel}
          haloColor={preset.shimmerHalo}
          now={now}
          shimmer={shimmer}
          phaseOffsetMs={shimmerPhaseOffsetMs}
        />
        {compactDetail ? (
          <Text color={colorDisabled ? undefined : DETAIL_MUTED}>
            {compactDetail}
          </Text>
        ) : null}
        {metricsSuffix ? (
          <Text color={colorDisabled ? undefined : METRICS_MUTED}>
            {metricsSuffix}
          </Text>
        ) : null}
      </Text>
    </Box>
  );
};
