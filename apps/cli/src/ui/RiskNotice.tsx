import React from "react";
import { Box, Text, useStdout } from "ink";
import { symbols } from "./symbols.js";
import { getRiskColor } from "./toolBadgingUtils.js";

export interface RiskNoticeProps {
  level?: "low" | "normal" | "elevated" | "high" | "critical" | string;
  reasons?: string[];
  requiresCheckpoint?: boolean;
  requiresExplicitApproval?: boolean;
  affectedFilesCount?: number;
}

export const RiskNotice: React.FC<RiskNoticeProps> = ({
  level = "normal",
  reasons = [],
  requiresCheckpoint,
  requiresExplicitApproval,
  affectedFilesCount
}) => {
  const { stdout } = useStdout();
  const rows = stdout?.rows ?? 24;
  const borderColor = getRiskColor(level);
  const hasMetadata =
    requiresCheckpoint !== undefined ||
    requiresExplicitApproval !== undefined ||
    (affectedFilesCount !== undefined && affectedFilesCount > 0);

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={borderColor}
      paddingX={1}
      marginY={rows <= 24 ? 0 : 1}
    >
      <Box>
        <Text bold color={borderColor}>
          Risk: {level.toUpperCase()}
        </Text>
      </Box>

      {reasons.length > 0 && (
        <Box flexDirection="column" marginTop={1}>
          <Text color="gray">Reasons:</Text>
          {reasons.map((r, i) => (
            <Box key={`reason-${i}`} marginLeft={2} flexDirection="row">
              <Box flexShrink={0}>
                <Text color="gray">{symbols.bullet} </Text>
              </Box>
              <Box flexShrink={1}>
                <Text color="white" wrap="wrap">{r}</Text>
              </Box>
            </Box>
          ))}
        </Box>
      )}

      {hasMetadata && (
        <Box marginTop={1} flexDirection="row" flexWrap="wrap" columnGap={2}>
          {requiresCheckpoint !== undefined && (
            <Box flexShrink={0}>
              <Text color="gray">
                Checkpoint:{" "}
                <Text color={requiresCheckpoint ? "yellow" : "green"}>
                  {requiresCheckpoint ? "REQUIRED" : "NOT REQUIRED"}
                </Text>
              </Text>
            </Box>
          )}
          {requiresExplicitApproval !== undefined && (
            <Box flexShrink={0}>
              <Text color="gray">
                Approval:{" "}
                <Text color={requiresExplicitApproval ? "yellow" : "green"}>
                  {requiresExplicitApproval ? "REQUIRED" : "AUTOMATIC"}
                </Text>
              </Text>
            </Box>
          )}
          {affectedFilesCount !== undefined && affectedFilesCount > 0 && (
            <Box flexShrink={0}>
              <Text color="gray">Files affected: {affectedFilesCount}</Text>
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
};
