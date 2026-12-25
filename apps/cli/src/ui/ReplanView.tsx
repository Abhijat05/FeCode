import React from "react";
import { Box, Text, useStdout } from "ink";
import { ModalChoicePrompt } from "./ModalChoicePrompt.js";
import { getRiskColor } from "./toolBadgingUtils.js";
import { symbols } from "./symbols.js";

export interface ReplanViewProps {
  originalPlanId?: string;
  newPlanId?: string;
  reason?: string;
  replanDepth?: number;
  workspaceChanges?: string[];
  riskLevel?: string;
  lineage?: string[];
  newPlanSummary?: string;
  value: string;
  onChange: (val: string) => void;
  onSubmit: (val: string) => void;
}

export const ReplanView: React.FC<ReplanViewProps> = ({
  originalPlanId,
  newPlanId,
  reason = "Workspace changed after plan approval.",
  replanDepth = 1,
  workspaceChanges = [],
  riskLevel = "normal",
  lineage = [],
  newPlanSummary,
  value,
  onChange,
  onSubmit
}) => {
  const { stdout } = useStdout();
  const rows = stdout?.rows ?? 24;
  const maxVisibleChanges = Math.max(2, Math.min(5, rows - 16));
  const visibleChanges = workspaceChanges.slice(0, maxVisibleChanges);
  const hiddenChanges = Math.max(0, workspaceChanges.length - visibleChanges.length);

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor="yellow"
      paddingX={1}
      marginY={rows <= 24 ? 0 : 1}
    >
      <Box marginBottom={0}>
        <Text bold color="yellow">
          Replan required
        </Text>
      </Box>

      <Box marginTop={1} flexDirection="column">
        <Text color="gray">Reason:</Text>
        <Text color="white" wrap="wrap">
          {reason}
        </Text>
      </Box>

      {newPlanSummary && (
        <Box flexDirection="column" marginTop={1}>
          <Text color="gray">Replacement plan preview:</Text>
          <Text color="white" wrap="wrap">
            {newPlanSummary}
          </Text>
        </Box>
      )}

      {workspaceChanges.length > 0 && (
        <Box flexDirection="column" marginTop={1}>
          <Text color="gray">Workspace changes:</Text>
          {visibleChanges.map((c, i) => (
            <Box key={`replan-c-${i}`} marginLeft={2} flexDirection="row">
              <Box flexShrink={0}>
                <Text color="yellow">{symbols.warning} </Text>
              </Box>
              <Box flexShrink={1}>
                <Text color="yellow" wrap="wrap">
                  {c}
                </Text>
              </Box>
            </Box>
          ))}
          {hiddenChanges > 0 && (
            <Box marginLeft={2}>
              <Text color="gray" dimColor>
                {symbols.ellipsis} and {hiddenChanges} more change{hiddenChanges === 1 ? "" : "s"}
              </Text>
            </Box>
          )}
        </Box>
      )}

      <Box marginTop={1} flexDirection="column">
        <Box
          marginTop={0}
          flexDirection="row"
          flexWrap="wrap"
          justifyContent="space-between"
          columnGap={2}
        >
          <Box flexShrink={0}>
            <Text>
              <Text color="gray">Replan depth: </Text>
              <Text color="white">{replanDepth}</Text>
            </Text>
          </Box>
          {riskLevel && (
            <Box flexShrink={0}>
              <Text>
                <Text color="gray">Risk: </Text>
                <Text bold color={getRiskColor(riskLevel)}>
                  {riskLevel.toUpperCase()}
                </Text>
              </Text>
            </Box>
          )}
        </Box>

        {originalPlanId && (
          <Box marginTop={0}>
            <Text wrap="wrap">
              <Text color="gray">Original: </Text>
              <Text color="white">{originalPlanId}</Text>
            </Text>
          </Box>
        )}

        {newPlanId && (
          <Box marginTop={0}>
            <Text wrap="wrap">
              <Text color="gray">New: </Text>
              <Text color="cyan">{newPlanId}</Text>
            </Text>
          </Box>
        )}

        {lineage.length > 0 && (
          <Box marginTop={0}>
            <Text wrap="wrap">
              <Text color="gray">Lineage: </Text>
              <Text color="gray">{lineage.join(" -> ")}</Text>
            </Text>
          </Box>
        )}
      </Box>

      <ModalChoicePrompt
        note="(Note: Creating a replacement plan does NOT automatically execute it.)"
        prompt="Create this replacement plan? [y/N]"
        options={[
          { key: "y", label: "Yes", color: "green" },
          { key: "n", label: "No (Default)", color: "red" }
        ]}
        defaultKey="n"
        choiceLabel="Choice [N]:"
        value={value}
        onChange={onChange}
        onSubmit={onSubmit}
      />
    </Box>
  );
};
