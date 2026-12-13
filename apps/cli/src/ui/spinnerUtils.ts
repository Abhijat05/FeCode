import { type ActivityState } from "@fecode/tui-activity-indicator";
import { getToolBadgeInfo } from "./toolBadgingUtils.js";

export * from "@fecode/tui-activity-indicator";

export interface ActivityStateContext {
  isThinking?: boolean;
  activeToolName?: string;
  hasModal?: boolean;
}

/**
 * Resolves the semantic activity state from live FeCode execution signals.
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
