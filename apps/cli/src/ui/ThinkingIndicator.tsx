import React, { useEffect, useRef } from "react";
import { Box, Text } from "ink";
import {
  ACTIVITY_PRESETS,
  CLOCK_INTERVAL_MS,
  type ActivityState,
  getActivityDisplayLabel,
  getActivitySpriteFrame,
  getShimmerCharStyle,
  useAnimationClock,
  isReducedMotionPreferred,
  isColorDisabled
} from "./spinnerUtils.js";
import { formatTokenCount } from "./telemetryUtils.js";
import { truncateText } from "./AppShell.js";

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

export interface ThinkingIndicatorProps {
  isActive: boolean;
  isScrolled?: boolean;
  activity?: ActivityState;
  label?: string;
  detail?: string;
  elapsedMs?: number;
  tokenCount?: number;
  shimmer?: boolean;
  shimmerPhaseOffsetMs?: number;
}

const SHIMMER_STATIC_MUTED = "#A1A1AA";
const DETAIL_MUTED = "#8E8E93";
const METRICS_MUTED = "#52525B";

export const ThinkingIndicator: React.FC<ThinkingIndicatorProps> = ({
  isActive,
  isScrolled = false,
  activity = "working",
  label,
  detail,
  elapsedMs,
  tokenCount,
  shimmer = true,
  shimmerPhaseOffsetMs = 0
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
  const elapsedSec = currentElapsed >= 1000 ? Math.floor(currentElapsed / 1000) : null;
  const elapsedPart = elapsedSec !== null ? `${elapsedSec}s` : "";
  const tokenPart =
    tokenCount !== undefined && tokenCount > 0
      ? `${formatTokenCount(tokenCount)} tokens`
      : "";
  const metrics = [elapsedPart, tokenPart].filter(Boolean).join(" · ");
  const metricsSuffix = metrics ? ` (${metrics})` : "";
  const compactDetail = detail ? ` ${truncateText(detail, 28)}` : "";

  const renderShimmerLabel = () => {
    if (!shimmer || reducedMotion || colorDisabled) {
      return (
        <Text color={colorDisabled ? undefined : SHIMMER_STATIC_MUTED}>
          {displayLabel}
        </Text>
      );
    }
    return displayLabel.split("").map((char, idx) => {
      const style = getShimmerCharStyle(
        displayLabel.length,
        idx,
        preset.shimmerHalo,
        now,
        shimmerPhaseOffsetMs
      );
      return (
        <Text key={`s-${idx}`} color={style.color} bold={style.bold}>
          {char}
        </Text>
      );
    });
  };

  return (
    <Box height={1}>
      <ActivitySprite
        isActive={isAnimating}
        activity={activity}
        now={now}
        trailingSpace={true}
      />
      <Text wrap="truncate-end">
        {renderShimmerLabel()}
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
