import React from "react";
import { Box, Text } from "ink";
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
  const borderColor = getRiskColor(level);

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={borderColor}
      paddingX={1}
      marginY={1}
    >
      <Box>
        <Text bold color={borderColor}>
          Risk: {level.toUpperCase()}
        </Text>
      </Box>

      {reasons.length > 0 && (
        <Box flexDirection="column" marginTop={0}>
          <Text color="gray">Reasons:</Text>
          {reasons.map((r, i) => (
            <Text key={`reason-${i}`} color="white">
              {"  "}{symbols.bullet} {r}
            </Text>
          ))}
        </Box>
      )}

      <Box marginTop={0}>
        {requiresCheckpoint !== undefined && (
          <Text color="gray">
            Checkpoint:{" "}
            <Text color={requiresCheckpoint ? "yellow" : "green"}>
              {requiresCheckpoint ? "REQUIRED" : "NOT REQUIRED"}
            </Text>
            {"  "}
          </Text>
        )}
        {requiresExplicitApproval !== undefined && (
          <Text color="gray">
            Approval:{" "}
            <Text color={requiresExplicitApproval ? "yellow" : "green"}>
              {requiresExplicitApproval ? "REQUIRED" : "AUTOMATIC"}
            </Text>
          </Text>
        )}
        {affectedFilesCount !== undefined && affectedFilesCount > 0 && (
          <Text color="gray"> (Files affected: {affectedFilesCount})</Text>
        )}
      </Box>
    </Box>
  );
};
