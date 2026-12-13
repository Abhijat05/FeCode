import React from "react";
import {
  ActivityIndicator,
  ActivitySprite,
  ShimmerText,
  type ActivityIndicatorProps,
  type ActivitySpriteProps,
  type ShimmerTextProps
} from "@fecode/tui-activity-indicator";
import { formatTokenCount } from "./telemetryUtils.js";
import { truncateText } from "./AppShell.js";

export {
  ActivitySprite,
  ShimmerText,
  type ActivitySpriteProps,
  type ShimmerTextProps
};

export type ThinkingIndicatorProps = Omit<
  ActivityIndicatorProps,
  "formatTokens" | "truncateDetail"
>;

/**
 * FeCode-integrated ThinkingIndicator wrapping the standalone @fecode/tui-activity-indicator
 * with FeCode's token count formatter and path/detail truncator.
 */
export const ThinkingIndicator: React.FC<ThinkingIndicatorProps> = (props) => {
  return (
    <ActivityIndicator
      {...props}
      formatTokens={formatTokenCount}
      truncateDetail={truncateText}
    />
  );
};
