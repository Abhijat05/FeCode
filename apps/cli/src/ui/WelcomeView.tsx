import React from "react";
import { Box, Text, useStdout } from "ink";
import { formatCwd } from "./pathUtils.js";
import { CLI_VERSION_DISPLAY, getPrereleaseNotice, isPrereleaseVersion } from "../version.js";
import { symbols } from "./symbols.js";

export interface WelcomeViewProps {
  version?: string;
  projectName?: string;
  modelName?: string;
  providerName?: string;
  cwd?: string;
  gitBranch?: string | null;
  columns?: number;
  terminalRows?: number;
  compact?: boolean;
}

export const WelcomeView: React.FC<WelcomeViewProps> = ({
  version = CLI_VERSION_DISPLAY,
  projectName,
  modelName,
  providerName,
  cwd = process.cwd(),
  gitBranch,
  columns: explicitColumns,
  terminalRows: explicitRows,
  compact = false
}) => {
  const { stdout } = useStdout();
  const cols = explicitColumns ?? stdout?.columns ?? 80;
  const rows = explicitRows ?? stdout?.rows ?? 24;

  const isPrerelease = isPrereleaseVersion(version);
  const prereleaseNotice = getPrereleaseNotice(version);

  const displayModel =
    providerName && modelName
      ? `${providerName}:${modelName}`
      : modelName || providerName || "default";

  // Micro-banner for narrow viewports (< 65 cols) or very short terminals (< 20 rows)
  if (cols < 65 || rows < 20) {
    return (
      <Box flexDirection="column" marginY={1}>
        <Box>
          <Text bold color="cyan">
            FE ›
          </Text>
          <Text bold color="white">
            {" "}
            FeCode Agent {version}
          </Text>
          {isPrerelease && (
            <Text bold color="yellow"> [prerelease]</Text>
          )}
          <Text color="gray"> ({displayModel})</Text>
        </Box>
        {isPrerelease && !compact && rows >= 20 && (
          <Box marginTop={0}>
            <Text color="yellow">{symbols.warning} Prerelease — not stable (fecode-cli@latest)</Text>
          </Box>
        )}
        <Box marginTop={0}>
          <Text color="gray">{formatCwd(cwd)}</Text>
          {gitBranch && (
            <Text color="cyan"> ⎇ {gitBranch}</Text>
          )}
        </Box>
        <Box marginTop={1} flexDirection="column">
          <Text color="gray">Tips: /help · /plan · /git · ?</Text>
        </Box>
      </Box>
    );
  }

  const logoLines = [
    "  ███████╗███████╗",
    "  ██╔════╝██╔════╝",
    "  █████╗  █████╗  ",
    "  ██╔══╝  ██╔══╝  ",
    "  ██║     ███████╗",
    "  ╚═╝     ╚══════╝"
  ];

  const infoLines = [
    <Text key="info-0">
      <Text bold color="white">FeCode Agent </Text>
      <Text color={isPrerelease ? "yellow" : "cyan"}>{version}</Text>
      {isPrerelease && (
        <Text bold color="yellow"> [prerelease]</Text>
      )}
    </Text>,
    <Text key="info-1" color="gray">
      Autonomous Pair Programmer
    </Text>,
    <Text key="info-2">
      <Text color="gray">Model: </Text>
      <Text color="whiteBright">{displayModel}</Text>
    </Text>,
    <Text key="info-3">
      <Text color="gray">Dir:   </Text>
      <Text color="white">{formatCwd(cwd)}</Text>
      {gitBranch && (
        <Text color="cyan">  ⎇ {gitBranch}</Text>
      )}
    </Text>,
    projectName ? (
      <Text key="info-4">
        <Text color="gray">Proj:  </Text>
        <Text color="white">{projectName}</Text>
      </Text>
    ) : (
      <Text key="info-4" color="gray" dimColor>
        Ready for tasks
      </Text>
    ),
    ...(prereleaseNotice && !compact
      ? [
          <Text key="info-5" color="yellow">
            {symbols.warning}{" "}
            {cols >= 78 ? prereleaseNotice : "Prerelease — not a stable release"}
          </Text>
        ]
      : [])
  ];

  return (
    <Box flexDirection="column" marginY={1}>
      {/* Side-by-side logo & metadata block */}
      <Box flexDirection="row">
        <Box flexDirection="column" marginRight={3}>
          {logoLines.map((line, idx) => (
            <Text key={`logo-${idx}`} color="cyan" bold>
              {line}
            </Text>
          ))}
        </Box>
        <Box flexDirection="column" justifyContent="center">
          {infoLines.map((item, idx) => (
            <Box key={`info-box-${idx}`}>{item}</Box>
          ))}
        </Box>
      </Box>

      {/* Suggested quick actions & tips (omitted in compact mode or when screen space is tight) */}
      {!compact && rows > 22 && (
        <Box flexDirection="column" marginTop={1}>
          <Text color="gray" bold>
            Tips:
          </Text>
          {[
            { cmd: "/help", desc: "List commands & shortcuts" },
            { cmd: "/plan", desc: "Generate execution plan before touching code" },
            { cmd: "/git", desc: "Inspect workspace status & modified files" },
            { cmd: "?", desc: "Quick shortcut palette" }
          ].map((tip) => (
            <Box key={tip.cmd} marginLeft={1}>
              <Box width={10} flexShrink={0}>
                <Text color="cyan" bold>
                  • {tip.cmd}
                </Text>
              </Box>
              <Text color="gray">{tip.desc}</Text>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
};
