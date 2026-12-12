import React from "react";
import { Box, Text } from "ink";
import { formatCwd } from "./pathUtils.js";
import { symbols } from "./symbols.js";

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
  if (formattedOutput) {
    return (
      <Box
        flexDirection="column"
        borderStyle="single"
        borderColor="gray"
        paddingX={1}
        marginY={1}
      >
        <Box marginBottom={0}>
          <Text bold color="cyan">
            workspace
          </Text>
        </Box>
        <Text color="white">{formattedOutput}</Text>
      </Box>
    );
  }

  const getRiskColor = (risk: string) => {
    switch (risk.toLowerCase()) {
      case "critical":
        return "red";
      case "elevated":
      case "high":
        return "yellow";
      case "low":
        return "green";
      case "normal":
      default:
        return "cyan";
    }
  };

  return (
    <Box
      flexDirection="column"
      borderStyle="single"
      borderColor="gray"
      paddingX={1}
      marginY={1}
    >
      <Box justifyContent="space-between" marginBottom={0}>
        <Text bold color="cyan">
          workspace
        </Text>
        <Box>
          <Text color="gray">Risk: </Text>
          <Text bold color={getRiskColor(riskLevel)}>
            {riskLevel.toLowerCase()}
          </Text>
        </Box>
      </Box>

      <Box marginTop={0}>
        <Text color="gray">Directory: </Text>
        <Text color="white">{formatCwd(cwd)}</Text>
      </Box>

            {branch !== undefined && (
        <Box marginTop={0}>
          <Text color="cyan">⎇ {branch || "(detached / none)"} </Text>
          <Text color={isClean ? "green" : "yellow"}>
            {isClean ? "✓ clean" : "● modified"}
          </Text>
        </Box>
      )}
      {hasDrift && (
        <Box marginTop={0}>
          <Text color="yellow" bold>
            ⚠ Workspace drift: {driftReason || "State changed outside session"}
          </Text>
        </Box>
      )}

      {isStale && (
        <Box marginTop={0}>
          <Text color="red" bold>
            ⚠ Plan stale: {staleReason || "Prerequisites or files modified"}
          </Text>
        </Box>
      )}

      {reconciliationState && (
        <Box marginTop={0}>
          <Text color="gray">Reconciliation: </Text>
          <Text color="white">{reconciliationState}</Text>
        </Box>
      )}

      {[
        { label: "Modified", files: modifiedFiles, keyPrefix: "mod", symbol: "M", color: "yellow" as const },
        { label: "Staged", files: stagedFiles, keyPrefix: "stg", symbol: "A", color: "green" as const },
        { label: "Untracked", files: untrackedFiles, keyPrefix: "unt", symbol: "?", color: "gray" as const }
      ].map((section) =>
        section.files.length > 0 ? (
          <Box key={section.keyPrefix} flexDirection="column" marginTop={0}>
            <Text color="gray">
              {section.label} ({section.files.length}):
            </Text>
            {section.files.slice(0, 4).map((f, i) => (
              <Text key={`${section.keyPrefix}-${i}`} color={section.color}>
                {"  "}
                {section.symbol} {f}
              </Text>
            ))}
            {section.files.length > 4 && (
              <Text color="gray">
                {"  "}
                {symbols.ellipsis} and {section.files.length - 4} more
              </Text>
            )}
          </Box>
        ) : null
      )}
    </Box>
  );
};
