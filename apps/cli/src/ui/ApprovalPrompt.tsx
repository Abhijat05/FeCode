import React, { useState } from "react";
import { Box, Text, useInput, useStdout } from "ink";
import { getToolBadgeInfo, getRiskColor } from "./toolBadgingUtils.js";
import { truncateText } from "./AppShell.js";
import { symbols } from "./symbols.js";
import { sanitizeUiText } from "./terminalSanitizer.js";

export interface ChangeReviewItem {
  path: string;
  operation?: string;
  additions?: number;
  deletions?: number;
  diff?: string;
}

export interface ApprovalPromptProps {
  requestId?: string;
  approvalType?:
    | "plan"
    | "step_checkpoint"
    | "tool_permission"
    | "recovery"
    | "continuation"
    | "replan"
    | string;
  title?: string;
  stepTitle?: string;
  stepOrder?: number;
  totalSteps?: number;
  toolName?: string;
  command?: string;
  target?: string;
  arguments?: unknown;
  toolArguments?: unknown;
  reason?: string;
  riskLevel?: string;
  affectedTargets?: string[];
  checkpointId?: string;
  diff?: string;
  changeReview?: {
    files?: ChangeReviewItem[];
    totalAddedLines?: number;
    totalRemovedLines?: number;
  };
  value?: string;
  onChange?: (val: string) => void;
  onSubmit: (val: string) => void;
  defaultIndex?: number;
  isScrolled?: boolean;
  terminalRows?: number;
}

export const ApprovalPrompt: React.FC<ApprovalPromptProps> = ({
  requestId,
  approvalType = "tool_permission",
  title,
  stepTitle,
  stepOrder,
  totalSteps,
  toolName,
  command,
  target,
  arguments: rawArguments,
  toolArguments,
  reason,
  riskLevel = "elevated",
  affectedTargets = [],
  checkpointId: _checkpointId,
  diff,
  changeReview,
  value: _value,
  onChange: _onChange,
  onSubmit,
  defaultIndex,
  isScrolled = false,
  terminalRows
}) => {
  const [selectedIndex, setSelectedIndex] = useState<number>(defaultIndex ?? 1);
  const [diffOffset, setDiffOffset] = useState<number>(0);
  const [commandExpanded, setCommandExpanded] = useState<boolean>(false);

  React.useEffect(() => {
    setSelectedIndex(defaultIndex ?? 1);
    setDiffOffset(0);
    setCommandExpanded(false);
  }, [requestId, _checkpointId, toolName, command, target, rawArguments, toolArguments, defaultIndex]);

  const { stdout } = useStdout();
  const cols = stdout?.columns ?? 80;
  const effectiveRows =
    terminalRows ??
    (typeof process !== "undefined" && process.stdout?.rows
      ? process.stdout.rows
      : 24);
  const maxVisibleTargets = Math.max(2, Math.min(5, effectiveRows - 14));
  const maxCommandPreviewChars = Math.max(120, (cols - 16) * Math.max(2, Math.min(4, effectiveRows - 14)));
  const maxCommandMultiLines = Math.max(2, Math.min(6, effectiveRows - 14));

  const primaryDiff =
    changeReview?.files?.find((f) => f.diff)?.diff || diff || "";
  const diffLines = React.useMemo(
    () => (primaryDiff ? primaryDiff.split(/\r?\n/) : []),
    [primaryDiff]
  );
  const maxDiffVisible =
    terminalRows !== undefined
      ? Math.max(4, Math.min(15, effectiveRows - 14))
      : 15;
  const maxDiffOffset = Math.max(0, diffLines.length - maxDiffVisible);

  useInput(
    (input, key) => {
      // Let mouse wheel, PageUp/PageDown, and Shift+Arrows pass through for history scrolling
      if (
        key.pageUp ||
        key.pageDown ||
        (key.shift && (key.upArrow || key.downArrow)) ||
        (key.ctrl && (input === "u" || input === "d")) ||
        input.includes("<64;") ||
        input.includes("<65;") ||
        input.startsWith("[<64;") ||
        input.startsWith("[<65;")
      ) {
        return;
      }

      // If user is scrolled up viewing history, let Escape return to bottom without denying prompt
      if (key.escape && isScrolled) {
        return;
      }

      // Diff scrolling via [ / ] or up / down when diff has overflow
      if ((input === "[" || (key.upArrow && maxDiffOffset > 0)) && maxDiffOffset > 0) {
        setDiffOffset((prev) => Math.max(0, prev - 1));
        return;
      }
      if ((input === "]" || (key.downArrow && maxDiffOffset > 0)) && maxDiffOffset > 0) {
        setDiffOffset((prev) => Math.min(maxDiffOffset, prev + 1));
        return;
      }

      if (
        key.leftArrow ||
        key.rightArrow ||
        key.tab ||
        ((key.upArrow || key.downArrow) && maxDiffOffset === 0)
      ) {
        setSelectedIndex((prev) => (prev === 0 ? 1 : 0));
        return;
      }

      if (key.return) {
        onSubmit(selectedIndex === 0 ? "y" : "n");
        return;
      }

      if (input === "e" || input === "E") {
        setCommandExpanded((prev) => !prev);
        return;
      }

      if (input === "y" || input === "Y") {
        setSelectedIndex(0);
        onSubmit("y");
        return;
      }

      if (input === "n" || input === "N" || key.escape) {
        setSelectedIndex(1);
        onSubmit("n");
        return;
      }
    },
    { isActive: true }
  );

  const parsedArgs = React.useMemo(() => {
    const raw = toolArguments ?? rawArguments;
    if (!raw) return undefined;
    if (typeof raw === "object") return raw as Record<string, unknown>;
    if (typeof raw === "string") {
      try {
        const parsed = JSON.parse(raw);
        if (typeof parsed === "object" && parsed !== null) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return { raw };
      }
    }
    return undefined;
  }, [toolArguments, rawArguments]);

  const effectiveCommand =
    command ||
    (parsedArgs && typeof parsedArgs.command === "string"
      ? parsedArgs.command
      : undefined);

  const effectiveTarget =
    target ||
    (parsedArgs && typeof parsedArgs.path === "string"
      ? parsedArgs.path
      : parsedArgs && typeof parsedArgs.target === "string"
        ? parsedArgs.target
        : undefined);

  const extraArgEntries = React.useMemo(() => {
    if (!parsedArgs) return [];
    const omitKeys = new Set<string>();
    if (effectiveCommand && typeof parsedArgs.command === "string") {
      omitKeys.add("command");
    }
    if (effectiveTarget && (typeof parsedArgs.path === "string" || typeof parsedArgs.target === "string")) {
      omitKeys.add("path");
      omitKeys.add("target");
    }
    if ((diff || changeReview?.files?.length) && typeof parsedArgs.diff === "string") {
      omitKeys.add("diff");
    }
    if (affectedTargets.length > 0 && Array.isArray(parsedArgs.targetFiles)) {
      omitKeys.add("targetFiles");
    }

    return Object.entries(parsedArgs)
      .filter(([key, val]) => !omitKeys.has(key) && val !== undefined)
      .map(([key, val]) => {
        const formatted =
          typeof val === "string" ? val : JSON.stringify(val) ?? String(val);
        return [key, formatted] as const;
      });
  }, [parsedArgs, effectiveCommand, effectiveTarget, diff, changeReview, affectedTargets]);

  const isCommandTruncated = React.useMemo(() => {
    if (!effectiveCommand) return false;
    if (effectiveCommand.includes("\n")) {
      return effectiveCommand.split(/\r?\n/).length > maxCommandMultiLines;
    }
    return effectiveCommand.length > maxCommandPreviewChars;
  }, [effectiveCommand, maxCommandMultiLines, maxCommandPreviewChars]);

  const isFileEdit =
    toolName === "edit_file" ||
    toolName === "write_file" ||
    (changeReview?.files && changeReview.files.length > 0);

  const isCommand =
    toolName === "execute_command" ||
    toolName === "bash" ||
    toolName === "sh" ||
    toolName === "shell" ||
    Boolean(effectiveCommand);

  const getHeaderTitle = () => {
    if (title) return title;
    if (isFileEdit) return "⚠ Edit file";
    if (isCommand) return "⚠ Run command";
    switch (approvalType) {
      case "plan":
        return "⚠ Approve plan";
      case "step_checkpoint":
        return "⚠ Step checkpoint";
      case "recovery":
        return "⚠ Recovery approval";
      case "continuation":
        return "⚠ Continuation approval";
      case "replan":
        return "⚠ Replan approval";
      case "tool_permission":
      default:
        return "⚠ Run tool";
    }
  };

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor="yellow"
      paddingX={1}
      marginY={effectiveRows <= 26 ? 0 : 1}
    >
      <Box marginBottom={0} justifyContent="space-between">
        <Text bold color="yellow">
          {sanitizeUiText(getHeaderTitle(), { singleLine: true })}
        </Text>
        <Box>
          <Text color="gray">Risk: </Text>
          <Text bold color={getRiskColor(riskLevel)}>
            {riskLevel.toLowerCase()}
          </Text>
        </Box>
      </Box>

      {stepTitle && (
        <Box marginTop={0}>
          <Text color="gray">Step: </Text>
          <Text bold color="white">
            {stepOrder !== undefined && totalSteps !== undefined
              ? `[${stepOrder}/${totalSteps}] ${sanitizeUiText(stepTitle, { singleLine: true })}`
              : sanitizeUiText(stepTitle, { singleLine: true })}
          </Text>
        </Box>
      )}

      {toolName && (
        <Box marginTop={0}>
          <Text color="gray">Tool: </Text>
          <Text bold color={getToolBadgeInfo(toolName).color}>
            {sanitizeUiText(toolName, { singleLine: true })}
          </Text>
        </Box>
      )}

      {effectiveCommand && (() => {
        const safeCommand = sanitizeUiText(effectiveCommand);
        return safeCommand.includes("\n") ? (
          <Box marginTop={0} flexDirection="column">
            <Text color="gray">Command:</Text>
            <Box marginLeft={2} flexDirection="column">
              {(() => {
                const cmdLines = safeCommand.split(/\r?\n/);
                const shown = commandExpanded
                  ? cmdLines
                  : cmdLines.slice(0, maxCommandMultiLines);
                const extra = cmdLines.length - shown.length;
                return (
                  <>
                    {shown.map((line, idx) => (
                      <Text key={`cmd-line-${idx}`} bold color="yellow">
                        {commandExpanded
                          ? line
                          : truncateText(line, Math.max(30, cols - 10))}
                      </Text>
                    ))}
                    {extra > 0 && (
                      <Text color="cyan" dimColor>
                        {symbols.ellipsis} (+{extra} more line{extra === 1 ? "" : "s"} · press [e] to expand full command)
                      </Text>
                    )}
                    {commandExpanded && isCommandTruncated && (
                      <Text color="cyan" dimColor>
                        [e] collapse command
                      </Text>
                    )}
                  </>
                );
              })()}
            </Box>
          </Box>
        ) : (
          <Box marginTop={0} flexDirection="column">
            <Box>
              <Text color="gray">Command: </Text>
              <Text bold color="yellow">
                {commandExpanded
                  ? safeCommand
                  : truncateText(safeCommand, maxCommandPreviewChars)}
              </Text>
            </Box>
            {isCommandTruncated && (
              <Text color="cyan" dimColor>
                {commandExpanded
                  ? "[e] collapse command"
                  : "[e] expand full command"}
              </Text>
            )}
          </Box>
        );
      })()}

      {effectiveTarget && !changeReview?.files?.length && (
        <Box marginTop={0}>
          <Text color="gray">Target: </Text>
          <Text bold color="cyan">
            {truncateText(sanitizeUiText(effectiveTarget, { singleLine: true }), Math.max(30, cols - 14))}
          </Text>
        </Box>
      )}

      {extraArgEntries.length > 0 && (
        <Box flexDirection="column" marginTop={0}>
          <Text color="gray">Arguments:</Text>
          {extraArgEntries.map(([key, val]) => (
            <Box key={`arg-${key}`} marginLeft={2}>
              <Text color="cyan">{sanitizeUiText(key, { singleLine: true })}: </Text>
              <Text color="white">
                {truncateText(sanitizeUiText(val, { singleLine: true }), Math.max(60, (cols - 12) * 2))}
              </Text>
            </Box>
          ))}
        </Box>
      )}

      {reason && (
        <Box marginTop={0}>
          <Text color="gray">Reason: </Text>
          <Text color="white">
            {truncateText(sanitizeUiText(reason, { singleLine: true }).replace(/\s+/g, " ").trim(), Math.max(40, (cols - 14) * 2))}
          </Text>
        </Box>
      )}

      {affectedTargets.length > 0 && (
        <Box flexDirection="column" marginTop={0}>
          <Text color="gray">Files / Resources ({affectedTargets.length}):</Text>
          {affectedTargets.slice(0, maxVisibleTargets).map((t, i) => (
            <Text key={`target-${i}`} color="cyan">
              {"  "}• {sanitizeUiText(t, { singleLine: true })}
            </Text>
          ))}
          {affectedTargets.length > maxVisibleTargets && (
            <Text color="gray">
              {"  "}
              {symbols.ellipsis} and {affectedTargets.length - maxVisibleTargets} more
            </Text>
          )}
        </Box>
      )}

      {/* Structured Change Review */}
      {changeReview && changeReview.files && changeReview.files.length > 0 && (
        <Box flexDirection="column" marginTop={1}>
          <Text bold color="gray">
            Change Review:
          </Text>
          {changeReview.files.map((cf, idx) => (
            <Box key={`cf-${idx}`} flexDirection="column" marginLeft={1}>
              <Box>
                <Text color="white">{sanitizeUiText(cf.path, { singleLine: true })}</Text>
                {cf.additions !== undefined && cf.deletions !== undefined && (
                  <Text color="gray">
                    {" "}
                    Change: +{cf.additions} -{cf.deletions}
                  </Text>
                )}
              </Box>
              {cf.diff && (
                <Box
                  borderStyle="single"
                  borderColor="gray"
                  paddingX={1}
                  marginY={0}
                  flexDirection="column"
                >
                  {cf.diff.split(/\r?\n/).slice(diffOffset, diffOffset + maxDiffVisible).map((line, lIdx) => {
                    const isAdd = line.startsWith("+") && !line.startsWith("+++");
                    const isDel = line.startsWith("-") && !line.startsWith("---");
                    return (
                      <Text
                        key={`diff-${lIdx}`}
                        color={isAdd ? "green" : isDel ? "red" : "gray"}
                      >
                        {sanitizeUiText(line)}
                      </Text>
                    );
                  })}
                  {maxDiffOffset > 0 && (
                    <Box marginTop={0} justifyContent="space-between">
                      <Text color="gray">
                        {diffOffset > 0 ? `▲ ... ${diffOffset} earlier lines` : " "}
                      </Text>
                      <Text color="cyan" dimColor>
                        Lines {diffOffset + 1}–{Math.min(diffLines.length, diffOffset + maxDiffVisible)} of {diffLines.length} [↑/↓ or [/] to scroll]
                      </Text>
                      <Text color="gray">
                        {diffOffset + maxDiffVisible < diffLines.length
                          ? `▼ ... ${diffLines.length - (diffOffset + maxDiffVisible)} more lines`
                          : " "}
                      </Text>
                    </Box>
                  )}
                </Box>
              )}
            </Box>
          ))}
        </Box>
      )}

      {/* Direct Diff rendering if provided */}
      {diff && !changeReview && (
        <Box
          borderStyle="single"
          borderColor="gray"
          paddingX={1}
          marginY={1}
          flexDirection="column"
        >
          {diffLines.slice(diffOffset, diffOffset + maxDiffVisible).map((line, lIdx) => {
            const isAdd = line.startsWith("+") && !line.startsWith("+++");
            const isDel = line.startsWith("-") && !line.startsWith("---");
            return (
              <Text
                key={`diff-raw-${lIdx}`}
                color={isAdd ? "green" : isDel ? "red" : "gray"}
              >
                {sanitizeUiText(line)}
              </Text>
            );
          })}
          {maxDiffOffset > 0 && (
            <Box marginTop={0} justifyContent="space-between">
              <Text color="gray">
                {diffOffset > 0 ? `▲ ... ${diffOffset} earlier lines` : " "}
              </Text>
              <Text color="cyan" dimColor>
                Lines {diffOffset + 1}–{Math.min(diffLines.length, diffOffset + maxDiffVisible)} of {diffLines.length} [↑/↓ or [/] to scroll]
              </Text>
              <Text color="gray">
                {diffOffset + maxDiffVisible < diffLines.length
                  ? `▼ ... ${diffLines.length - (diffOffset + maxDiffVisible)} more lines`
                  : " "}
              </Text>
            </Box>
          )}
        </Box>
      )}

      {/* Approval Selection Prompt with Interactive Arrow Navigation */}
      <Box marginTop={1} flexDirection="column">
        <Box>
          <Text
            color={selectedIndex === 0 ? "green" : "gray"}
            bold={selectedIndex === 0}
          >
            {selectedIndex === 0 ? "● Yes (Approve)" : "○ Yes (Approve)"}
          </Text>
          <Text>   </Text>
          <Text
            color={selectedIndex === 1 ? "red" : "gray"}
            bold={selectedIndex === 1}
          >
            {selectedIndex === 1 ? "● No (Deny)" : "○ No (Deny)"}
          </Text>
        </Box>
        <Box marginTop={0}>
          <Text color="gray" dimColor>
            ←/→ to select · Enter to confirm · y/n
          </Text>
        </Box>
      </Box>
    </Box>
  );
};
