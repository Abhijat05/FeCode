import React from "react";
import { Box, Text, useStdout } from "ink";
import { formatCwd } from "./pathUtils.js";
import { truncateText } from "./AppShell.js";
import { symbols } from "./symbols.js";

export interface HeaderProps {
  projectName?: string;
  providerName?: string;
  modelName?: string;
  cwd?: string;
  status?: string;
  gitBranch?: string | null;
  isGitClean?: boolean;
  runId?: string;
  elapsedMs?: number;
  sessionId?: string;
  compactGit?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  projectName = "fecode",
  providerName,
  modelName,
  cwd = process.cwd(),
  status = "idle",
  gitBranch,
  isGitClean = true,
  runId: _runId,
  elapsedMs,
  sessionId: _sessionId,
  compactGit = false
}) => {
  const getStatusBadge = () => {
    switch (status.toLowerCase()) {
      case "in_progress":
      case "generating":
      case "executing":
      case "running":
        return <Text bold color="green">{symbols.dot} running</Text>;
      case "planning":
        return <Text bold color="cyan">{symbols.dot} planning</Text>;
      case "verifying":
        return <Text bold color="cyan">{symbols.verifying} verifying</Text>;
      case "awaiting_plan_approval":
      case "awaiting_step_approval":
        return <Text bold color="yellow">{symbols.warning} approval required</Text>;
      case "blocked":
        return <Text bold color="red">! blocked</Text>;
      case "recovering":
        return <Text bold color="yellow">{symbols.dot} recovering</Text>;
      case "completed":
        return <Text bold color="green">{symbols.tick} completed</Text>;
      case "failed":
        return <Text bold color="red">{symbols.cross} failed</Text>;
      case "cancelled":
        return <Text bold color="gray">{symbols.cancelled} cancelled</Text>;
      case "idle":
      default:
        return <Text color="gray">{symbols.circle} idle</Text>;
    }
  };

  const { stdout } = useStdout();
  const cols = stdout?.columns ?? 120;
  const formattedCwd = cwd ? formatCwd(cwd) : undefined;
  const displayCwd = formattedCwd
    ? truncateText(formattedCwd, Math.max(18, Math.floor(cols * 0.42)))
    : undefined;
  const modelInfo = providerName && modelName ? `${providerName}:${modelName}` : undefined;

  const formatElapsed = (ms?: number) => {
    if (ms === undefined || ms <= 0) return "";
    const sec = Math.round(ms / 1000);
    if (sec < 60) return `${sec}s`;
    const min = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${min}m ${rem}s`;
  };

  const isStatusActive = (s: string) => {
    const lower = s.toLowerCase();
    return (
      lower === "in_progress" ||
      lower === "generating" ||
      lower === "executing" ||
      lower === "running" ||
      lower === "thinking" ||
      lower === "planning" ||
      lower === "verifying" ||
      lower === "recovering" ||
      lower === "awaiting_plan_approval" ||
      lower === "awaiting_step_approval" ||
      lower === "blocked"
    );
  };

  const branchDisplay = gitBranch ? (
    <Text>
      <Text color="gray">{symbols.branch} </Text>
      <Text color="cyan">{gitBranch}</Text>
      {compactGit ? (
        <Text color={isGitClean ? "green" : "yellow"} bold>
          {" "}{isGitClean ? symbols.check : symbols.dot}
        </Text>
      ) : (
        <>
          <Text color="gray"> {symbols.dot} </Text>
          <Text color={isGitClean ? "green" : "yellow"}>
            {isGitClean ? "clean" : "modified"}
          </Text>
        </>
      )}
    </Text>
  ) : null;

  return (
    <Box
      flexDirection="row"
      justifyContent="space-between"
      width="100%"
      marginBottom={0}
      flexWrap="wrap"
    >
      <Box flexDirection="row" flexWrap="wrap" flexShrink={1}>
        <Box marginRight={1}><Text bold color="cyan">FeCode</Text></Box>
        <Box marginRight={1}><Text bold color="white">{projectName}</Text></Box>
        {branchDisplay && <Box marginRight={1}>{branchDisplay}</Box>}
        {modelInfo && <Box marginRight={1}><Text color="gray">({modelInfo})</Text></Box>}
        {displayCwd && <Box marginRight={1}><Text color="gray">{displayCwd}</Text></Box>}
      </Box>

      <Box flexDirection="row" flexShrink={0}>
        {isStatusActive(status) && elapsedMs !== undefined && elapsedMs > 0 && (
          <Text color="gray">{formatElapsed(elapsedMs)} </Text>
        )}
        {getStatusBadge()}
      </Box>
    </Box>
  );
};
