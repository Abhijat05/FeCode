import React, { useState } from "react";
import { Box, Text, useInput, useStdout } from "ink";
import { formatCwd } from "./pathUtils.js";
import { symbols } from "./symbols.js";
import { getRiskColor } from "./toolBadgingUtils.js";
import { truncateText } from "./AppShell.js";

export interface WorkspaceStatusProps {
  cwd?: string;
  branch?: string | null;
  isClean?: boolean;
  riskLevel?: string;
  checkpointRequired?: boolean;
  approvalRequired?: boolean;
  modifiedFiles?: string[];
  stagedFiles?: string[];
  untrackedFiles?: string[];
  hasDrift?: boolean;
  driftReason?: string;
  isStale?: boolean;
  staleReason?: string;
  reconciliationState?: string;
  formattedOutput?: string;
}

export const WorkspaceStatus: React.FC<WorkspaceStatusProps> = ({
  cwd = process.cwd(),
  branch,
  isClean = true,
  riskLevel = "low",
  checkpointRequired: _checkpointRequired = false,
  approvalRequired: _approvalRequired = false,
  modifiedFiles = [],
  stagedFiles = [],
  untrackedFiles = [],
  hasDrift = false,
  driftReason,
  isStale = false,
  staleReason,
  reconciliationState,
  formattedOutput
}) => {
  const { stdout } = useStdout();
  const cols = stdout?.columns ?? 80;
  const rows = stdout?.rows ?? 24;
  const [showAllFiles, setShowAllFiles] = useState(false);

  const hasOverflowFiles =
    modifiedFiles.length > 4 || stagedFiles.length > 4 || untrackedFiles.length > 4;

  const formattedLines = formattedOutput ? formattedOutput.split(/\r?\n/) : [];
  const maxFormattedLines = Math.max(5, rows - 8);
  const maxFormattedOffset = Math.max(0, formattedLines.length - maxFormattedLines);
  const [scrollOffset, setScrollOffset] = useState(0);

  useInput(
    (input, key) => {
      if (formattedOutput && maxFormattedOffset > 0) {
        if (key.upArrow || key.pageUp) {
          setScrollOffset((prev) => Math.max(0, prev - 1));
        } else if (key.downArrow || key.pageDown) {
          setScrollOffset((prev) => Math.min(maxFormattedOffset, prev + 1));
        }
        return;
      }
      if (!formattedOutput && hasOverflowFiles && (input === "x" || input === "X")) {
        setShowAllFiles((prev) => !prev);
      }
    },
    { isActive: Boolean((formattedOutput && maxFormattedOffset > 0) || hasOverflowFiles) }
  );

  if (formattedOutput) {
    const safeOffset = Math.min(scrollOffset, maxFormattedOffset);
    const visibleLines =
      maxFormattedOffset > 0
        ? formattedLines.slice(safeOffset, safeOffset + maxFormattedLines)
        : formattedLines;
    return (
      <Box
        flexDirection="column"
        borderStyle="round"
        borderColor="gray"
        paddingX={1}
        marginY={rows <= 24 ? 0 : 1}
      >
        <Box marginBottom={0} flexDirection="row" flexWrap="wrap" justifyContent="space-between" columnGap={2}>
          <Text bold color="cyan">
            workspace
          </Text>
          {maxFormattedOffset > 0 && (
            <Text color="gray">
              Lines {safeOffset + 1}–{Math.min(formattedLines.length, safeOffset + maxFormattedLines)} of {formattedLines.length} [↑/↓]
            </Text>
          )}
        </Box>
        <Text color="white" wrap="wrap">{visibleLines.join("\n")}</Text>
      </Box>
    );
  }

  const displayCwd = truncateText(formatCwd(cwd), Math.max(20, cols - 16));

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor="gray"
      paddingX={1}
      marginY={rows <= 24 ? 0 : 1}
    >
      <Box
        flexDirection="row"
        flexWrap="wrap"
        justifyContent="space-between"
        columnGap={2}
        marginBottom={0}
      >
        <Box flexShrink={0}>
          <Text bold color="cyan">
            workspace
          </Text>
        </Box>
        <Box flexShrink={0}>
          <Text color="gray">Risk: </Text>
          <Text bold color={getRiskColor(riskLevel)}>
            {riskLevel.toLowerCase()}
          </Text>
        </Box>
      </Box>

      <Box flexDirection="column" marginTop={1}>
        <Box marginTop={0}>
          <Text wrap="wrap">
            <Text color="gray">Directory: </Text>
            <Text color="white">{displayCwd}</Text>
          </Text>
        </Box>

        {branch !== undefined && (
          <Box marginTop={0} flexDirection="row" flexWrap="wrap" columnGap={1}>
            <Text>
              <Text color="cyan">
                {symbols.branch} {branch || "(detached / none)"}{" "}
              </Text>
              <Text color={isClean ? "green" : "yellow"}>
                {isClean ? `${symbols.check} clean` : `${symbols.dot} modified`}
              </Text>
            </Text>
          </Box>
        )}

        {hasDrift && (
          <Box marginTop={0}>
            <Text color="yellow" bold wrap="wrap">
              {symbols.warning} Workspace drift: {driftReason || "State changed outside session"}
            </Text>
          </Box>
        )}

        {isStale && (
          <Box marginTop={0}>
            <Text color="red" bold wrap="wrap">
              {symbols.warning} Plan stale: {staleReason || "Prerequisites or files modified"}
            </Text>
          </Box>
        )}

        {reconciliationState && (
          <Box marginTop={0}>
            <Text wrap="wrap">
              <Text color="gray">Reconciliation: </Text>
              <Text color="white">{reconciliationState}</Text>
            </Text>
          </Box>
        )}
      </Box>

      {[
        { label: "Modified", files: modifiedFiles, keyPrefix: "mod", symbol: "M", color: "yellow" as const },
        { label: "Staged", files: stagedFiles, keyPrefix: "stg", symbol: "A", color: "green" as const },
        { label: "Untracked", files: untrackedFiles, keyPrefix: "unt", symbol: "?", color: "gray" as const }
      ].map((section) => {
        if (section.files.length === 0) return null;
        const visibleFiles = showAllFiles ? section.files : section.files.slice(0, 4);
        const hiddenCount = section.files.length - visibleFiles.length;
        return (
          <Box key={section.keyPrefix} flexDirection="column" marginTop={1}>
            <Text color="gray">
              {section.label} ({section.files.length}){showAllFiles && section.files.length > 4 ? " [x: collapse]" : ""}:
            </Text>
            {visibleFiles.map((f, i) => (
              <Box key={`${section.keyPrefix}-${i}`} marginLeft={2} flexDirection="row">
                <Box flexShrink={0}>
                  <Text color={section.color}>{section.symbol} </Text>
                </Box>
                <Box flexShrink={1}>
                  <Text color={section.color} wrap="wrap">{f}</Text>
                </Box>
              </Box>
            ))}
            {hiddenCount > 0 && (
              <Box marginLeft={2}>
                <Text color="gray">
                  {symbols.ellipsis} and {hiddenCount} more [x: show all]
                </Text>
              </Box>
            )}
          </Box>
        );
      })}
    </Box>
  );
};
