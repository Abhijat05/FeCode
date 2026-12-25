import React, { useState } from "react";
import { Box, Text, useInput, useStdout } from "ink";
import { truncateText } from "./AppShell.js";
import { symbols } from "./symbols.js";

export interface HistoricalRunItem {
  runId: string;
  status: string;
  userRequestSummary?: string;
  durationMs?: number;
  startedAt?: number;
  projectId?: string;
}

export interface RunHistoryViewProps {
  runs?: HistoricalRunItem[];
  formattedOutput?: string;
  projectId?: string;
  isAll?: boolean;
  terminalRows?: number;
  terminalColumns?: number;
  pageSize?: number;
}

export const RunHistoryView: React.FC<RunHistoryViewProps> = ({
  runs = [],
  formattedOutput,
  projectId,
  isAll = false,
  terminalRows,
  terminalColumns,
  pageSize
}) => {
  const { stdout } = useStdout();
  const stdoutRows = terminalRows ?? stdout?.rows ?? 24;
  const stdoutCols = terminalColumns ?? stdout?.columns ?? 80;
  const innerCols = Math.max(24, stdoutCols - 4);

  const formattedLines = formattedOutput ? formattedOutput.split(/\r?\n/) : [];
  const maxFormattedLines = Math.max(4, stdoutRows - 8);
  const maxFormattedOffset = Math.max(0, formattedLines.length - maxFormattedLines);

  const calculatedPageSize =
    pageSize ?? Math.max(4, Math.min(10, Math.floor(stdoutRows - 12)));

  const [page, setPage] = useState(1);
  const [textOffset, setTextOffset] = useState(0);
  const totalPages = Math.max(1, Math.ceil(runs.length / calculatedPageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const pagedRuns = runs.slice(
    (currentPage - 1) * calculatedPageSize,
    currentPage * calculatedPageSize
  );

  useInput((_input, key) => {
    if (formattedOutput) {
      if (maxFormattedOffset > 0) {
        if (key.upArrow || key.pageUp) {
          const step = key.pageUp ? Math.max(1, maxFormattedLines - 1) : 1;
          setTextOffset((prev) => Math.max(0, prev - step));
        } else if (key.downArrow || key.pageDown) {
          const step = key.pageDown ? Math.max(1, maxFormattedLines - 1) : 1;
          setTextOffset((prev) => Math.min(maxFormattedOffset, prev + step));
        }
      }
      return;
    }

    if (key.upArrow || key.leftArrow || key.pageUp) {
      setPage((prev) => Math.max(1, prev - 1));
    } else if (key.downArrow || key.rightArrow || key.pageDown) {
      setPage((prev) => Math.min(totalPages, prev + 1));
    }
  });

  if (formattedOutput) {
    const safeOffset = Math.min(textOffset, maxFormattedOffset);
    const visibleLines = formattedLines.slice(safeOffset, safeOffset + maxFormattedLines);
    return (
      <Box
        flexDirection="column"
        borderStyle="round"
        borderColor="cyan"
        paddingX={1}
        marginY={stdoutRows <= 24 ? 0 : 1}
      >
        <Box marginBottom={0} justifyContent="space-between" flexWrap="wrap" columnGap={1}>
          <Text bold color="cyan">Recent Runs</Text>
          {maxFormattedOffset > 0 && (
            <Text color="yellow">
              Lines {safeOffset + 1}–{Math.min(formattedLines.length, safeOffset + maxFormattedLines)} of {formattedLines.length} [↑/↓ or PgUp/PgDn]
            </Text>
          )}
        </Box>
        <Text color="white" wrap="wrap">{visibleLines.join("\n")}</Text>
      </Box>
    );
  }

  const getStatusDisplay = (status: string) => {
    switch (status.toLowerCase()) {
      case "completed":
      case "done":
        return <Text color="green">{symbols.check} DONE</Text>;
      case "failed":
      case "error":
        return <Text color="red">{symbols.fail} FAILED</Text>;
      case "cancelled":
      case "cancel":
        return <Text color="gray">{symbols.cancelled} CANCEL</Text>;
      case "running":
      case "executing":
        return <Text color="yellow">{symbols.dot} RUNNING</Text>;
      case "blocked":
        return <Text color="red">{symbols.alert} BLOCKED</Text>;
      default:
        return <Text color="gray">○ {status.toUpperCase()}</Text>;
    }
  };

  const formatDuration = (ms?: number) => {
    if (!ms) return "0s";
    const sec = Math.round(ms / 1000);
    if (sec < 60) return `${sec}s`;
    const min = Math.floor(sec / 60);
    const remSec = sec % 60;
    return `${min}m ${remSec}s`;
  };

  const statusWidth = innerCols < 50 ? 10 : 11;
  const timeWidth = innerCols < 50 ? 6 : 8;

  return (
    <Box
      flexDirection="column"
      borderStyle="single"
      borderColor="cyan"
      paddingX={1}
      marginY={stdoutRows <= 24 ? 0 : 1}
    >
      <Box marginBottom={0} flexWrap="wrap">
        <Text bold color="cyan">
          Recent Runs{isAll ? " (All Projects)" : projectId ? ` (${projectId})` : ""}
        </Text>
      </Box>

      {runs.length === 0 ? (
        <Box marginTop={1}>
          <Text color="gray" wrap="wrap">
            {isAll
              ? "No recorded historical runs found."
              : "No recorded historical runs found for this project."}
          </Text>
        </Box>
      ) : (
        <Box flexDirection="column" marginTop={1}>
          <Box marginBottom={0}>
            <Box width={statusWidth} flexShrink={0}>
              <Text bold color="gray">STATUS</Text>
            </Box>
            <Box flexGrow={1} flexShrink={1} marginRight={1}>
              <Text bold color="gray">REQUEST / TASK</Text>
            </Box>
            <Box width={timeWidth} flexShrink={0} justifyContent="flex-end">
              <Text bold color="gray">TIME</Text>
            </Box>
          </Box>
          {pagedRuns.map((r, idx) => {
            const rawSummary = r.userRequestSummary || "Untitled task";
            const inlineSummarySpace =
              innerCols - statusWidth - timeWidth - 2 - r.runId.length - 1;
            const useStackedLayout = inlineSummarySpace < 12;

            if (useStackedLayout) {
              const stackedSummaryBudget = Math.max(
                14,
                innerCols - statusWidth - 1
              );
              const displaySummary = truncateText(rawSummary, stackedSummaryBudget);
              return (
                <Box key={`run-${r.runId || idx}`} flexDirection="column" marginTop={idx > 0 ? 0 : 0}>
                  <Box flexDirection="row">
                    <Box width={statusWidth} flexShrink={0}>
                      {getStatusDisplay(r.status)}
                    </Box>
                    <Box flexGrow={1} flexShrink={1} marginRight={1}>
                      <Text color="gray" dimColor wrap="wrap">{r.runId}</Text>
                    </Box>
                    <Box width={timeWidth} flexShrink={0} justifyContent="flex-end">
                      <Text color="gray">{formatDuration(r.durationMs)}</Text>
                    </Box>
                  </Box>
                  <Box marginLeft={statusWidth}>
                    <Text color="white" wrap="wrap">{displaySummary}</Text>
                  </Box>
                </Box>
              );
            }

            const displaySummary = truncateText(
              rawSummary,
              Math.min(60, inlineSummarySpace)
            );
            return (
              <Box key={`run-${r.runId || idx}`} flexDirection="row">
                <Box width={statusWidth} flexShrink={0}>
                  {getStatusDisplay(r.status)}
                </Box>
                <Box flexGrow={1} flexShrink={1} marginRight={1}>
                  <Box flexShrink={0}>
                    <Text color="gray" dimColor>{r.runId} </Text>
                  </Box>
                  <Box flexShrink={1}>
                    <Text color="white" wrap="truncate-end">
                      {displaySummary}
                    </Text>
                  </Box>
                </Box>
                <Box width={timeWidth} flexShrink={0} justifyContent="flex-end">
                  <Text color="gray">{formatDuration(r.durationMs)}</Text>
                </Box>
              </Box>
            );
          })}
        </Box>
      )}

      {totalPages > 1 && (
        <Box marginTop={1} flexWrap="wrap">
          <Text color="yellow" wrap="wrap">
            Showing {(currentPage - 1) * calculatedPageSize + 1}–
            {Math.min(currentPage * calculatedPageSize, runs.length)} of {runs.length} runs (Page {currentPage} of {totalPages})
            {"  "}[↑/↓ or PgUp/PgDn] Navigate pages
          </Text>
        </Box>
      )}

      <Box marginTop={1} flexWrap="wrap" columnGap={2}>
        <Text color="gray">
          Inspect: <Text color="cyan">/run &lt;id&gt;</Text>
        </Text>
        <Text color="gray">
          Resume: <Text color="cyan">/resume &lt;id&gt;</Text>
        </Text>
        {!isAll && (
          <Text color="gray">
            All projects: <Text color="cyan">/runs --all</Text>
          </Text>
        )}
      </Box>
    </Box>
  );
};
