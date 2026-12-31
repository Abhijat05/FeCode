import React from "react";
import { Box, Text, useStdout } from "ink";
import { getTerminalLayout, truncateText } from "./AppShell.js";
import {
  useAnimationClock,
  type ActivityState
} from "./spinnerUtils.js";
import { ActivitySprite } from "./ThinkingIndicator.js";
import { symbols } from "./symbols.js";

export interface BackgroundTaskSummary {
  id: string;
  command: string;
  port?: number;
  startedAt?: number;
}

export interface StatusBarProps {
  status?: string;
  activeStep?: number;
  totalSteps?: number;
  activeStepTitle?: string;
  isGenerating?: boolean;
  hasModal?: boolean;
  isScrolled?: boolean;
  modalType?: "approval" | "blocked" | "recovery" | "replan" | "resume" | string;
  customMessage?: string;
  isReconciliation?: boolean;
  recoveryMode?: "confirm" | "continuation" | "still_blocked" | string;
  activeView?: string;
  columns?: number;
  exitPending?: boolean;
  activeCommand?: string;
  activeCommandElapsedMs?: number;
  backgroundTasks?: BackgroundTaskSummary[];
  activity?: ActivityState;
}

function formatBackgroundTasksLabel(
  tasks: BackgroundTaskSummary[] | undefined,
  layout: "wide" | "medium" | "narrow" | "very_narrow"
): string {
  if (!tasks || tasks.length === 0) return "";
  const withPort = [...tasks].reverse().find((t) => t.port !== undefined);
  const primary = withPort ?? tasks[tasks.length - 1];
  const cleanCmd = primary.command.replace(/\s+/g, " ").trim();
  const extraCount = tasks.length - 1;
  const portSuffix = primary.port !== undefined ? ` :${primary.port}` : "";

  if (layout === "very_narrow") {
    return primary.port !== undefined ? `bg:${primary.port}` : `${tasks.length} bg`;
  }
  if (layout === "narrow") {
    if (primary.port !== undefined) {
      return extraCount > 0 ? `${tasks.length} bg:${primary.port}` : `bg:${primary.port}`;
    }
    return extraCount > 0
      ? `${tasks.length} bg: ${truncateText(cleanCmd, 12)}`
      : `bg: ${truncateText(cleanCmd, 14)}`;
  }

  const maxCmdLen = layout === "wide" ? 28 : 18;
  const cmdDisplay = truncateText(cleanCmd, maxCmdLen);
  const extraSuffix = extraCount > 0 ? ` +${extraCount}` : "";
  const prefix = extraCount > 0 ? `bg (${tasks.length}): ` : "bg: ";
  return `${prefix}${cmdDisplay}${portSuffix}${extraSuffix}`;
}

const ACTIVE_STATUSES = new Set([
  "executing",
  "planning",
  "verifying",
  "recovering"
]);

export const StatusBar: React.FC<StatusBarProps> = ({
  status = "idle",
  activeStep,
  totalSteps,
  activeStepTitle,
  isGenerating = false,
  hasModal = false,
  isScrolled = false,
  modalType,
  customMessage,
  isReconciliation = false,
  recoveryMode = "confirm",
  activeView = "main",
  columns: explicitColumns,
  exitPending = false,
  activeCommand,
  activeCommandElapsedMs,
  backgroundTasks,
  activity
}) => {
  const { stdout } = useStdout();
  const terminalColumns = explicitColumns ?? stdout?.columns ?? 80;
  const layout = getTerminalLayout(terminalColumns);

  const isAnimating =
    !hasModal &&
    !isScrolled &&
    (isGenerating || ACTIVE_STATUSES.has(status.toLowerCase()));

  const resolvedActivity: ActivityState =
    activity ??
    (status.toLowerCase() === "verifying"
      ? "searching"
      : status.toLowerCase() === "recovering"
        ? "writing"
        : status.toLowerCase() === "planning"
          ? "thinking"
          : "running");
  const now = useAnimationClock(isAnimating, 90);
  const spinner = isAnimating ? (
    <ActivitySprite
      isActive={isAnimating}
      activity={resolvedActivity}
      now={now}
      trailingSpace={true}
    />
  ) : null;

  const renderStatusText = () => {
    if (exitPending) {
      return (
        <Text color="yellow" bold>
          {symbols.warning} Exit requested
        </Text>
      );
    }

    if (customMessage) {
      return (
        <Text color="yellow">
          {spinner}
          {customMessage}
        </Text>
      );
    }

    const cleanActiveCmd = activeCommand ? activeCommand.replace(/\s+/g, " ").trim() : "";
    const maxCmdLen = layout === "wide" ? 36 : layout === "medium" ? 24 : 14;
    const elapsedSuffix =
      activeCommandElapsedMs !== undefined && activeCommandElapsedMs >= 1000
        ? ` (${Math.floor(activeCommandElapsedMs / 1000)}s)`
        : "";
    const renderRunningCommandText = () => (
      <Text color="green">
        {spinner}Running: {truncateText(cleanActiveCmd, maxCmdLen)}
        {elapsedSuffix}
      </Text>
    );

    if (activeStep !== undefined && totalSteps !== undefined && totalSteps > 0) {
      const maxTitleLen = layout === "wide" ? 40 : layout === "medium" ? 25 : 15;
      const displayTitle = activeStepTitle ? `: ${truncateText(activeStepTitle, maxTitleLen)}` : "";
      const stepText = `Step ${activeStep}/${totalSteps}${displayTitle}`;
      const stepCmdSuffix =
        cleanActiveCmd && layout !== "very_narrow"
          ? ` ${symbols.bullet} ${truncateText(cleanActiveCmd, layout === "wide" ? 26 : 16)}${elapsedSuffix}`
          : "";
      if (status === "executing" || isGenerating) {
        return (
          <Text color="green">
            {spinner}Executing {stepText}
            {stepCmdSuffix}
          </Text>
        );
      }
      if (status === "awaiting_step_approval") {
        return <Text color="yellow">{symbols.warning} Waiting for Approval ({stepText})</Text>;
      }
      if (status === "verifying") {
        return (
          <Text color="cyan">
            {spinner}Verifying ({stepText})
            {stepCmdSuffix}
          </Text>
        );
      }
      if (status === "blocked") {
        return <Text color="red">{symbols.alert} Blocked at {stepText}</Text>;
      }
    }

    switch (status.toLowerCase()) {
      case "in_progress":
      case "generating":
      case "executing":
      case "running":
        return cleanActiveCmd
          ? renderRunningCommandText()
          : <Text color="green">{spinner}Executing task{symbols.ellipsis}</Text>;
      case "planning":
        return <Text color="cyan">{spinner}Generating task plan{symbols.ellipsis}</Text>;
      case "awaiting_plan_approval":
        return <Text color="yellow">{symbols.warning} Plan approval required</Text>;
      case "awaiting_step_approval":
        return <Text color="yellow">{symbols.warning} Step approval required</Text>;
      case "verifying":
        if (cleanActiveCmd) {
          return (
            <Text color="cyan">
              {spinner}Verifying: {truncateText(cleanActiveCmd, maxCmdLen)}
              {elapsedSuffix}
            </Text>
          );
        }
        return <Text color="cyan">{spinner}Verifying changes{symbols.ellipsis}</Text>;
      case "recovering":
        return <Text color="yellow">{spinner}Performing recovery{symbols.ellipsis}</Text>;
      case "blocked":
        return <Text color="red">{symbols.alert} Plan execution blocked</Text>;
      case "completed":
        if (isGenerating) {
          return cleanActiveCmd
            ? renderRunningCommandText()
            : <Text color="green">{spinner}Executing task{symbols.ellipsis}</Text>;
        }
        return <Text color="green">{symbols.check} Task completed</Text>;
      case "failed":
        return <Text color="red">{symbols.fail} Task failed</Text>;
      case "cancelled":
        return <Text color="gray">{symbols.cancelled} Task cancelled</Text>;
      case "idle":
      default:
        if (cleanActiveCmd) {
          return renderRunningCommandText();
        }
        if (isGenerating) {
          return <Text color="green">{spinner}Executing task{symbols.ellipsis}</Text>;
        }
        return null;
    }
  };

  const renderShortcuts = () => {
    if (exitPending) {
      return (
        <Box>
          <Text color="yellow" bold>
            Press Ctrl+C again to exit
          </Text>
        </Box>
      );
    }

    if (hasModal) {
      if (modalType === "approval") {
        return (
          <Box>
            <Text color="yellow">[y]</Text>
            <Text color="gray"> Approve </Text>
            <Text color="yellow">[n]</Text>
            <Text color="gray"> Reject </Text>
            <Text color="gray">[Esc] Cancel</Text>
          </Box>
        );
      }
      if (modalType === "blocked") {
        if (isReconciliation) {
          return (
            <Box>
              <Text color="yellow">[r]</Text>
              <Text color="gray"> Recover </Text>
              <Text color="cyan">[p]</Text>
              <Text color="gray"> Replan </Text>
              <Text color="gray">[x] Cancel</Text>
            </Box>
          );
        }
        return (
          <Box>
            <Text color="green">[c]</Text>
            <Text color="gray"> Continue </Text>
            <Text color="cyan">[r]</Text>
            <Text color="gray"> Replan </Text>
            <Text color="gray">[x] Cancel</Text>
          </Box>
        );
      }
      if (modalType === "recovery") {
        if (recoveryMode === "still_blocked") {
          return (
            <Box>
              <Text color="cyan">[r]</Text>
              <Text color="gray"> Replan </Text>
              <Text color="green">[c]</Text>
              <Text color="gray"> Re-check </Text>
              <Text color="gray">[x] Cancel</Text>
            </Box>
          );
        }
        if (recoveryMode === "continuation") {
          return (
            <Box>
              <Text color="green">[y]</Text>
              <Text color="gray"> Continue </Text>
              <Text color="yellow">[n]</Text>
              <Text color="gray"> Cancel </Text>
              <Text color="gray">[Esc] Cancel</Text>
            </Box>
          );
        }
        return (
          <Box>
            <Text color="green">[y]</Text>
            <Text color="gray"> Proceed </Text>
            <Text color="yellow">[n]</Text>
            <Text color="gray"> Cancel </Text>
            <Text color="gray">[Esc] Cancel</Text>
          </Box>
        );
      }
      return (
        <Box>
          <Text color="yellow">[y]</Text>
          <Text color="gray"> Yes </Text>
          <Text color="yellow">[n]</Text>
          <Text color="gray"> No </Text>
          <Text color="gray">[Esc] Cancel</Text>
        </Box>
      );
    }

    if (activeView && activeView !== "main") {
      if (layout === "very_narrow") {
        return (
          <Box>
            <Text color="gray">
              <Text color="cyan">esc</Text> main
            </Text>
          </Box>
        );
      }
      if (layout === "narrow") {
        return (
          <Box>
            <Text color="gray">
              <Text color="cyan">esc</Text> main · <Text color="cyan">?</Text> help
            </Text>
          </Box>
        );
      }
      return (
        <Box>
          <Text color="gray">
            <Text color="cyan">esc</Text> main · <Text color="cyan">p</Text> plan · <Text color="cyan">r</Text> runs · <Text color="cyan">d</Text> diagnostics · <Text color="cyan">?</Text> help
          </Text>
        </Box>
      );
    }

    if (isGenerating || ACTIVE_STATUSES.has(status.toLowerCase())) {
      return (
        <Box>
          <Text color="gray">
            <Text color="cyan">ctrl+c</Text> cancel
          </Text>
        </Box>
      );
    }

    if (layout === "wide") {
      return (
        <Box>
          <Text color="gray">
            <Text color="cyan">ctrl+c</Text> exit · <Text color="cyan">/plan</Text> · <Text color="cyan">/runs</Text> · <Text color="cyan">/debug</Text> · <Text color="cyan">?</Text> help
          </Text>
        </Box>
      );
    }

    if (layout === "medium") {
      return (
        <Box>
          <Text color="gray">
            <Text color="cyan">ctrl+c</Text> exit · <Text color="cyan">/plan</Text> · <Text color="cyan">/runs</Text> · <Text color="cyan">/debug</Text> · <Text color="cyan">?</Text> help
          </Text>
        </Box>
      );
    }

    if (layout === "narrow") {
      return (
        <Box>
          <Text color="gray">
            <Text color="cyan">ctrl+c</Text> exit · <Text color="cyan">?</Text> help
          </Text>
        </Box>
      );
    }

    return (
      <Box>
        <Text color="gray">
          <Text color="cyan">ctrl+c</Text> exit
        </Text>
      </Box>
    );
  };

  const statusText = renderStatusText();
  const bgLabel = formatBackgroundTasksLabel(backgroundTasks, layout);

  return (
    <Box
      flexDirection="row"
      justifyContent="space-between"
      width="100%"
      marginTop={0}
      marginBottom={0}
    >
      <Box flexShrink={1} flexDirection="row" alignItems="center">
        {statusText ? <Box flexShrink={1}>{statusText}</Box> : null}
        {bgLabel ? (
          <Box marginLeft={statusText ? 2 : 0} flexShrink={1}>
            {statusText ? <Text color="gray">{symbols.rail} </Text> : null}
            <Text color="cyan">
              {symbols.dot} {bgLabel}
            </Text>
          </Box>
        ) : null}
      </Box>
      <Box flexShrink={0}>{renderShortcuts()}</Box>
    </Box>
  );
};
