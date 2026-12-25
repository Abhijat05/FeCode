import React from "react";
import { Box, Text, useStdout } from "ink";
import { symbols } from "./symbols.js";
import { truncateText } from "./AppShell.js";
import { getToolBadgeInfo } from "./toolBadgingUtils.js";
import { sanitizeUiText } from "./terminalSanitizer.js";

export interface ToolCallRecord {
  id: string;
  name: string;
  target?: string;
  category?: "read" | "mutate" | "execute" | "other";
  status: "running" | "success" | "error";
  durationMs?: number;
  error?: string;
  summary?: string;
}

export interface ToolExecutionCardProps {
  toolCall: ToolCallRecord;
}

export function formatToolDuration(ms?: number): string {
  if (ms === undefined || ms <= 0) return "";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function getCleanToolName(name: string): string {
  const lower = (name || "").toLowerCase();
  if (lower === "read_file" || lower === "read") return "Read";
  if (lower === "edit_file" || lower === "edit") return "Edit";
  if (lower === "write_file" || lower === "write") return "Write";
  if (
    lower === "run_command" ||
    lower === "execute_command" ||
    lower === "bash" ||
    lower === "exec" ||
    lower === "cmd"
  ) {
    return "Exec";
  }
  if (lower === "search_files" || lower === "search") return "Search";
  if (lower === "list_directory" || lower === "list") return "List";
  return name;
}

export interface ExplorationSummary {
  filesRead: number;
  searches: number;
  dirsListed: number;
  totalDurationMs: number;
  description: string;
}

export function summarizeExplorations(tools: ToolCallRecord[]): ExplorationSummary | null {
  if (tools.length < 2) return null;

  let filesRead = 0;
  let searches = 0;
  let dirsListed = 0;
  let totalDurationMs = 0;

  for (const t of tools) {
    const lower = t.name.toLowerCase();
    if (lower.includes("read")) filesRead++;
    else if (lower.includes("search")) searches++;
    else if (lower.includes("list")) dirsListed++;
    else filesRead++;

    if (t.durationMs) totalDurationMs += t.durationMs;
  }

  const parts: string[] = [];
  if (filesRead > 0) parts.push(`read ${filesRead} file${filesRead === 1 ? "" : "s"}`);
  if (searches > 0) parts.push(`searched ${searches} pattern${searches === 1 ? "" : "s"}`);
  if (dirsListed > 0) parts.push(`listed ${dirsListed} dir${dirsListed === 1 ? "" : "s"}`);

  const description = `workspace (${parts.join(", ") || `${tools.length} queries`})`;
  return { filesRead, searches, dirsListed, totalDurationMs, description };
}

export const ToolExecutionCard: React.FC<ToolExecutionCardProps> = ({ toolCall }) => {
  const { name, target, status, durationMs, error, summary } = toolCall;
  const { stdout } = useStdout();
  const cols = stdout?.columns ?? 80;
  const maxDetailLen = Math.max(24, cols - 26);
  const badgeInfo = getToolBadgeInfo(name);
  const cleanName = sanitizeUiText(getCleanToolName(name), { singleLine: true });
  const durationText = formatToolDuration(durationMs);

  const isSuccess = status === "success";
  const isError = status === "error";
  const isRunning = status === "running";

  const normalizedError = error
    ? sanitizeUiText(error, { singleLine: true }).replace(/\s+/g, " ").trim()
    : undefined;
  const errorReserve = isError && normalizedError ? Math.min(34, normalizedError.length + 4) : 0;
  const targetMaxLen = Math.max(18, maxDetailLen - errorReserve - (durationText ? durationText.length + 3 : 0));

  const displayTarget = target
    ? truncateText(
        sanitizeUiText(target, { singleLine: true }).replace(/\s+/g, " ").trim(),
        targetMaxLen
      )
    : undefined;
  const displaySummary = summary
    ? truncateText(
        sanitizeUiText(summary, { singleLine: true }).replace(/\s+/g, " ").trim(),
        Math.max(16, Math.min(36, maxDetailLen - 12))
      )
    : undefined;
  const displayError = normalizedError
    ? truncateText(normalizedError, Math.max(18, Math.min(36, maxDetailLen - 16)))
    : undefined;

  return (
    <Box flexDirection="row" marginY={0}>
      <Box marginRight={1} flexShrink={0}>
        {isSuccess && <Text color="green">{symbols.check}</Text>}
        {isError && <Text color="red">{symbols.fail}</Text>}
        {isRunning && <Text color="cyan">{symbols.play}</Text>}
      </Box>

      <Box marginRight={1} flexShrink={0}>
        <Text color={badgeInfo.color} bold>
          {cleanName}
        </Text>
      </Box>

      {displayTarget && (
        <Box marginRight={1} flexShrink={1}>
          <Text color="white">{displayTarget}</Text>
        </Box>
      )}

      {displaySummary && (
        <Box marginRight={1} flexShrink={1}>
          <Text color="gray">({displaySummary})</Text>
        </Box>
      )}

      {isError && displayError && (
        <Box marginRight={1} flexShrink={1}>
          <Text color="red">({displayError})</Text>
        </Box>
      )}

      {durationText && (
        <Box flexShrink={0}>
          <Text color="gray">· {durationText}</Text>
        </Box>
      )}
    </Box>
  );
};

export interface ToolExecutionGroupProps {
  toolCalls: ToolCallRecord[];
  isScrolled?: boolean;
  expanded?: boolean;
  maxVisibleLines?: number;
}

export const ToolExecutionGroup: React.FC<ToolExecutionGroupProps> = ({
  toolCalls,
  expanded = false,
  maxVisibleLines
}) => {
  if (!toolCalls || toolCalls.length === 0) return null;

  if (toolCalls.length <= 2) {
    return (
      <Box flexDirection="column" marginY={0}>
        {toolCalls.map((tc) => (
          <ToolExecutionCard key={tc.id} toolCall={tc} />
        ))}
      </Box>
    );
  }

  const successCount = toolCalls.filter((t) => t.status === "success").length;
  const errorCount = toolCalls.filter((t) => t.status === "error").length;
  const totalDurationMs = toolCalls.reduce((acc, t) => acc + (t.durationMs || 0), 0);
  const totalDurationStr = formatToolDuration(totalDurationMs);

  if (expanded || toolCalls.length <= 3) {
    return (
      <Box flexDirection="column" marginY={0}>
        <Box flexDirection="row" flexWrap="wrap">
          <Box flexShrink={0}><Text color="gray">┌ </Text></Box>
          <Box flexShrink={0}><Text color="cyan" bold>{toolCalls.length} tool calls</Text></Box>
          {totalDurationStr ? <Box flexShrink={0}><Text color="gray"> · {totalDurationStr}</Text></Box> : null}
          <Box flexShrink={0}>
            <Text color="gray">
              {" "}({successCount} succeeded{errorCount > 0 ? `, ${errorCount} failed` : ""})
              {expanded && toolCalls.length > 3 ? " · Ctrl+O collapse" : ""}
            </Text>
          </Box>
        </Box>
        <Box flexDirection="column" marginLeft={1}>
          {toolCalls.map((tc) => (
            <Box key={tc.id} flexDirection="row">
              <Box flexShrink={0}><Text color="gray">│ </Text></Box>
              <ToolExecutionCard toolCall={tc} />
            </Box>
          ))}
        </Box>
        <Box>
          <Text color="gray">└</Text>
        </Box>
      </Box>
    );
  }

  // Tier-1 Smart Collapsing
  const failures = toolCalls.filter((t) => t.status === "error");
  const successes = toolCalls.filter((t) => t.status === "success");

  const isExploration = (name: string) => {
    const l = name.toLowerCase();
    return l.includes("read") || l.includes("search") || l.includes("list") || l.includes("find");
  };

  const isMutation = (name: string) => {
    const l = name.toLowerCase();
    return (
      l.includes("edit") ||
      l.includes("write") ||
      l.includes("delete") ||
      l.includes("patch") ||
      l.includes("create")
    );
  };

  const routineReads = successes.filter((t) => isExploration(t.name) && !isMutation(t.name));
  const mutations = successes.filter((t) => isMutation(t.name));
  const otherSuccesses = successes.filter((t) => !isExploration(t.name) && !isMutation(t.name));

  const explorationSummary = routineReads.length >= 2 ? summarizeExplorations(routineReads) : null;
  const readsToRender = explorationSummary ? [] : routineReads;

  const lineBudget =
    !expanded && maxVisibleLines !== undefined
      ? Math.max(4, maxVisibleLines - 2)
      : undefined;
  const maxVisibleMutations = expanded
    ? mutations.length
    : lineBudget !== undefined
      ? Math.max(1, Math.min(4, lineBudget - 2))
      : 5;
  const maxVisibleCommands = expanded
    ? otherSuccesses.length
    : lineBudget !== undefined
      ? Math.max(1, Math.min(3, Math.floor(lineBudget / 3)))
      : 3;
  const maxVisibleFailures = expanded
    ? failures.length
    : lineBudget !== undefined
      ? Math.max(1, Math.min(3, Math.floor(lineBudget / 3)))
      : 4;

  const visibleMutations = mutations.slice(-maxVisibleMutations);
  const hiddenMutationsCount = Math.max(0, mutations.length - visibleMutations.length);
  const visibleCommands = otherSuccesses.slice(-maxVisibleCommands);
  const hiddenCommandsCount = Math.max(0, otherSuccesses.length - visibleCommands.length);
  const visibleFailures = failures.slice(-maxVisibleFailures);
  const hiddenFailuresCount = Math.max(0, failures.length - visibleFailures.length);

  const hasHiddenDetails = Boolean(
    explorationSummary ||
      hiddenMutationsCount > 0 ||
      hiddenCommandsCount > 0 ||
      hiddenFailuresCount > 0
  );

  return (
    <Box flexDirection="column" marginY={0}>
      <Box flexDirection="row" flexWrap="wrap">
        <Box flexShrink={0}><Text color="gray">┌ </Text></Box>
        <Box flexShrink={0}><Text color="cyan" bold>{toolCalls.length} tool calls</Text></Box>
        {totalDurationStr ? <Box flexShrink={0}><Text color="gray"> · {totalDurationStr}</Text></Box> : null}
        <Box flexShrink={1}>
          <Text color="gray">
            {" "}({successCount} succeeded{errorCount > 0 ? `, ${errorCount} failed` : ""})
            {hasHiddenDetails ? " · Ctrl+O expand" : ""}
          </Text>
        </Box>
      </Box>

      <Box flexDirection="column" marginLeft={1}>
        {/* Summarized routine exploration if 2+ read tools */}
        {explorationSummary && (
          <Box flexDirection="row">
            <Box flexShrink={0}><Text color="gray">│ </Text></Box>
            <Box marginRight={1} flexShrink={0}><Text color="green">{symbols.check}</Text></Box>
            <Box marginRight={1} flexShrink={0}><Text color="cyan" bold>Explored</Text></Box>
            <Box marginRight={1} flexShrink={1}><Text color="white" wrap="wrap">{explorationSummary.description}</Text></Box>
            {explorationSummary.totalDurationMs > 0 && (
              <Box flexShrink={0}><Text color="gray">· {formatToolDuration(explorationSummary.totalDurationMs)}</Text></Box>
            )}
          </Box>
        )}

        {/* Any single read tool that wasn't summarized */}
        {readsToRender.map((tc) => (
          <Box key={tc.id} flexDirection="row">
            <Box flexShrink={0}><Text color="gray">│ </Text></Box>
            <ToolExecutionCard toolCall={tc} />
          </Box>
        ))}

        {/* File mutations (bounded to recent items so Ink viewport never overflows) */}
        {hiddenMutationsCount > 0 && (
          <Box flexDirection="row">
            <Box flexShrink={0}><Text color="gray">│ </Text></Box>
            <Text color="gray">… and {hiddenMutationsCount} earlier file change{hiddenMutationsCount === 1 ? "" : "s"}</Text>
          </Box>
        )}
        {visibleMutations.map((tc) => (
          <Box key={tc.id} flexDirection="row">
            <Box flexShrink={0}><Text color="gray">│ </Text></Box>
            <ToolExecutionCard toolCall={tc} />
          </Box>
        ))}

        {/* Other command executions (capped to recent if many) */}
        {hiddenCommandsCount > 0 && (
          <Box flexDirection="row">
            <Box flexShrink={0}><Text color="gray">│ </Text></Box>
            <Text color="gray">… and {hiddenCommandsCount} earlier command{hiddenCommandsCount === 1 ? "" : "s"}</Text>
          </Box>
        )}
        {visibleCommands.map((tc) => (
          <Box key={tc.id} flexDirection="row">
            <Box flexShrink={0}><Text color="gray">│ </Text></Box>
            <ToolExecutionCard toolCall={tc} />
          </Box>
        ))}

        {/* Failures (spotlighted, capped on massive failure runs) */}
        {hiddenFailuresCount > 0 && (
          <Box flexDirection="row">
            <Box flexShrink={0}><Text color="gray">│ </Text></Box>
            <Text color="gray">… and {hiddenFailuresCount} earlier failure{hiddenFailuresCount === 1 ? "" : "s"}</Text>
          </Box>
        )}
        {visibleFailures.map((tc) => (
          <Box key={tc.id} flexDirection="row">
            <Box flexShrink={0}><Text color="gray">│ </Text></Box>
            <ToolExecutionCard toolCall={tc} />
          </Box>
        ))}
      </Box>

      <Box>
        <Text color="gray">└</Text>
      </Box>
    </Box>
  );
};
