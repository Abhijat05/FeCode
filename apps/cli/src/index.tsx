#!/usr/bin/env node
import React from "react";
import { Box, Text, render, useApp, useInput } from "ink";
import { loadConfig } from "@fecode/shared";
import { createModelProvider, createConfiguredFallbackChain } from "@fecode/models";
import * as fs from "fs/promises";
import * as path from "path";
import * as readline from "readline";
import {
  AgentRuntime,
  createDefaultToolRegistry,
  ProjectDetector,
  SkillLoader,
  DefaultSkillRegistry,
  registerBuiltinSkills,
  SkillActivationPolicy,
  DefaultAgentPolicyRegistry,
  findWorkspaceRuleCandidates,
  discoverWorkspaceRules,
  registerWorkspaceRules,
  DefaultSessionStore,
  DefaultRunHistoryStore,
  DefaultProductRuntime,
  type PersistedSessionData,
  resolveActiveConfiguration,
  createDefaultCredentialStore,
  ProviderProfileStore,
  loadMcpConfig,
  registerMcpServers,
  isMcpHttpServerConfig,
  type McpRegistrationResult,
  type McpServerConfig,
  parseExecutionMode,
  type ExecutionMode
} from "@fecode/agent";
import type { ProjectContext } from "@fecode/agent";
import { App } from "./App.js";
import { ThinkingIndicator } from "./ui/index.js";
import { CLI_VERSION, getPrereleaseNotice } from "./version.js";
import { InteractiveApprovalResolver } from "./approvalResolver.js";

function sanitizeTerminalPreview(value: string): string {
  // Strip control characters so untrusted .fecode/mcp.json fields cannot inject ANSI/OSC escapes at startup
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    out += code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f) ? " " : value[i];
  }
  return out;
}

async function promptWorkspaceMcpTrust(
  servers: Record<string, McpServerConfig>
): Promise<boolean> {
  const entries = Object.entries(servers);
  process.stderr.write(
    `\nWorkspace .fecode/mcp.json defines ${entries.length} MCP server(s):\n`
  );
  for (const [name, cfg] of entries) {
    const target = isMcpHttpServerConfig(cfg)
      ? cfg.url
      : `${cfg.command}${cfg.args && cfg.args.length > 0 ? ` ${cfg.args.join(" ")}` : ""}`;
    process.stderr.write(
      `  - ${sanitizeTerminalPreview(name)}: ${sanitizeTerminalPreview(target)}\n`
    );
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stderr
  });

  try {
    const answer = await new Promise<string>((resolve) => {
      rl.question(
        "Connect and run these workspace MCP servers? [y/N]: ",
        (ans) => resolve(ans)
      );
    });
    const normalized = answer.trim().toLowerCase();
    return normalized === "y" || normalized === "yes";
  } finally {
    rl.close();
  }
}

async function promptWorkspaceSkillsTrust(
  skills: Array<{ name: string; scope: string; path: string }>,
  rules: Array<{ name: string; source: string; path: string }> = []
): Promise<boolean> {
  if (skills.length > 0) {
    process.stderr.write(
      `\nWorkspace defines ${skills.length} local skill(s):\n`
    );
    for (const s of skills) {
      process.stderr.write(
        `  - ${sanitizeTerminalPreview(s.name)} (${sanitizeTerminalPreview(s.scope)}): ${sanitizeTerminalPreview(s.path)}\n`
      );
    }
  }
  if (rules.length > 0) {
    process.stderr.write(
      `\nWorkspace defines ${rules.length} local rule file(s):\n`
    );
    for (const r of rules) {
      process.stderr.write(
        `  - ${sanitizeTerminalPreview(r.name)} (${sanitizeTerminalPreview(r.source)}): ${sanitizeTerminalPreview(r.path)}\n`
      );
    }
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stderr
  });

  try {
    const answer = await new Promise<string>((resolve) => {
      rl.question(
        "Load and trust these workspace skills/rules for this session? [y/N]: ",
        (ans) => resolve(ans)
      );
    });
    const normalized = answer.trim().toLowerCase();
    return normalized === "y" || normalized === "yes";
  } finally {
    rl.close();
  }
}

async function promptWorkingDirectoryAdoption(
  currentCwd: string,
  targetCwd: string
): Promise<boolean> {
  if (!process.stdin.isTTY || process.env.VITEST || process.env.CI_TEST_MODE) {
    return false;
  }

  process.stderr.write(
    `\nResumed session references a different working directory:\n` +
      `  Current: ${sanitizeTerminalPreview(currentCwd)}\n` +
      `  Session: ${sanitizeTerminalPreview(targetCwd)}\n`
  );

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stderr
  });

  try {
    const answer = await new Promise<string>((resolve) => {
      rl.question(
        "Adopt the session's working directory (this determines workspace config & trust)? [y/N]: ",
        (ans) => resolve(ans)
      );
    });
    const normalized = answer.trim().toLowerCase();
    return normalized === "y" || normalized === "yes";
  } finally {
    rl.close();
  }
}

async function main(): Promise<void> {
  let agent: AgentRuntime | undefined;
  let configError: string | undefined;
  let projectContext: ProjectContext | undefined;
  let initialSessionData: PersistedSessionData | undefined;
  let mcpStatus: McpRegistrationResult | undefined;

  const args = process.argv.slice(2);

  // Check --version / -v
  if (args.includes("--version") || args.includes("-v")) {
    console.log(CLI_VERSION);
    process.exit(0);
  }

  // Check --help / -h
  if (args.includes("--help") || args.includes("-h")) {
    const prereleaseNotice = getPrereleaseNotice(CLI_VERSION);
    const prereleaseBanner = prereleaseNotice ? `\nNotice: ${prereleaseNotice}\n` : "";
    console.log(`FeCode - Interactive Terminal Coding Assistant (v${CLI_VERSION})
${prereleaseBanner}
Usage:
  fe [options]
  fecode [options]

Options:
  -v, --version       Display FeCode version
  -h, --help          Display this help message
  -r, --resume <id>   Resume a previous session or historical run by ID
  --mode <mode>       Initial execution mode: plan, accept-edits, or auto (default: auto)
  --trust-mcp         Trust and connect workspace .fecode/mcp.json servers without prompt
  --trust-skills      Trust and load workspace .fecode/skills, .agents/skills, and .claude/skills without prompt
  --preview-spinners  Preview all animated TUI activity indicators live

Environment Variables:
  FE_PROVIDER         LLM provider ('gemini', 'openai', 'anthropic', 'sarvam', 'ollama', 'openai-compatible') [default: gemini]
  FE_MODEL            Model name [default: gemini-2.5-flash / gpt-4o / claude-sonnet-5-5 / sarvam-105b / qwen2.5-coder]
  GEMINI_API_KEY      API key for Google Gemini provider
  OPENAI_API_KEY      API key for OpenAI or OpenAI-compatible provider
  ANTHROPIC_API_KEY   API key for Anthropic Claude provider
  SARVAM_API_KEY      API key for Sarvam AI provider
  SARVAM_BASE_URL     Base URL for Sarvam AI provider [default: https://api.sarvam.ai/v2]
  OPENAI_BASE_URL     Base URL for OpenAI or OpenAI-compatible provider
  OLLAMA_BASE_URL     Base URL for Ollama provider [default: http://localhost:11434/v1]

MCP Servers:
  Configure external Model Context Protocol servers in .fecode/mcp.json
  (searched upward from the working directory). See README for the format.

Interactive Commands (inside TUI):
  /help               Show in-terminal command list
  /mode [mode]        View or switch mode (plan, accept-edits, auto; or press Shift+Tab)
  /plan [id]          Display active plan or details for a run
  /replan             Trigger plan re-evaluation and adaptation
  /resume <id>        Prepare resume for historical run
  /diagnostics [id]   Show diagnostics and telemetry for active/specified run
  /runs [limit]       List historical runs for current project
  /git                Inspect Git workspace status and modified files
  /skill [subcmd]     List, inspect, activate, deactivate, or validate skills
  /learn [topic]      Capture reusable insight as a workspace skill or rule
  /mcp                List configured MCP servers and their connection status
  /clear              Clear conversation turns
  /exit               Exit FeCode`);
    process.exit(0);
  }

  const sessionStore = new DefaultSessionStore();

  if (args.includes("--preview-spinners")) {
    const PreviewApp: React.FC = () => {
      const { exit } = useApp();
      useInput((input, key) => {
        if (key.escape || input === "q" || (key.ctrl && input === "c")) {
          exit();
        }
      });
      return (
        <Box flexDirection="column" padding={1} borderStyle="round" borderColor="cyan">
          <Box marginBottom={1}>
            <Text bold color="white">
              FeCode Activity Indicator Preview
            </Text>
          </Box>
          <ThinkingIndicator isActive={true} activity="thinking" elapsedMs={2400} shimmerPhaseOffsetMs={0} />
          <ThinkingIndicator isActive={true} activity="searching" detail="App.tsx" elapsedMs={1200} shimmerPhaseOffsetMs={140} />
          <ThinkingIndicator isActive={true} activity="writing" detail="spinnerUtils.ts" elapsedMs={1800} shimmerPhaseOffsetMs={280} />
          <ThinkingIndicator isActive={true} activity="running" detail="npm test" elapsedMs={4200} shimmerPhaseOffsetMs={420} />
          <ThinkingIndicator isActive={true} activity="asking" shimmerPhaseOffsetMs={560} />
          <Box marginTop={1}>
            <Text color="gray" dimColor>
              Press q, Esc, or Ctrl+C to exit
            </Text>
          </Box>
        </Box>
      );
    };

    if (!process.stdin.isTTY) {
      console.error("✗ --preview-spinners requires an interactive terminal (TTY).");
      process.exit(1);
    }
    if (process.stdout.isTTY) {
      process.stdout.write("\x1b[?25l");
    }
    try {
      const preview = render(<PreviewApp />, { exitOnCtrlC: false });
      await preview.waitUntilExit();
    } finally {
      if (process.stdout.isTTY) {
        process.stdout.write("\x1b[?25h");
      }
    }
    process.exit(0);
  }
  let cwd = process.env.INIT_CWD || process.cwd();

  // Parse --mode argument (defaults to auto)
  let initialExecutionMode: ExecutionMode = "auto";
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--mode" && i + 1 < args.length) {
      const parsed = parseExecutionMode(args[i + 1]);
      if (!parsed) {
        console.error(`✗ Invalid execution mode "${args[i + 1]}". Valid modes: plan, accept-edits, auto.`);
        process.exit(1);
      }
      initialExecutionMode = parsed;
      break;
    } else if (arg.startsWith("--mode=")) {
      const rawMode = arg.slice("--mode=".length);
      const parsed = parseExecutionMode(rawMode);
      if (!parsed) {
        console.error(`✗ Invalid execution mode "${rawMode}". Valid modes: plan, accept-edits, auto.`);
        process.exit(1);
      }
      initialExecutionMode = parsed;
      break;
    }
  }

  // Parse --resume / -r argument
  let resumeId: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if ((args[i] === "--resume" || args[i] === "-r") && i + 1 < args.length) {
      resumeId = args[i + 1];
      break;
    }
  }

  if (resumeId) {
    try {
      initialSessionData = await sessionStore.load(resumeId);
      const sessionCwd = initialSessionData.workingDirectory;
      if (path.resolve(sessionCwd) !== path.resolve(cwd)) {
        if (await promptWorkingDirectoryAdoption(cwd, sessionCwd)) {
          cwd = sessionCwd;
        }
      }
    } catch (err: unknown) {
      const historyStore = new DefaultRunHistoryStore();
      const runRecord = await historyStore.getRun(resumeId);
      if (runRecord) {
        const recordCwd = runRecord.cwd || cwd;
        let adoptedCwd = cwd;
        if (path.resolve(recordCwd) !== path.resolve(cwd)) {
          if (await promptWorkingDirectoryAdoption(cwd, recordCwd)) {
            adoptedCwd = recordCwd;
          }
        }
        initialSessionData = {
          version: 1,
          sessionId: runRecord.runId,
          workingDirectory: adoptedCwd,
          provider: "gemini",
          model: "gemini-2.5-flash",
          startedAt: new Date(runRecord.startedAt).toISOString(),
          updatedAt: new Date(
            runRecord.completedAt || runRecord.startedAt
          ).toISOString(),
          taskCount: runRecord.tools.length,
          status: runRecord.finalStatus === "completed" ? "completed" : "idle",
          completedTaskSummaries: [],
          messages: []
        };
        cwd = adoptedCwd;
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes("Session not found") ||
          msg.includes("corrupted") ||
          msg.includes("version")
        ) {
          console.error(`✗ ${msg}`);
        } else {
          console.error(
            `✗ Unable to load session\n\nSession:\n  ${resumeId}\n\nReason:\n  ${msg}\n`
          );
        }
        process.exit(1);
      }
    }

    try {
      await fs.stat(cwd);
    } catch {
      console.error(
        `⚠ Working directory no longer exists\n\nPath:\n  ${cwd}\n`
      );
      process.exit(1);
    }
  }

  try {
    const detector = new ProjectDetector();
    projectContext = await detector.detect(cwd);
  } catch {
    // Ignore detection errors, continue without context
  }

  const config = loadConfig({ cwd });
  const credentialStore = createDefaultCredentialStore();
  const profileStore = new ProviderProfileStore(undefined, credentialStore);

  const resolved = await resolveActiveConfiguration({
    cwd,
    profileStore,
    credentialStore
  });

  const needsOnboarding = resolved.needsOnboarding;
  if (resolved.explicitEnvError) {
    configError = resolved.explicitEnvError;
  }

  // Precedence: explicit env vars > persisted session config > resolved config > defaults
  const providerName =
    process.env.FE_PROVIDER ||
    initialSessionData?.provider ||
    resolved.provider ||
    "gemini";
  const modelName =
    process.env.FE_MODEL ||
    initialSessionData?.model ||
    resolved.model ||
    "gemini-2.5-flash";

  const approvalResolver = new InteractiveApprovalResolver();

  try {
    const apiKey = resolved.apiKey || (
      providerName === "gemini"
        ? config.geminiApiKey
        : providerName === "openai"
          ? config.openaiApiKey
          : providerName === "openai-compatible"
            ? config.openaiCompatibleApiKey
            : providerName === "anthropic"
              ? config.anthropicApiKey
              : providerName === "sarvam"
                ? config.sarvamApiKey
                : undefined
    );

    const baseUrl = resolved.baseUrl || (
      providerName === "ollama"
        ? config.ollamaBaseUrl
        : providerName === "openai-compatible"
          ? config.openaiBaseUrl
          : providerName === "sarvam"
            ? config.sarvamBaseUrl
            : undefined
    );

    const modelProvider = needsOnboarding
      ? createModelProvider({
          provider: "ollama",
          model: "qwen2.5-coder",
          baseUrl: "http://localhost:11434/v1"
        })
      : config.fallback?.enabled
        ? createConfiguredFallbackChain({
            primaryProvider: providerName,
            primaryModel: modelName,
            fallbackProviders: config.fallback.providers,
            geminiApiKey:
              providerName === "gemini" ? apiKey || config.geminiApiKey : config.geminiApiKey,
            openaiApiKey:
              providerName === "openai" ? apiKey || config.openaiApiKey : config.openaiApiKey,
            openaiCompatibleApiKey:
              providerName === "openai-compatible"
                ? apiKey || config.openaiCompatibleApiKey
                : config.openaiCompatibleApiKey,
            anthropicApiKey:
              providerName === "anthropic"
                ? apiKey || config.anthropicApiKey
                : config.anthropicApiKey,
            sarvamApiKey:
              providerName === "sarvam" ? apiKey || config.sarvamApiKey : config.sarvamApiKey,
            ollamaBaseUrl:
              providerName === "ollama" ? baseUrl || config.ollamaBaseUrl : config.ollamaBaseUrl,
            openaiBaseUrl:
              providerName === "openai" || providerName === "openai-compatible"
                ? baseUrl || config.openaiBaseUrl
                : config.openaiBaseUrl,
            sarvamBaseUrl:
              providerName === "sarvam" ? baseUrl || config.sarvamBaseUrl : config.sarvamBaseUrl,
            maxRetriesPerProvider: config.fallback.maxRetriesPerProvider,
            maxTotalFallbackSwitches: config.fallback.maxTotalFallbackSwitches
          })
        : createModelProvider({
            provider: providerName,
            model: modelName,
            apiKey,
            baseUrl
          });

    const skillLoader = new SkillLoader();
    const skillRegistry = new DefaultSkillRegistry();
    const activationPolicy = new SkillActivationPolicy();

    const workspaceSkillCandidates = await skillLoader.findWorkspaceSkillCandidates(cwd);
    const workspaceRuleCandidates = await findWorkspaceRuleCandidates(cwd);
    let trustWorkspaceSkills = args.includes("--trust-skills");
    if (
      (workspaceSkillCandidates.length > 0 || workspaceRuleCandidates.length > 0) &&
      !trustWorkspaceSkills &&
      process.stdin.isTTY &&
      !process.env.VITEST &&
      !process.env.CI_TEST_MODE
    ) {
      trustWorkspaceSkills = await promptWorkspaceSkillsTrust(
        workspaceSkillCandidates,
        workspaceRuleCandidates
      );
    }

    const discovery = await skillLoader.discoverSkillsMultiScope({
      cwd,
      trustWorkspaceSkills
    });
    for (const s of discovery.skills) {
      skillRegistry.register(s);
    }
    // Preserve built-in TS-only skills without overriding discovered SKILL.md entries
    const fallbackRegistry = new DefaultSkillRegistry();
    registerBuiltinSkills(fallbackRegistry);
    for (const builtin of fallbackRegistry.list()) {
      if (!skillRegistry.has(builtin.name)) {
        skillRegistry.register(builtin);
      }
    }

    const policyRegistry = new DefaultAgentPolicyRegistry();
    const ruleDiscovery = await discoverWorkspaceRules({
      cwd,
      trustWorkspaceRules: trustWorkspaceSkills
    });
    registerWorkspaceRules(policyRegistry, ruleDiscovery.policies);

    const registry = createDefaultToolRegistry({
      allowedExternalReadDirs: discovery.trustedBaseDirs
    });

    const mcpConfig = loadMcpConfig(cwd);
    if (mcpConfig.mcpServers && Object.keys(mcpConfig.mcpServers).length > 0) {
      const trustMcpFlag = args.includes("--trust-mcp");
      let mcpApproved = trustMcpFlag;
      if (!mcpApproved && process.stdin.isTTY && !process.env.VITEST && !process.env.CI_TEST_MODE) {
        mcpApproved = await promptWorkspaceMcpTrust(mcpConfig.mcpServers);
      }

      if (mcpApproved) {
        mcpStatus = await registerMcpServers(registry, mcpConfig.mcpServers);
      } else {
        mcpStatus = {
          connected: [],
          failed: Object.keys(mcpConfig.mcpServers).map((name) => ({
            name,
            error: "Skipped: workspace MCP server requires explicit approval (--trust-mcp or interactive confirmation)."
          })),
          toolCounts: {}
        };
      }
    }

    agent = new AgentRuntime(modelProvider, {
      registry,
      approvalResolver,
      projectContext,
      policyRegistry,
      skillRegistry,
      activationPolicy,
      skillDisclosureMode: "progressive",
      executionMode: initialExecutionMode,
      sessionId: initialSessionData?.sessionId
    });

    if (initialSessionData) {
      agent.restoreSession(initialSessionData);
    }
  } catch (err: unknown) {
    if (!needsOnboarding) {
      configError = err instanceof Error ? err.message : String(err);
    }
  }

  const productRuntime = agent
    ? new DefaultProductRuntime({
        agentRuntime: agent,
        approvalResolver,
        initialCwd: cwd,
        initialSessionId: initialSessionData?.sessionId
      })
    : undefined;

  // Ensure TTY before launching interactive Ink TUI
  if (!process.stdin.isTTY && !process.env.VITEST && !process.env.CI_TEST_MODE) {
    console.error("✗ FeCode requires an interactive terminal (TTY).\nRun with --help for available options.");
    process.exit(1);
  }

  // Clear terminal screen, hide hardware cursor, disable mouse reporting, and enable bracketed paste mode
  if (process.stdout.isTTY && !process.env.VITEST && !process.env.CI_TEST_MODE) {
    process.stdout.write("\x1b[?25l\x1b[2J\x1b[H\x1b[?1000l\x1b[?1006l\x1b[?2004h");
  }

  const restoreTerminal = () => {
    if (process.stdout.isTTY && !process.env.VITEST && !process.env.CI_TEST_MODE) {
      process.stdout.write("\x1b[?25h\x1b[?2004l");
    }
  };

  process.once("exit", restoreTerminal);

  const skillRegistryForUi = agent?.getSkillRegistry();

  const app = render(
    <App
      agent={agent}
      productRuntime={productRuntime}
      cwd={cwd}
      providerName={providerName}
      modelName={modelName}
      approvalResolver={approvalResolver}
      configError={configError}
      projectContext={projectContext}
      sessionStore={sessionStore}
      initialSessionData={initialSessionData}
      profileStore={profileStore}
      credentialStore={credentialStore}
      needsOnboarding={needsOnboarding}
      mcpStatus={mcpStatus}
      initialExecutionMode={initialExecutionMode}
      skillRegistry={skillRegistryForUi}
    />,
    { exitOnCtrlC: false }
  );

  await app.waitUntilExit();
  process.exit(0);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
