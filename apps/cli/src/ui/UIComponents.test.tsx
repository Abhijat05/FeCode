import { describe, it, expect } from "vitest";
import { Box } from "ink";
import { render } from "ink-testing-library";
import {
  Header,
  StatusBar,
  AppShell,
  TaskInput,
  PlanStep,
  PlanView,
  ExecutionView,
  ExecutionTimeline,
  ApprovalPrompt,
  RiskNotice,
  BlockedView,
  RecoveryView,
  ReplanView,
  ResumeView,
  DiagnosticsView,
  RunHistoryView,
  WorkspaceStatus,
  HelpView,
  ThinkingIndicator,
  MessageBubble,
  TurnView,
  CommandPalette,
  ProgressBar,
  CurrentStepView,
  getTerminalLayout,
  truncateText,
  createRule,
  ThinkingBlock,
  WelcomeView,
  formatCwd,
  getGlobalSpinnerFrame,
  getActivityDisplayLabel,
  getActivitySpinnerFrame,
  getShimmerOffset,
  interpolateHexColor,
  getCharShimmerWeight,
  getShimmerCharStyle,
  isColorDisabled,
  resolveActivityState,
  KeymapView,
  ModalChoicePrompt
} from "./index.js";
import type { CommandDef } from "../commands.js";
import { CLI_VERSION_DISPLAY } from "../version.js";
import { getRiskColor } from "./toolBadgingUtils.js";

describe("ThinkingBlock", () => {
  it("renders thinking summary with duration and token count", () => {
    const { lastFrame } = render(
      <ThinkingBlock durationMs={3200} tokenCount={291} summary="Analyzing the Failure" />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("⟳");
    expect(frame).toContain("Thought for");
    expect(frame).toContain("3.2s");
    expect(frame).toContain("291 tokens");
    expect(frame).toContain("Analyzing the Failure");
  });

  it("renders without token count when not provided", () => {
    const { lastFrame } = render(
      <ThinkingBlock durationMs={1000} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("Thought for");
    expect(frame).toContain("1.0s");
  });

  it("renders nothing when durationMs is 0", () => {
    const { lastFrame } = render(
      <ThinkingBlock durationMs={0} />
    );
    expect(lastFrame()).toBe("");
  });

  it("truncates long thinking summaries to prevent multi-line layout jumping", () => {
    const longSummary = "A".repeat(120);
    const { lastFrame } = render(
      <ThinkingBlock durationMs={1500} summary={longSummary} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("Thought for 1.5s");
    expect(frame).toContain("…");
    expect(frame).not.toContain("A".repeat(120));
  });

  it("cues hidden extra lines on multi-line thinking summaries and reveals them when expanded", () => {
    const multiSummary = "First line analysis\nSecond detail line\nThird detail line";
    const collapsed = render(
      <ThinkingBlock durationMs={1200} summary={multiSummary} columns={70} />
    ).lastFrame() ?? "";
    expect(collapsed).toContain("First line analysis (+2 lines)");

    const expanded = render(
      <ThinkingBlock durationMs={1200} summary={multiSummary} expanded={true} columns={70} />
    ).lastFrame() ?? "";
    expect(expanded).toContain("Second detail line");
    expect(expanded).toContain("Third detail line");
  });
});


describe("CommandPalette", () => {
  it("renders matching command suggestions", () => {
    const suggestions: CommandDef[] = [
      { command: "/help", description: "Show help" },
      { command: "/history", description: "Show history" }
    ];
    const { lastFrame } = render(
      <CommandPalette suggestions={suggestions} selectedIndex={0} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("/help");
    expect(frame).toContain("/history");
    expect(frame).toContain("Show help");
  });

  it("renders nothing when suggestions is empty", () => {
    const { lastFrame } = render(
      <CommandPalette suggestions={[]} selectedIndex={0} />
    );
    expect(lastFrame()).toBe("");
  });

  it("highlights the selected suggestion", () => {
    const suggestions: CommandDef[] = [
      { command: "/help", description: "Show help" },
      { command: "/history", description: "Show history" }
    ];
    const { lastFrame } = render(
      <CommandPalette suggestions={suggestions} selectedIndex={1} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("●");
    expect(frame).toContain("/history");
  });

  it("renders top scroll indicator when scrolled past the visible window", () => {
    const suggestions: CommandDef[] = Array.from({ length: 12 }, (_, i) => ({
      command: `/cmd${i + 1}`,
      description: `Description ${i + 1}`
    }));
    const { lastFrame } = render(
      <CommandPalette suggestions={suggestions} selectedIndex={9} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("▲ …2 more");
  });

  it("respects explicit maxVisible prop when provided", () => {
    const suggestions: CommandDef[] = Array.from({ length: 8 }, (_, i) => ({
      command: `/cmd${i + 1}`,
      description: `Description ${i + 1}`
    }));
    const { lastFrame } = render(
      <CommandPalette suggestions={suggestions} selectedIndex={0} maxVisible={3} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("/cmd1");
    expect(frame).toContain("/cmd3");
    expect(frame).not.toContain("/cmd4");
    expect(frame).toContain("…5 more");
  });

  it("renders invariant-width column alignment for commands with varying lengths", () => {
    const suggestions: CommandDef[] = [
      { command: "/c", description: "Short" },
      { command: "/delete-session", description: "Longer command" }
    ];
    const { lastFrame } = render(
      <CommandPalette suggestions={suggestions} selectedIndex={0} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("●");
    expect(frame).toContain("/c");
    expect(frame).toContain("/delete-session");
    expect(frame).toContain("Longer command");
  });

  it("renders command semantic category alongside description", () => {
    const suggestions: CommandDef[] = [
      { command: "/plan", category: "Navigation", description: "Display current active task plan" },
      { command: "/clear", category: "System", description: "Clear current terminal conversation history" }
    ];
    const { lastFrame } = render(
      <CommandPalette suggestions={suggestions} selectedIndex={0} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("Navigation ·");
    expect(frame).toContain("Display current active task plan");
    expect(frame).toContain("System ·");
    expect(frame).toContain("Clear current terminal conversation history");
  });
});

describe("TurnView", () => {
  it("renders user prompt and agent response with separator", () => {
    const { lastFrame } = render(
      <TurnView
        prompt="Fix the tests"
        response="I will run the tests now."
        status="done"
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("▶");
    expect(frame).toContain("You");
    expect(frame).toContain("Fix the tests");
    expect(frame).toContain("fecode");
    expect(frame).toContain("│");
    expect(frame).toContain("I will run the tests now.");
  });

  it("renders streaming placeholder while status is streaming and response is empty", () => {
    const { lastFrame } = render(
      <TurnView
        prompt="Do something"
        response=""
        status="streaming"
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("…");
  });

  it("does NOT render empty agent bubble while status is thinking to avoid duplicate placeholders", () => {
    const { lastFrame } = render(
      <TurnView
        prompt="Explain quantum computing"
        response=""
        status="thinking"
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("Explain quantum computing");
    expect(frame).not.toContain("…");
    expect(frame).not.toContain("◆ fecode");
  });

  it("renders error aligned to message rail for error status without standalone box", () => {
    const { lastFrame } = render(
      <TurnView
        prompt="Run tests"
        response=""
        status="error"
        error="Agent failed: timeout"
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("│ ✗ Error: Agent failed: timeout");
    expect(frame).not.toContain("┌");
    expect(frame).not.toContain("└");
  });

  it("renders turn separator when isLast is false", () => {
    const { lastFrame } = render(
      <TurnView
        prompt="Task 1"
        response="Done"
        status="done"
        isLast={false}
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toMatch(/─{3,}/);
  });

  it("renders dynamically sized separator based on columns in TurnView", () => {
    const { lastFrame } = render(
      <TurnView
        prompt="Task A"
        response="Done A"
        status="done"
        isLast={false}
        columns={50}
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("─".repeat(48));
  });

  it("does NOT render separator when isLast is true", () => {
    const { lastFrame } = render(
      <TurnView
        prompt="Task 1"
        response="Done"
        status="done"
        isLast={true}
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).not.toMatch(/─{3,}/);
  });

  it("renders thinking block when thinkingMs is provided", () => {
    const { lastFrame } = render(
      <TurnView
        prompt="Investigate bug"
        response="Root cause found."
        status="done"
        thinkingMs={2500}
        thinkingTokens={150}
        thinkingSummary="Tracing stack trace"
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("Thought for 2.5s, 150 tokens");
    expect(frame).toContain("Tracing stack trace");
    expect(frame).toContain("Root cause found.");
  });
});

describe("MessageBubble", () => {
  it("renders user bubble with You label and green glyph", () => {
    const { lastFrame } = render(
      <MessageBubble role="user" content="Refactor the login flow" />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("▶");
    expect(frame).toContain("You");
    expect(frame).toContain("Refactor the login flow");
  });

  it("renders agent bubble with fecode label and left gutter", () => {
    const { lastFrame } = render(
      <MessageBubble role="agent" content="I will start by..." />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("◆ fecode");
    expect(frame).toContain("│");
    expect(frame).toContain("I will start by...");
  });

  it("renders streaming placeholder when content is empty and isStreaming", () => {
    const { lastFrame } = render(
      <MessageBubble role="agent" content="" isStreaming={true} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("…");
  });

  it("renders error aligned to message rail when error is provided without standalone box", () => {
    const { lastFrame } = render(
      <MessageBubble role="agent" content="" error="Connection refused" />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("│ ✗ Error: Connection refused");
    expect(frame).not.toContain("┌");
    expect(frame).not.toContain("└");
  });

  it("renders code blocks in a bordered box with language badge and no raw backtick fences", () => {
    const markdownWithCode = "Here is the code:\n```typescript\nconst message = 'hello';\n```\nDone!";
    const { lastFrame } = render(
      <MessageBubble role="agent" content={markdownWithCode} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("─ typescript ─");
    expect(frame).toContain("const message = 'hello';");
    expect(frame).not.toContain("```");
    expect(frame).toContain("Here is the code:");
    expect(frame).toContain("Done!");
  });

  it("renders markdown bold and inline code without raw formatting characters", () => {
    const text = "This is **bold text** and `inline_code_symbol` here.";
    const { lastFrame } = render(
      <MessageBubble role="agent" content={text} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("bold text");
    expect(frame).not.toContain("**bold text**");
    expect(frame).toContain("inline_code_symbol");
    expect(frame).not.toContain("`inline_code_symbol`");
  });

  it("renders markdown headings without raw hash prefixes", () => {
    const text = "# Heading 1\n## Heading 2\n### Heading 3";
    const { lastFrame } = render(
      <MessageBubble role="agent" content={text} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("Heading 1");
    expect(frame).not.toContain("# Heading 1");
    expect(frame).toContain("Heading 2");
    expect(frame).not.toContain("## Heading 2");
    expect(frame).toContain("Heading 3");
    expect(frame).not.toContain("### Heading 3");
  });

  it("renders markdown lists with bullet points rather than raw hyphens", () => {
    const text = "- First item\n- Second item\n1. Numbered item";
    const { lastFrame } = render(
      <MessageBubble role="agent" content={text} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("• First item");
    expect(frame).not.toContain("- First item");
    expect(frame).toContain("• Second item");
    expect(frame).toContain("1. Numbered item");
  });

  it("renders code blocks with line numbers and filename header when specified", () => {
    const markdownWithFile = "```typescript:src/index.ts\nconst a = 1;\nconst b = 2;\n```";
    const { lastFrame } = render(
      <MessageBubble role="agent" content={markdownWithFile} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("─ typescript ─");
    expect(frame).toContain("src/index.ts");
    expect(frame).toContain("01 │ const a = 1;");
    expect(frame).toContain("02 │ const b = 2;");
  });

  it("renders horizontal divider responsive to terminal columns", () => {
    const { lastFrame: lastFrameNarrow } = render(
      <MessageBubble role="agent" content={"Before\n---\nAfter"} columns={40} />
    );
    const frameNarrow = lastFrameNarrow() ?? "";
    expect(frameNarrow).toContain("─".repeat(34));

    const { lastFrame: lastFrameWide } = render(
      <MessageBubble role="agent" content={"Before\n---\nAfter"} columns={100} />
    );
    const frameWide = lastFrameWide() ?? "";
    expect(frameWide).toContain("─".repeat(76));
  });

  it("preserves │ rail and line-number gutters on long code lines in narrow terminals", () => {
    const longCode = [
      "```typescript:packages/agent/src/very/long/nested/directory/component.ts",
      "const veryLongVariableName = 'this is a sufficiently long line that would otherwise shrink the gutter rail';",
      "```"
    ].join("\n");
    const { lastFrame } = render(
      <MessageBubble role="agent" content={longCode} columns={50} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("│ ╭");
    expect(frame).toContain("01 │ const veryLong");
    expect(frame).not.toContain("│\n╭");
  });
});

describe("spinnerUtils", () => {
  it("computes synchronized spinner frame deterministically from timestamp", () => {
    expect(getGlobalSpinnerFrame(0)).toBe("⠋");
    expect(getGlobalSpinnerFrame(300)).toBe("⠙");
    expect(getGlobalSpinnerFrame(600)).toBe("⠹");
  });
});

describe("ThinkingIndicator", () => {
  it("renders thinking label when active", () => {
    const { lastFrame } = render(<ThinkingIndicator isActive={true} label="Thinking" />);
    expect(lastFrame()).toContain("Thinking");
  });

  it("renders elapsed time when elapsedMs is provided", () => {
    const { lastFrame } = render(
      <ThinkingIndicator isActive={true} label="Thinking" elapsedMs={4200} />
    );
    expect(lastFrame()).toContain("Thinking (4s)");
  });

  it("renders live token count and elapsed time when both provided", () => {
    const { lastFrame } = render(
      <ThinkingIndicator isActive={true} label="Thinking" elapsedMs={3500} tokenCount={412} />
    );
    expect(lastFrame()).toContain("Thinking (3s · 412 tokens)");
  });

  it("renders nothing when not active", () => {
    const { lastFrame } = render(<ThinkingIndicator isActive={false} />);
    expect(lastFrame()).toBe("");
  });

  it("renders static glyph without spinner animation when FE_REDUCED_MOTION is enabled", () => {
    const prev = process.env.FE_REDUCED_MOTION;
    process.env.FE_REDUCED_MOTION = "1";
    try {
      const { lastFrame, unmount } = render(
        <ThinkingIndicator isActive={true} label="Thinking" />
      );
      const frame = lastFrame() ?? "";
      expect(frame).toContain("● Thinking");
      unmount();
    } finally {
      if (prev === undefined) delete process.env.FE_REDUCED_MOTION;
      else process.env.FE_REDUCED_MOTION = prev;
    }
  });
});

describe("Phase 5AD: Modular UI Components", () => {
  it("renders Header with project, model, cwd, status badge, and masked tokens", () => {
    const { lastFrame } = render(
      <Header
        projectName="fecode"
        providerName="gemini"
        modelName="gemini-2.5-flash"
        cwd="/workspace/fecode"
        status="in_progress"
        sessionId="sess-1234-abcd"
      />
    );
    const frame = lastFrame();
    expect(frame).toContain("FeCode");
    expect(frame).toContain("fecode");
    expect(frame).toContain("/workspace/fecode");
  });

  it("renders StatusBar with responsive delimited shortcuts on wide terminals", () => {
    const { lastFrame } = render(
      <StatusBar status="idle" isGenerating={false} columns={100} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).not.toContain("Ready for task");
    expect(frame).toContain("ctrl+c exit · /plan · /runs · /debug · ? help");
  });

  it("renders compact non-overflowing shortcuts on standard 80-column terminals", () => {
    const { lastFrame } = render(
      <StatusBar status="idle" isGenerating={false} columns={80} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).not.toContain("Ready for task");
    expect(frame).toContain("ctrl+c exit · /plan · /runs · /debug · ? help");
  });

  it("renders minimal shortcuts on narrow terminals without wrapping", () => {
    const { lastFrame } = render(
      <StatusBar status="idle" isGenerating={false} columns={60} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).not.toContain("Ready for task");
    expect(frame).toContain("ctrl+c exit · ? help");
    expect(frame).not.toContain("/runs");
  });

  it("renders StatusBar as a clean borderless single line", () => {
    const { lastFrame } = render(
      <StatusBar status="idle" isGenerating={false} columns={80} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).not.toContain("┌");
    expect(frame).not.toContain("└");
    expect(frame).not.toContain("│");
    expect(frame).not.toContain("Ready for task");
    expect(frame).toContain("ctrl+c exit");
  });

  it("renders StatusBar with spinner in executing and active states", () => {
    const { lastFrame } = render(
      <StatusBar status="executing" isGenerating={true} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("Executing task…");
  });

  it("renders exit requested status and Press Ctrl+C again to exit shortcut when exitPending is true", () => {
    const { lastFrame } = render(
      <StatusBar status="idle" isGenerating={false} exitPending={true} columns={80} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("⚠ Exit requested");
    expect(frame).toContain("Press Ctrl+C again to exit");
  });

  it("renders StatusBar with step progress during executing state", () => {
    const { lastFrame } = render(
      <StatusBar
        status="executing"
        isGenerating={true}
        activeStep={1}
        totalSteps={3}
        activeStepTitle="Inspect files"
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("Executing Step 1/3: Inspect files");
  });

  it("renders StatusBar with step progress during awaiting_step_approval state", () => {
    const { lastFrame } = render(
      <StatusBar
        status="awaiting_step_approval"
        hasModal={true}
        modalType="approval"
        activeStep={2}
        totalSteps={3}
        activeStepTitle="Run tests"
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("⚠ Waiting for Approval (Step 2/3: Run tests)");
  });

  it("renders StatusBar with step progress during verifying state", () => {
    const { lastFrame } = render(
      <StatusBar
        status="verifying"
        activeStep={2}
        totalSteps={3}
        activeStepTitle="Verify"
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("Verifying (Step 2/3: Verify)");
  });

  it("renders StatusBar with step progress during blocked state", () => {
    const { lastFrame } = render(
      <StatusBar
        status="blocked"
        activeStep={3}
        totalSteps={3}
        activeStepTitle="Deploy"
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("! Blocked at Step 3/3: Deploy");
  });

  it("renders StatusBar without context token telemetry or idle status label", () => {
    const { lastFrame } = render(
      <StatusBar status="idle" columns={100} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).not.toContain("Ready for task");
    expect(frame).not.toContain("tokens");
    expect(frame).toContain("ctrl+c exit");
  });

  it("renders active foreground command and running background servers in StatusBar", () => {
    const fgFrame =
      render(
        <StatusBar
          status="executing"
          isGenerating={true}
          columns={100}
          activeCommand="npm install"
          activeCommandElapsedMs={14_000}
        />
      ).lastFrame() ?? "";
    expect(fgFrame).toContain("Running: npm install (14s)");

    const bgIdleFrame =
      render(
        <StatusBar
          status="idle"
          isGenerating={false}
          columns={100}
          backgroundTasks={[
            { id: "task-1", command: "npm run dev", port: 5173 }
          ]}
        />
      ).lastFrame() ?? "";
    expect(bgIdleFrame).toContain("bg: npm run dev :5173");
    expect(bgIdleFrame).toContain("ctrl+c exit");

    const multiNarrowFrame =
      render(
        <StatusBar
          status="idle"
          isGenerating={false}
          columns={60}
          backgroundTasks={[
            { id: "task-1", command: "node worker.mjs" },
            { id: "task-2", command: "npm run dev", port: 3000 }
          ]}
        />
      ).lastFrame() ?? "";
    expect(multiNarrowFrame).toContain("2 bg:3000");
  });

  it("renders AppShell containing header, body, and footer slots", () => {
    const { lastFrame } = render(
      <AppShell
        header={<Header projectName="fecode" cwd="/test" status="idle" />}
        footer={<StatusBar status="idle" />}
      >
        <HelpView />
      </AppShell>
    );
    const frame = lastFrame();
    expect(frame).toContain("FeCode");
    expect(frame).toContain("fecode");
    expect(frame).toContain("Available Commands:");
    expect(frame).toContain("ctrl+c exit");
    expect(frame).not.toContain("○ Ready for task");
  });

  it("renders TaskInput with custom label and disabled indicator", () => {
    const { lastFrame } = render(
      <TaskInput
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
        label="Custom Prompt"
        isDisabled={true}
      />
    );
    const frame = lastFrame();
    expect(frame).toContain("Custom Prompt");
  });

  it("renders TaskInput with queued prompt and cancellation hint when disabled with pendingQuery", () => {
    const { lastFrame } = render(
      <TaskInput
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
        isDisabled={true}
        pendingQuery="analyze bundle size"
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("Waiting for current task to complete...");
    expect(frame).toContain("Queued: analyze bundle size");
    expect(frame).toContain("Ctrl+C to cancel");
  });

  it("renders input separator when label is not shown in follow-up mode", () => {
    const { lastFrame } = render(
      <TaskInput
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
        label={undefined}
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("❯");
    expect(frame).toMatch(/─{3,}/);
  });

  it("renders dynamically sized separator based on columns in TaskInput", () => {
    const { lastFrame } = render(
      <TaskInput
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
        columns={50}
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("─".repeat(48));
  });

  it("renders CommandPalette inside TaskInput when suggestions are passed", () => {
    const suggestions: CommandDef[] = [
      { command: "/help", description: "Show help" }
    ];
    const { lastFrame } = render(
      <TaskInput
        value="/he"
        onChange={() => {}}
        onSubmit={() => {}}
        suggestions={suggestions}
        selectedSuggestion={0}
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("/help");
    expect(frame).toContain("Show help");
  });

  it("renders CommandPalette below the prompt input line", () => {
    const suggestions: CommandDef[] = [
      { command: "/help", description: "Show help" }
    ];
    const { lastFrame } = render(
      <TaskInput
        value="/he"
        onChange={() => {}}
        onSubmit={() => {}}
        suggestions={suggestions}
        selectedSuggestion={0}
      />
    );
    const frame = lastFrame() ?? "";
    const promptInputPos = frame.indexOf("❯ /he");
    const paletteBorderPos = frame.indexOf("╭");
    expect(promptInputPos).toBeGreaterThanOrEqual(0);
    expect(paletteBorderPos).toBeGreaterThanOrEqual(0);
    expect(promptInputPos).toBeLessThan(paletteBorderPos);
  });

  it("submits the selected suggestion command on Enter when suggestions are active", async () => {
    let submitted = "";
    const suggestions: CommandDef[] = [
      { command: "/help", description: "Show help" },
      { command: "/history", description: "Show history" }
    ];
    const { stdin, unmount } = render(
      <TaskInput
        value="/h"
        onChange={() => {}}
        onSubmit={(val) => {
          submitted = val;
        }}
        suggestions={suggestions}
        selectedSuggestion={0}
      />
    );
    await new Promise((r) => setTimeout(r, 20));
    stdin.write("\r");
    await new Promise((r) => setTimeout(r, 50));
    expect(submitted).toBe("/help");
    unmount();
  });

  it("submits the navigated suggestion command when selectedSuggestion is greater than 0", async () => {
    let submitted = "";
    const suggestions: CommandDef[] = [
      { command: "/help", description: "Show help" },
      { command: "/history", description: "Show history" }
    ];
    const { stdin, unmount } = render(
      <TaskInput
        value="/h"
        onChange={() => {}}
        onSubmit={(val) => {
          submitted = val;
        }}
        suggestions={suggestions}
        selectedSuggestion={1}
      />
    );
    await new Promise((r) => setTimeout(r, 20));
    stdin.write("\r");
    await new Promise((r) => setTimeout(r, 50));
    expect(submitted).toBe("/history");
    unmount();
  });

  it("renders TaskInput with wrapped long text without overflowing prefix", () => {
    const longPrompt = "a".repeat(150);
    const { lastFrame, unmount } = render(
      <TaskInput
        value={longPrompt}
        onChange={() => {}}
        onSubmit={() => {}}
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("❯ ");
    expect(frame).toContain("aaaaa");
    unmount();
  });

  it("renders PlanStep with accessible symbols, dependencies, and risk badges", () => {
    const { lastFrame: completedFrame } = render(
      <PlanStep
        stepIndex={1}
        totalSteps={3}
        title="Inspect package.json"
        status="completed"
        verificationRequired={false}
      />
    );
    expect(completedFrame()).toContain("1/3 ─ ✔  Inspect package.json");

    const { lastFrame: blockedFrame } = render(
      <PlanStep
        stepIndex={2}
        totalSteps={3}
        title="Apply migrations"
        status="failed"
        dependencies={["step-1"]}
        verificationRequired={true}
        checkpointRequired={true}
        error="Migration failed: table exists"
      />
    );
    expect(blockedFrame()).toContain("2/3 ─ ✖  Apply migrations");
    expect(blockedFrame()).toContain("• checkpoint required");
    expect(blockedFrame()).toContain("• verify required");
    expect(blockedFrame()).toContain("Error: Migration failed: table exists");
  });

  it("renders PlanView with metadata, objective, and step list", () => {
    const { lastFrame } = render(
      <PlanView
        planId="plan-auth-1"
        objective="Implement OAuth authentication"
        summary="User requested Google Auth integration"
        status="in_progress"
        completedCount={1}
        totalCount={3}
        steps={[
          {
            stepId: "step-1",
            order: 1,
            title: "Add dependencies",
            dependencies: [],
            verificationRequired: false,
            status: "completed"
          },
          {
            stepId: "step-2",
            order: 2,
            title: "Configure OAuth client",
            dependencies: ["step-1"],
            verificationRequired: true,
            status: "in_progress"
          }
        ]}
      />
    );
    const frame = lastFrame();
    expect(frame).toContain("Plan: Implement OAuth authentication");
    expect(frame).toContain("1/3 ─ Status: in_progress");
    expect(frame).toContain("Add dependencies");
    expect(frame).toContain("Configure OAuth client");
  });

  it("windows long PlanView step lists to fit terminalRows and scrolls via arrow keys", async () => {
    const manySteps = Array.from({ length: 18 }, (_, i) => ({
      stepId: `step-${i + 1}`,
      order: i + 1,
      title: `Step title ${i + 1}`,
      status: i === 0 ? "in_progress" : "pending"
    }));
    const { lastFrame, stdin } = render(
      <PlanView
        objective="Large plan"
        status="in_progress"
        steps={manySteps}
        terminalRows={20}
      />
    );
    await new Promise((r) => setTimeout(r, 50));
    let frame = lastFrame() ?? "";
    expect(frame).toContain("Step title 1");
    expect(frame).toContain("more step");

    stdin.write("\u001B[B");
    await new Promise((r) => setTimeout(r, 50));
    frame = lastFrame() ?? "";
    expect(frame).toContain("earlier step");
  });

  it("renders ExecutionView streaming state and verification progress", () => {
    const { lastFrame } = render(
      <ExecutionView
        status="executing"
        runId="run-live-1"
        activeTool={{ toolName: "edit_file" }}
        activeVerification={{ command: "npm test", attempt: 1 }}
        streamedOutput="Generating auth handlers..."
      />
    );
    const frame = lastFrame();
    expect(frame).toContain("Run: run-live-1");
    expect(frame).toContain("edit_file");
    expect(frame).toContain("npm test");
    expect(frame).toContain("Generating auth handlers...");
    expect(frame).toContain("●");
    expect(frame).toContain("◎");
  });

  it("renders ExecutionTimeline with bounded event list", () => {
    const { lastFrame } = render(
      <ExecutionTimeline
        items={[
          { id: "e1", timestamp: Date.now() - 1000, type: "run_started", title: "Run initialized" },
          { id: "e2", timestamp: Date.now() - 500, type: "tool_execution", title: "Read src/index.ts" },
          { id: "e3", timestamp: Date.now(), type: "verification", title: "Test suite passed" }
        ]}
      />
    );
    const frame = lastFrame();
    expect(frame).toContain("Timeline");
    expect(frame).toContain("Run initialized");
    expect(frame).toContain("Read src/index.ts");
    expect(frame).toContain("Test suite passed");
  });

  it("groups consecutive identical tool calls with count badge in ExecutionTimeline", () => {
    const now = Date.now();
    const { lastFrame } = render(
      <ExecutionTimeline
        items={[
          { id: "e1", timestamp: now - 300, type: "tool_call", title: "read_file", description: "src/a.ts" },
          { id: "e2", timestamp: now - 200, type: "tool_call", title: "read_file", description: "src/b.ts" },
          { id: "e3", timestamp: now - 100, type: "tool_call", title: "read_file", description: "src/c.ts" },
          { id: "e4", timestamp: now, type: "verification", title: "Lint check passed" }
        ]}
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("read_file");
    expect(frame).toContain("(x3)");
    expect(frame).toContain("Lint check passed");
  });

  it("allows scrolling ExecutionTimeline to earlier events and expands ExecutionView output", async () => {
    const items = Array.from({ length: 6 }, (_, i) => ({
      id: `tl-${i + 1}`,
      timestamp: Date.now() + i * 1000,
      type: "run_event",
      title: `Event ${i + 1}`
    }));
    const tl = render(<ExecutionTimeline items={items} maxItems={3} groupToolCalls={false} />);
    await new Promise((r) => setTimeout(r, 50));
    expect(tl.lastFrame() ?? "").toContain("3 earlier");
    expect(tl.lastFrame() ?? "").toContain("Event 6");
    tl.stdin.write("\u001B[A");
    await new Promise((r) => setTimeout(r, 50));
    expect(tl.lastFrame() ?? "").toContain("Event 3");
    tl.unmount();

    const longOut = Array.from({ length: 20 }, (_, i) => `Out line ${i + 1}`).join("\n");
    const ev = render(<ExecutionView status="executing" streamedOutput={longOut} />);
    await new Promise((r) => setTimeout(r, 50));
    const evCollapsed = ev.lastFrame() ?? "";
    expect(evCollapsed).toContain("[o] expand");
    expect(evCollapsed).toContain("│ Out line 20");
    ev.unmount();
  });

  it("renders ApprovalPrompt distinguishing tool permission and structured change reviews", () => {
    const { lastFrame } = render(
      <ApprovalPrompt
        toolName="edit_file"
        reason="Update database config"
        riskLevel="elevated"
        changeReview={{
          files: [
            {
              path: "src/db.ts",
              operation: "modified",
              additions: 3,
              deletions: 1,
              diff: "+const db = connect();\n-const db = null;"
            }
          ]
        }}
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
      />
    );
    const frame = lastFrame();
    expect(frame).toContain("⚠ Edit file");
    expect(frame).toContain("Risk: elevated");
    expect(frame).toContain("src/db.ts");
    expect(frame).toContain("Change: +3 -1");
    expect(frame).toContain("+const db = connect();");
    expect(frame).toContain("←/→ to select · Enter to confirm · y/n");
    expect(frame).toContain("Yes (Approve)");
    expect(frame).toContain("No (Deny)");
    // Should use modern round border, not old double border
    expect(frame).not.toContain("═");
    expect(frame).toContain("╭");
  });

  it("renders ApprovalPrompt displaying the specific command and header for execute_command", () => {
    const { lastFrame } = render(
      <ApprovalPrompt
        toolName="execute_command"
        arguments={{ command: "git status" }}
        reason="Tool 'execute_command' requires approval for execute permission."
        onSubmit={() => {}}
      />
    );
    const frame = lastFrame();
    expect(frame).toContain("⚠ Run command");
    expect(frame).toContain("Tool: execute_command");
    expect(frame).toContain("Command: git status");
    expect(frame).toContain("Reason: Tool 'execute_command' requires approval for execute permission.");
    expect(frame).toContain("←/→ to select · Enter to confirm · y/n");
  });

  it("handles interactive arrow-key navigation and submission in ApprovalPrompt", async () => {
    let submittedValue = "";
    const { lastFrame, stdin, unmount } = render(
      <ApprovalPrompt
        toolName="execute_command"
        reason="Run test suite"
        onSubmit={(val) => {
          submittedValue = val;
        }}
      />
    );

    await new Promise((r) => setTimeout(r, 50));
    let frame = lastFrame() ?? "";
    expect(frame).toContain("←/→ to select · Enter to confirm · y/n");
    expect(frame).toContain("○ Yes (Approve)");
    expect(frame).toContain("● No (Deny)");

    // Press left arrow to switch to Yes
    stdin.write("\u001B[D");
    await new Promise((r) => setTimeout(r, 50));

    frame = lastFrame() ?? "";
    expect(frame).toContain("● Yes (Approve)");
    expect(frame).toContain("○ No (Deny)");

    // Press Enter to submit Yes
    stdin.write("\r");
    await new Promise((r) => setTimeout(r, 50));

    expect(submittedValue).toBe("y");
    unmount();
  });

  it("submits approval immediately when user presses y or n hotkey", async () => {
    let submittedValue = "";
    const { stdin, unmount } = render(
      <ApprovalPrompt
        toolName="execute_command"
        reason="Run test suite"
        onSubmit={(val) => {
          submittedValue = val;
        }}
      />
    );

    await new Promise((r) => setTimeout(r, 50));
    stdin.write("y");
    await new Promise((r) => setTimeout(r, 50));
    expect(submittedValue).toBe("y");
    unmount();
  });

  it("supports scrolling through long diffs using [ and ] keys in ApprovalPrompt", async () => {
    const longDiff = Array.from({ length: 25 }, (_, i) => `+line ${i + 1}`).join("\n");
    const { lastFrame, stdin, unmount } = render(
      <ApprovalPrompt
        toolName="edit_file"
        diff={longDiff}
        onSubmit={() => {}}
      />
    );

    await new Promise((r) => setTimeout(r, 50));
    let frame = lastFrame() ?? "";
    expect(frame).toContain("Lines 1–15 of 25");
    expect(frame).toContain("+line 1");
    expect(frame).not.toContain("+line 16");

    // Scroll down with ']'
    stdin.write("]");
    await new Promise((r) => setTimeout(r, 50));
    frame = lastFrame() ?? "";
    expect(frame).toContain("Lines 2–16 of 25");
    expect(frame).toContain("+line 16");

    unmount();
  });

  it("keeps ApprovalPrompt diff pagination and options clean on narrow 48-column viewports", async () => {
    const longDiff = Array.from({ length: 25 }, (_, i) => `+line ${i + 1}`).join("\n");
    const { lastFrame, stdin, unmount } = render(
      <Box width={48}>
        <ApprovalPrompt
          toolName="edit_file"
          diff={longDiff}
          columns={48}
          onSubmit={() => {}}
        />
      </Box>
    );
    await new Promise((r) => setTimeout(r, 50));
    stdin.write("]");
    await new Promise((r) => setTimeout(r, 50));
    const frame = lastFrame() ?? "";
    expect(frame).toContain("▲ 1 earlier");
    expect(frame).toContain("Lines 2–16 of 25");
    expect(frame).toContain("▼ 9 more");
    expect(frame).toContain("● No (Deny)");
    expect(frame).not.toContain("Risk:\nelevated");
    unmount();
  });

  it("caps large affectedTargets lists in ApprovalPrompt with overflow cue", () => {
    const { lastFrame, unmount } = render(
      <ApprovalPrompt
        toolName="edit_file"
        affectedTargets={Array.from({ length: 8 }, (_, i) => `src/file-${i + 1}.ts`)}
        onSubmit={() => {}}
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("Files / Resources (8):");
    expect(frame).toContain("src/file-5.ts");
    expect(frame).not.toContain("src/file-6.ts");
    expect(frame).toContain("… and 3 more");
    unmount();
  });

  it("renders RiskNotice with reasons and checkpoint requirement", () => {
    const { lastFrame } = render(
      <RiskNotice
        level="elevated"
        reasons={["Touches package.json", "Modifies external dependency versions"]}
        requiresCheckpoint={true}
        requiresExplicitApproval={true}
      />
    );
    const frame = lastFrame();
    expect(frame).toContain("ELEVATED");
    expect(frame).toContain("Touches package.json");
    expect(frame).toContain("Checkpoint: REQUIRED");
  });

  it("wraps RiskNotice badges and preserves bullet hanging indent on narrow viewports", () => {
    const { lastFrame } = render(
      <Box width={46}>
        <RiskNotice
          level="critical"
          reasons={["Modifies multiple critical configuration and security validation modules across packages"]}
          requiresCheckpoint={true}
          requiresExplicitApproval={true}
          affectedFilesCount={12}
        />
      </Box>
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("Checkpoint: REQUIRED");
    expect(frame).toContain("Approval: REQUIRED");
    expect(frame).toContain("Files affected: 12");
    expect(frame).not.toContain("Checkpoint:\nREQUIRED");
  });

  it("renders BlockedView with choice actions and safe default [x]", () => {
    const { lastFrame } = render(
      <BlockedView
        planId="plan-blocked-99"
        stepInfo="2/4"
        reason="Lint error on line 42"
        affectedSteps={["step-2", "step-3"]}
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
      />
    );
    const frame = lastFrame();
    expect(frame).toContain("⚠ Plan execution blocked");
    expect(frame).toContain("Plan: plan-blocked-99");
    expect(frame).toContain("Step: 2/4");
    expect(frame).toContain("Lint error on line 42");
    expect(frame).toContain("[c] Continue");
    expect(frame).toContain("[r] Replan");
    expect(frame).toContain("[x] Cancel");
    expect(frame).toContain("Choice [x]:");
  });

  it("renders RecoveryView with outcome, blockers, and choice prompt", () => {
    const { lastFrame } = render(
      <RecoveryView
        strategy="repair"
        outcome="STILL_BLOCKED"
        blockers={["Type check failed: missing import 'auth'"]}
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
      />
    );
    const frame = lastFrame();
    expect(frame).toContain("Recovery (repair)");
    expect(frame).toContain("Outcome: STILL_BLOCKED");
    expect(frame).toContain("Type check failed: missing import 'auth'");
    expect(frame).toContain("[r] Replan");
    expect(frame).toContain("[c] Re-check");
    expect(frame).toContain("[x] Cancel");
    expect(frame).toContain("Choice [x]:");
  });

  it("renders ReplanView with drift notice and non-automatic execution reminder", () => {
    const { lastFrame } = render(
      <ReplanView
        originalPlanId="plan-orig-1"
        newPlanId="plan-new-2"
        reason="Workspace changed externally"
        replanDepth={1}
        workspaceChanges={["Modified src/auth.ts"]}
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
      />
    );
    const frame = lastFrame();
    expect(frame).toContain("Replan required");
    expect(frame).toContain("Original: plan-orig-1");
    expect(frame).toContain("New: plan-new-2");
    expect(frame).toContain("Workspace changed externally");
    expect(frame).toContain("Modified src/auth.ts");
    expect(frame).toContain("(Note: Creating a replacement plan does NOT automatically execute it.)");
    expect(frame).toContain("Create this replacement plan? [y/N]");
  });

  it("renders a single exclusive ModalChoicePrompt in RecoveryView when STILL_BLOCKED even if isAwaitingContinuation is true", () => {
    const { lastFrame } = render(
      <RecoveryView
        strategy="repair"
        outcome="STILL_BLOCKED"
        isAwaitingContinuation={true}
        remainingStepsCount={2}
        blockers={["Type check still failing"]}
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("[r] Replan");
    expect(frame).not.toContain("Continue remaining 2 plan step(s)?");
  });

  it("keeps BlockedView and ReplanView readable without label collisions on narrow 46-column viewports", () => {
    const blockedFrame = render(
      <Box width={46}>
        <BlockedView
          planId="plan-very-long-identifier-123456"
          stepInfo="2/5"
          reason="Tests failed"
          affectedSteps={["step-one-with-a-long-description-that-wraps"]}
          value=""
          onChange={() => {}}
          onSubmit={() => {}}
        />
      </Box>
    ).lastFrame() ?? "";
    expect(blockedFrame).toContain("Reason:");
    expect(blockedFrame).toContain("Plan: plan-very-long-identifier-123456");

    const replanFrame = render(
      <Box width={46}>
        <ReplanView
          originalPlanId="plan-orig-long-123456"
          newPlanId="plan-new-long-7890"
          replanDepth={2}
          riskLevel="elevated"
          workspaceChanges={["Modified packages/agent/src/runtime.ts externally"]}
          value=""
          onChange={() => {}}
          onSubmit={() => {}}
        />
      </Box>
    ).lastFrame() ?? "";
    expect(replanFrame).toContain("Replan depth: 2");
    expect(replanFrame).toContain("Risk: ELEVATED");
    expect(replanFrame).not.toContain("Parent:");
  });

  it("renders ResumeView with drift warning and non-reuse invariant reminder", () => {
    const { lastFrame } = render(
      <ResumeView
        runId="run-hist-fail"
        status="interrupted"
        duration="42s"
        originalRequest="Build auth module"
        workspaceDrift={["src/auth.ts was deleted"]}
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
      />
    );
    const frame = lastFrame();
    expect(frame).toContain("Historical Run (Resume Request)");
    expect(frame).toContain("ID: run-hist-fail");
    expect(frame).toContain("Status: INTERRUPTED");
    expect(frame).toContain("Build auth module");
    expect(frame).toContain("src/auth.ts was deleted");
    expect(frame).toContain("(Historical approvals/checkpoints must never be reused.)");
    expect(frame).toContain("Resume this task as a new run? [y/N]");
  });

  it("wraps ResumeView ID and Status cleanly on narrow 46-column viewports", () => {
    const { lastFrame } = render(
      <Box width={46}>
        <ResumeView
          runId="run-long-identifier-987654321"
          status="interrupted"
          duration="42s"
          originalRequest="Fix session checkpoint cleanup"
          workspaceDrift={["packages/agent/src/session/sessionStore.ts was modified externally"]}
          value=""
          onChange={() => {}}
          onSubmit={() => {}}
        />
      </Box>
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("ID: run-long-identifier-987654321");
    expect(frame).toContain("Status: INTERRUPTED │ Duration: 42s");
    expect(frame).not.toContain("Status:\nINTERRUPTED");
  });

  it("renders DiagnosticsView with telemetry while stripping sensitive tokens", () => {
    const { lastFrame } = render(
      <DiagnosticsView
        summary={{
          runId: "run-diag-1",
          startedAt: Date.now() - 5000,
          completedAt: Date.now(),
          durationMs: 5000,
          finalStatus: "completed",
          cwd: "/workspace/fecode",
          userRequestSummary: "Build feature with secret key: sk-secret-12345-do-not-leak",
          activeSkills: ["brainstorming"],
          initialRiskLevel: "normal",
          verificationAttempts: 1,
          maxVerificationAttempts: 3,
          recoveryAttempts: 0,
          tools: [{ toolName: "read_file", calls: 4 }],
          commands: [{ command: "npm test", exitCode: 0 }]
        }}
      />
    );
    const frame = lastFrame();
    expect(frame).toContain("Run: run-diag-1");
    expect(frame).toContain("completed");
    expect(frame).toContain("5s");
    expect(frame).toContain("read_file (4)");
    // Secrets must NOT be rendered
    expect(frame).not.toContain("sk-secret-12345-do-not-leak");
  });

  it("renders RunHistoryView with tabular listing of durable runs", () => {
    const { lastFrame } = render(
      <RunHistoryView
        runs={[
          {
            runId: "run-101",
            status: "completed",
            userRequestSummary: "Fix navigation bug",
            durationMs: 12000
          },
          {
            runId: "run-102",
            status: "failed",
            userRequestSummary: "Implement payment flow",
            durationMs: 45000
          }
        ]}
      />
    );
    const frame = lastFrame();
    expect(frame).toContain("Recent Runs");
    expect(frame).toContain("run-101");
    expect(frame).toContain("✓ DONE");
    expect(frame).toContain("Fix navigation bug");
    expect(frame).toContain("run-102");
    expect(frame).toContain("✗ FAILED");
  });

  it("renders full 18+ character runId values without truncation so /run and /resume work", () => {
    const fullId = "run-mj1abc2d-9x7y5";
    const { lastFrame } = render(
      <RunHistoryView
        terminalColumns={80}
        runs={[
          {
            runId: fullId,
            status: "failed",
            userRequestSummary: "Long request description that should truncate cleanly after showing the full run identifier",
            durationMs: 25000
          }
        ]}
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain(fullId);
  });

  it("renders RunHistoryView with project scope and empty state for empty runs", () => {
    const { lastFrame } = render(
      <RunHistoryView runs={[]} projectId="proj-custom-99" />
    );
    const frame = lastFrame();
    expect(frame).toContain("Recent Runs (proj-custom-99)");
    expect(frame).toContain("No recorded historical runs found for this project.");
    expect(frame).toContain("/runs --all");
  });

  it("renders RunHistoryView with all projects title when isAll is set", () => {
    const { lastFrame } = render(
      <RunHistoryView
        isAll={true}
        runs={[
          {
            runId: "run-cross-1",
            status: "completed",
            userRequestSummary: "Cross project task",
            durationMs: 5000
          }
        ]}
      />
    );
    const frame = lastFrame();
    expect(frame).toContain("Recent Runs (All Projects)");
    expect(frame).toContain("run-cross-1");
  });

  it("navigates RunHistoryView pages using Down and Up arrow keys", async () => {
    const manyRuns = Array.from({ length: 15 }, (_, i) => ({
      runId: `run-${i + 1}`,
      status: "completed",
      userRequestSummary: `Task ${i + 1}`,
      durationMs: 1000
    }));
    const { lastFrame, stdin } = render(
      <RunHistoryView runs={manyRuns} pageSize={5} />
    );
    await new Promise((r) => setTimeout(r, 50));
    let frame = lastFrame() ?? "";
    expect(frame).toContain("Page 1 of 3");
    expect(frame).toContain("run-1");
    expect(frame).not.toContain("run-6");

    // Press Down arrow to navigate to Page 2
    stdin.write("\u001B[B");
    await new Promise((r) => setTimeout(r, 50));
    frame = lastFrame() ?? "";
    expect(frame).toContain("Page 2 of 3");
    expect(frame).toContain("run-6");
    expect(frame).not.toContain("Task 1 ");

    // Press Up arrow to navigate back to Page 1
    stdin.write("\u001B[A");
    await new Promise((r) => setTimeout(r, 50));
    frame = lastFrame() ?? "";
    expect(frame).toContain("Page 1 of 3");
    expect(frame).toContain("Task 1 ");
    expect(frame).not.toContain("Task 6 ");
  });

  it("stacks long runId and summary cleanly on 50-column viewports without clipping TIME or runId", () => {
    const fullId = "run-mj1abc2d-9x7y5-extra";
    const { lastFrame } = render(
      <RunHistoryView
        terminalColumns={50}
        runs={[
          {
            runId: fullId,
            status: "completed",
            userRequestSummary: "Refactor authentication session handling",
            durationMs: 12000
          }
        ]}
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain(fullId);
    expect(frame).toContain("12s");
    expect(frame).toContain("Refactor");
  });

  it("scrolls long formattedOutput in RunHistoryView with visible line cue", async () => {
    const output = Array.from({ length: 20 }, (_, i) => `Run entry line ${i + 1}`).join("\n");
    const { lastFrame, stdin } = render(
      <RunHistoryView formattedOutput={output} terminalRows={14} terminalColumns={70} />
    );
    await new Promise((r) => setTimeout(r, 50));
    let frame = lastFrame() ?? "";
    expect(frame).toContain("Lines 1–6 of 20");
    expect(frame).toContain("Run entry line 1");
    expect(frame).not.toContain("Run entry line 10");

    stdin.write("\u001B[B");
    await new Promise((r) => setTimeout(r, 50));
    frame = lastFrame() ?? "";
    expect(frame).toContain("Lines 2–7 of 20");
  });

  it("renders WorkspaceStatus with git branch and status details", () => {
    const { lastFrame } = render(
      <WorkspaceStatus
        cwd="/workspace/fecode"
        branch="feature/cli-ui"
        isClean={false}
        modifiedFiles={["src/App.tsx"]}
        untrackedFiles={["src/ui/Header.tsx"]}
      />
    );
    const frame = lastFrame();
    expect(frame).toContain("workspace");
    expect(frame).toContain("feature/cli-ui");
    expect(frame).toContain("modified");
    expect(frame).toContain("src/App.tsx");
    expect(frame).toContain("src/ui/Header.tsx");
  });

  it("displays overflow cues when modified, staged, or untracked file lists exceed 4 items", () => {
    const makeFiles = (prefix: string, count: number) =>
      Array.from({ length: count }, (_, i) => `${prefix}-${i + 1}.ts`);
    const { lastFrame } = render(
      <WorkspaceStatus
        cwd="/workspace/fecode"
        branch="main"
        isClean={false}
        modifiedFiles={makeFiles("mod", 6)}
        stagedFiles={makeFiles("stg", 5)}
        untrackedFiles={makeFiles("unt", 7)}
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("… and 2 more");
    expect(frame).toContain("… and 1 more");
    expect(frame).toContain("… and 3 more");
  });

  describe("formatCwd Path Collapsing", () => {
    it("collapses home directory to tilde prefix", () => {
      const home = process.env.HOME || process.env.USERPROFILE || "";
      if (home) {
        expect(formatCwd(home)).toBe("~");
        expect(formatCwd(`${home}/projects/fecode`.replace(/\//g, "\\"))).toBe("~/projects/fecode");
      }
      expect(formatCwd("/other/absolute/path")).toBe("/other/absolute/path");
    });

    it("normalizes cross-drive Windows backslashes to forward slashes", () => {
      expect(formatCwd("D:\\Abhijat\\Code PlayGround\\fecode")).toBe("D:/Abhijat/Code PlayGround/fecode");
    });

    it("renders WorkspaceStatus with collapsed home directory path", () => {
      const home = process.env.HOME || process.env.USERPROFILE || "";
      const testDir = home ? `${home}/test-app` : "/test/app";
      const { lastFrame } = render(<WorkspaceStatus cwd={testDir} branch="main" />);
      const frame = lastFrame();
      if (home) {
        expect(frame).toContain("~/test-app");
      } else {
        expect(frame).toContain("/test/app");
      }
    });
  });

  it("renders HelpView with complete command and shortcut reference", () => {
    const { lastFrame } = render(<HelpView />);
    const frame = lastFrame();
    expect(frame).toContain("Available Commands:");
    expect(frame).toContain("╭");
    expect(frame).not.toContain("═");
    expect(frame).toContain("/plan");
    expect(frame).toContain("/runs");
    expect(frame).toContain("/debug");
    expect(frame).toContain("/git");
    expect(frame).toContain("/checkpoints");
    expect(frame).toContain("Keyboard Shortcuts:");
    expect(frame).toContain("Ctrl+C");
    expect(frame).toContain("[p]");
    expect(frame).toContain("[r]");
    expect(frame).toContain("[d] ");
    expect(frame).toContain("[?]");
    expect(frame).toContain("Esc");
  });
});

describe("Phase 5AF: V1 CLI Experience & Responsive TUI", () => {
  describe("ProgressBar", () => {
    it("renders progress bar with 0% completion", () => {
      const { lastFrame } = render(<ProgressBar completed={0} total={5} width={10} />);
      const frame = lastFrame();
      expect(frame).toContain("0%");
      expect(frame).toContain("(0/5 steps)");
      expect(frame).toContain("░░░░░░░░░░");
    });

    it("renders progress bar with 50% completion", () => {
      const { lastFrame } = render(<ProgressBar completed={2} total={4} width={10} />);
      const frame = lastFrame();
      expect(frame).toContain("50%");
      expect(frame).toContain("(2/4 steps)");
      expect(frame).toContain("█████░░░░░");
    });

    it("renders progress bar with 100% completion", () => {
      const { lastFrame } = render(<ProgressBar completed={5} total={5} width={10} />);
      const frame = lastFrame();
      expect(frame).toContain("100%");
      expect(frame).toContain("(5/5 steps)");
      expect(frame).toContain("██████████");
    });

    it("clamps oversized ProgressBar width cleanly inside narrow viewports", () => {
      const { lastFrame } = render(
        <Box width={44}>
          <ProgressBar completed={3} total={6} width={24} />
        </Box>
      );
      const frame = lastFrame() ?? "";
      expect(frame).toContain("50% (3/6 steps)");
    });
  });

  describe("CurrentStepView", () => {
    it("renders active step details with risk and tool context", () => {
      const { lastFrame } = render(
        <CurrentStepView
          stepOrder={3}
          totalSteps={5}
          title="Modify authentication middleware"
          objective="Add session verification"
          riskLevel="elevated"
          checkpointRequired={true}
          verificationRequired={true}
          toolName="edit_file"
          target="src/auth/middleware.ts"
          durationMs={1200}
        />
      );
      const frame = lastFrame();
      expect(frame).toContain("Step 3/5: Modify authentication middleware");
      expect(frame).toContain("Risk: elevated");
      expect(frame).toContain("Goal: Add session verification");
      expect(frame).toContain("edit_file(src/auth/middleware.ts)");
      expect(frame).toContain("checkpoint required");
      expect(frame).toContain("verify required");
      expect(frame).toContain("Elapsed: 1.2s");
    });

    it("returns null when no step information is provided", () => {
      const { lastFrame } = render(<CurrentStepView />);
      expect(lastFrame()).toBe("");
    });

    it("keeps Risk badge intact and stays within 3 lines on narrow 48-column viewports", () => {
      const { lastFrame } = render(
        <CurrentStepView
          toolName="execute_command"
          command="npm run test --workspace=packages/agent -- --reporter=verbose"
          objective="Verify agent execution mode boundaries across long directory paths"
          riskLevel="critical"
          columns={48}
        />
      );
      const frame = lastFrame() ?? "";
      expect(frame).toContain("Risk: critical");
      expect(frame).not.toContain("Risk:\ncritical");
      expect(frame.split("\n").length).toBeLessThanOrEqual(3);
    });
  });

  describe("AppShell Responsive Layout & Truncation", () => {
    it("computes correct layout modes based on terminal column widths", () => {
      expect(getTerminalLayout(120)).toBe("wide");
      expect(getTerminalLayout(100)).toBe("wide");
      expect(getTerminalLayout(85)).toBe("medium");
      expect(getTerminalLayout(70)).toBe("medium");
      expect(getTerminalLayout(60)).toBe("narrow");
      expect(getTerminalLayout(50)).toBe("narrow");
      expect(getTerminalLayout(45)).toBe("very_narrow");
    });

    it("truncates long strings with ellipsis", () => {
      expect(truncateText("short", 10)).toBe("short");
      expect(truncateText("a very long path that exceeds boundary", 15)).toBe("a very long pa…");
      expect(truncateText("", 10)).toBe("");
    });

    it("creates bounded horizontal rules consistently across widths", () => {
      expect(createRule(100, 80, 2)).toBe("─".repeat(80));
      expect(createRule(50, 80, 2)).toBe("─".repeat(48));
      expect(createRule(10, 80, 2)).toBe("─".repeat(20));
    });

    it("renders wide layout with sidebar side-by-side", () => {
      const { lastFrame } = render(
        <AppShell
          columns={120}
          header={<Header projectName="fecode" />}
          sidebar={<WorkspaceStatus branch="main" />}
        >
          <TurnView prompt="Test Prompt" response="Test Response" status="done" isLast={true} />
        </AppShell>
      );
      const frame = lastFrame();
      expect(frame).toContain("FeCode");
      expect(frame).toContain("Test Prompt");
      expect(frame).toContain("fecode");
    });
  });

  describe("Header Enhanced Indicators", () => {
    it("renders header with git branch, clean status, and elapsed time without raw UUID leaks", () => {
      const { lastFrame } = render(
        <Header
          projectName="my-app"
          status="executing"
          gitBranch="feature/auth"
          isGitClean={true}
          runId="run-1234567890abcdef"
          elapsedMs={4500}
        />
      );
      const frame = lastFrame();
      expect(frame).toContain("FeCode");
      expect(frame).toContain("my-app");
      expect(frame).toContain("⎇ feature/auth ● clean");
      expect(frame).toContain("● running");
      expect(frame).toContain("5s");
      expect(frame).not.toContain("Run: run-1234567890ab");
    });

    it("renders dirty git status with modified indicator", () => {
      const { lastFrame } = render(
        <Header
          projectName="my-app"
          status="idle"
          gitBranch="main"
          isGitClean={false}
        />
      );
      const frame = lastFrame();
      expect(frame).toContain("⎇ main ● modified");
      expect(frame).toContain("○ idle");
    });

    it("does not render elapsed timer when status is idle", () => {
      const { lastFrame } = render(
        <Header
          projectName="my-app"
          status="idle"
          elapsedMs={4500}
        />
      );
      const frame = lastFrame() ?? "";
      expect(frame).toContain("○ idle");
      expect(frame).not.toContain("5s");
    });

    it("renders compact git status with icons when compactGit is enabled", () => {
      const { lastFrame: lastFrameClean } = render(
        <Header
          projectName="my-app"
          status="idle"
          gitBranch="main"
          isGitClean={true}
          compactGit={true}
        />
      );
      expect(lastFrameClean()).toContain("⎇ main ✓");

      const { lastFrame: lastFrameDirty } = render(
        <Header
          projectName="my-app"
          status="idle"
          gitBranch="feature/auth"
          isGitClean={false}
          compactGit={true}
        />
      );
      expect(lastFrameDirty()).toContain("⎇ feature/auth ●");
    });

    it("does not leak session UUID into header bar", () => {
      const { lastFrame } = render(
        <Header
          projectName="my-app"
          status="idle"
          sessionId="session-9876543210abcdef"
        />
      );
      const frame = lastFrame();
      expect(frame).toContain("FeCode");
      expect(frame).toContain("my-app");
      expect(frame).not.toContain("Session: session-98765432");
    });
  });

  describe("StatusBar Context-Sensitive Shortcuts", () => {
    it("renders modal approval shortcuts when approval modal is active", () => {
      const { lastFrame } = render(
        <StatusBar
          status="awaiting_step_approval"
          hasModal={true}
          modalType="approval"
        />
      );
      const frame = lastFrame();
      expect(frame).toContain("[y] Approve [n] Reject [Esc] Cancel");
    });

    it("renders continue/replan shortcuts when blocked modal is active for execution block (non-reconciliation)", () => {
      const { lastFrame } = render(
        <StatusBar
          status="blocked"
          hasModal={true}
          modalType="blocked"
          isReconciliation={false}
        />
      );
      const frame = lastFrame();
      expect(frame).toContain("[c] Continue [r] Replan [x] Cancel");
    });

    it("renders recover/replan shortcuts when blocked modal is active for reconciliation block", () => {
      const { lastFrame } = render(
        <StatusBar
          status="blocked"
          hasModal={true}
          modalType="blocked"
          isReconciliation={true}
        />
      );
      const frame = lastFrame();
      expect(frame).toContain("[r] Recover [p] Replan [x] Cancel");
    });

    it("renders proceed/cancel shortcuts when recovery confirmation modal is active", () => {
      const { lastFrame } = render(
        <StatusBar
          status="recovering"
          hasModal={true}
          modalType="recovery"
          recoveryMode="confirm"
        />
      );
      const frame = lastFrame();
      expect(frame).toContain("[y] Proceed [n] Cancel [Esc] Cancel");
    });

    it("renders continue/cancel shortcuts when recovery continuation modal is active", () => {
      const { lastFrame } = render(
        <StatusBar
          status="recovering"
          hasModal={true}
          modalType="recovery"
          recoveryMode="continuation"
        />
      );
      const frame = lastFrame();
      expect(frame).toContain("[y] Continue [n] Cancel [Esc] Cancel");
    });

    it("renders replan/recheck shortcuts when recovery still_blocked modal is active", () => {
      const { lastFrame } = render(
        <StatusBar
          status="recovering"
          hasModal={true}
          modalType="recovery"
          recoveryMode="still_blocked"
        />
      );
      const frame = lastFrame();
      expect(frame).toContain("[r] Replan [c] Re-check [x] Cancel");
    });

    it("renders cancel shortcut when task is actively generating without modal", () => {
      const { lastFrame } = render(
        <StatusBar
          status="executing"
          isGenerating={true}
          hasModal={false}
        />
      );
      const frame = lastFrame() ?? "";
      expect(frame).toContain("ctrl+c cancel");
    });

    it("renders return to main and view switch shortcuts when in a secondary view", () => {
      const { lastFrame } = render(
        <StatusBar
          status="idle"
          isGenerating={false}
          hasModal={false}
          activeView="help"
        />
      );
      const frame = lastFrame() ?? "";
      expect(frame).toContain("esc main · p plan · r runs · d diagnostics · ? help");
    });
  });

  describe("DiagnosticsView", () => {
    it("renders diagnostics summary with computed duration and plan steps", () => {
      const summary = {
        runId: "run-diag-test-123",
        startedAt: 10000,
        completedAt: 15000,
        finalStatus: "completed",
        userRequestSummary: "Test diagnostics view",
        totalPlanSteps: 4,
        completedPlanSteps: 4,
        activeSkills: ["frontend-design"]
      };
      const { lastFrame } = render(<DiagnosticsView summary={summary} />);
      const frame = lastFrame() ?? "";
      expect(frame).toContain("run-diag-test-123");
      expect(frame).toContain("completed");
      expect(frame).toContain("Duration: 5s");
      expect(frame).toContain("Plan Steps: ");
      expect(frame).toContain("4/4 completed");
      expect(frame).toContain("frontend-design");
    });

    it("renders fallback message when summary is missing", () => {
      const { lastFrame } = render(<DiagnosticsView />);
      const frame = lastFrame() ?? "";
      expect(frame).toContain("No diagnostic information available");
    });

    it("renders custom formattedOutput string", () => {
      const { lastFrame } = render(
        <DiagnosticsView formattedOutput="Custom formatted telemetry dump" />
      );
      const frame = lastFrame() ?? "";
      expect(frame).toContain("Custom formatted telemetry dump");
    });

    it("caps DiagnosticsView tool and file lists to prevent terminal overflow", () => {
      const { lastFrame } = render(
        <DiagnosticsView
          terminalRows={22}
          summary={{
            runId: "run-diag-cap",
            startedAt: 10000,
            completedAt: 15000,
            finalStatus: "completed",
            tools: Array.from({ length: 12 }, (_, i) => ({
              toolName: `tool_${i + 1}`,
              calls: i + 1
            })),
            files: {
              modified: Array.from({ length: 7 }, (_, i) => `file-${i + 1}.ts`)
            }
          }}
        />
      );
      const frame = lastFrame() ?? "";
      expect(frame).toContain("… and 6 more tools");
      expect(frame).toContain("+3 more");
    });

    it("expands truncated DiagnosticsView tools and files when pressing [x] and expands WorkspaceStatus files", async () => {
      const { lastFrame, stdin, unmount } = render(
        <DiagnosticsView
          terminalRows={22}
          summary={{
            runId: "run-diag-expand",
            startedAt: 10000,
            completedAt: 15000,
            finalStatus: "completed",
            tools: Array.from({ length: 10 }, (_, i) => ({
              toolName: `tool_${i + 1}`,
              calls: i + 1
            })),
            files: {
              modified: Array.from({ length: 6 }, (_, i) => `file-${i + 1}.ts`)
            }
          }}
        />
      );
      await new Promise((r) => setTimeout(r, 50));
      expect(lastFrame() ?? "").not.toContain("tool_10");
      stdin.write("x");
      await new Promise((r) => setTimeout(r, 50));
      const diagExpanded = lastFrame() ?? "";
      expect(diagExpanded).toContain("tool_10");
      expect(diagExpanded).toContain("file-6.ts");
      unmount();

      const ws = render(
        <WorkspaceStatus
          cwd="/workspace/fecode"
          branch="main"
          modifiedFiles={Array.from({ length: 6 }, (_, i) => `mod-${i + 1}.ts`)}
        />
      );
      await new Promise((r) => setTimeout(r, 50));
      expect(ws.lastFrame() ?? "").toContain("[x: show all]");
      ws.stdin.write("x");
      await new Promise((r) => setTimeout(r, 50));
      expect(ws.lastFrame() ?? "").toContain("mod-6.ts");
      ws.unmount();
    });
  });

  describe("WelcomeView", () => {
    it("renders full FE ASCII logo, metadata and tips in wide layout", () => {
      const { lastFrame } = render(
        <WelcomeView
          version="v1.2.1"
          projectName="my-test-project"
          modelName="claude-3.5-sonnet"
          providerName="anthropic"
          cwd="D:/test/fecode"
          gitBranch="feature/welcome"
          columns={100}
        />
      );
      const frame = lastFrame() ?? "";
      expect(frame).toContain("███████╗███████╗");
      expect(frame).toContain("FeCode Agent");
      expect(frame).toContain("v1.2.1");
      expect(frame).toContain("Autonomous Pair Programmer");
      expect(frame).toContain("anthropic:claude-3.5-sonnet");
      expect(frame).toContain("my-test-project");
      expect(frame).toContain("feature/welcome");
      expect(frame).toContain("• /help");
      expect(frame).toContain("• /plan");
      expect(frame).toContain("• /git");
    });

    it("renders micro-banner fallback on narrow viewports", () => {
      const { lastFrame } = render(
        <WelcomeView
          version="v1.2.1"
          modelName="claude-3.5-sonnet"
          providerName="anthropic"
          cwd="D:/test/fecode"
          columns={55}
        />
      );
      const frame = lastFrame() ?? "";
      expect(frame).toContain("FE ›");
      expect(frame).toContain("FeCode Agent v1.2.1");
      expect(frame).toContain("(anthropic:claude-3.5-sonnet)");
      expect(frame).not.toContain("███████╗███████╗");
    });

    it("defaults to current CLI_VERSION_DISPLAY when version prop is omitted", () => {
      const { lastFrame } = render(
        <WelcomeView
          modelName="gemini-2.5-flash"
          providerName="gemini"
          cwd="/test/dir"
        />
      );
      const frame = lastFrame() ?? "";
      expect(frame).toContain(CLI_VERSION_DISPLAY);
    });

    it("shows a prerelease notice on prerelease versions and omits it on stable releases", () => {
      const preFrame = render(
        <WelcomeView
          version="v1.2.3-rc.1"
          modelName="gemini-2.5-flash"
          providerName="gemini"
          cwd="/test/dir"
          columns={100}
        />
      ).lastFrame() ?? "";
      expect(preFrame).toContain("[prerelease]");
      expect(preFrame).toContain("not a stable release");
      expect(preFrame).toContain("fecode-cli@latest");

      const stableFrame = render(
        <WelcomeView
          version="v1.2.2"
          modelName="gemini-2.5-flash"
          providerName="gemini"
          cwd="/test/dir"
          columns={100}
        />
      ).lastFrame() ?? "";
      expect(stableFrame).not.toContain("[prerelease]");
      expect(stableFrame).not.toContain("not a stable release");
    });
  });
});



describe("KeymapView", () => {
  it("renders categorized shortcut groups and key badges", () => {
    const { lastFrame } = render(<KeymapView />);
    const frame = lastFrame() ?? "";
    expect(frame).toContain("FeCode Keyboard Shortcuts");
    expect(frame).toContain("Views & Navigation");
    expect(frame).toContain("Conversation & Input");
    expect(frame).toContain("Approvals & Tasks");
    expect(frame).toContain("[p]");
    expect(frame).toContain("[r]");
    expect(frame).toContain("[d]");
    expect(frame).toContain("[PgUp/PgDn]");
    expect(frame).toContain("[y / n]");
    expect(frame).toContain("[Ctrl+C]");
  });

  it("handles onClose when user presses Escape, q, or ?", async () => {
    let closed = false;
    const { stdin, unmount } = render(
      <KeymapView onClose={() => { closed = true; }} />
    );

    await new Promise((r) => setTimeout(r, 50));
    stdin.write("q");
    await new Promise((r) => setTimeout(r, 50));
    expect(closed).toBe(true);

    unmount();
  });

  it("renders narrow stacked layout without errors on narrow viewports", () => {
    const { lastFrame } = render(<KeymapView terminalColumns={60} />);
    const frame = lastFrame() ?? "";
    expect(frame).toContain("FeCode Keyboard Shortcuts");
    expect(frame).toContain("[Esc / ? / q to close]");
  });
});

describe("ModalChoicePrompt", () => {
  const options = [
    { key: "c", label: "Continue", color: "green" },
    { key: "r", label: "Replan", color: "cyan" },
    { key: "x", label: "Cancel (Default)", color: "gray" }
  ];

  it("highlights default option and submits defaultKey on Enter", async () => {
    let submitted = "";
    const { lastFrame, stdin, unmount } = render(
      <ModalChoicePrompt
        prompt="What action would you like to take?"
        options={options}
        defaultKey="x"
        value=""
        onChange={() => {}}
        onSubmit={(val) => {
          submitted = val;
        }}
      />
    );

    const frame = lastFrame() ?? "";
    expect(frame).toContain("○ [c] Continue");
    expect(frame).toContain("○ [r] Replan");
    expect(frame).toContain("● [x] Cancel (Default)");

    await new Promise((r) => setTimeout(r, 40));
    stdin.write("\r");
    await new Promise((r) => setTimeout(r, 40));
    expect(submitted).toBe("x");
    unmount();
  });

  it("supports arrow navigation to switch option and confirm on Enter", async () => {
    let submitted = "";
    const { lastFrame, stdin, unmount } = render(
      <ModalChoicePrompt
        options={options}
        defaultKey="x"
        value=""
        onChange={() => {}}
        onSubmit={(val) => {
          submitted = val;
        }}
      />
    );

    await new Promise((r) => setTimeout(r, 40));
    stdin.write("\u001b[D"); // Left arrow moves from x -> r
    await new Promise((r) => setTimeout(r, 40));
    expect(lastFrame() ?? "").toContain("● [r] Replan");

    stdin.write("\r");
    await new Promise((r) => setTimeout(r, 40));
    expect(submitted).toBe("r");
    unmount();
  });

  it("waits for Enter after typing an option key instead of auto-submitting", async () => {
    let typed = "";
    let submitted = "";
    const { stdin, unmount } = render(
      <ModalChoicePrompt
        options={options}
        defaultKey="x"
        value=""
        onChange={(val) => {
          typed = val;
        }}
        onSubmit={(val) => {
          submitted = val;
        }}
      />
    );

    await new Promise((r) => setTimeout(r, 40));
    stdin.write("c");
    await new Promise((r) => setTimeout(r, 40));
    expect(typed).toBe("c");
    expect(submitted).toBe("");

    stdin.write("\r");
    await new Promise((r) => setTimeout(r, 40));
    expect(submitted).toBe("c");
    unmount();
  });
});

describe("getRiskColor & telemetry cues", () => {
  it("maps risk levels consistently to semantic terminal colors", () => {
    expect(getRiskColor("critical")).toBe("red");
    expect(getRiskColor("HIGH")).toBe("yellow");
    expect(getRiskColor("elevated")).toBe("yellow");
    expect(getRiskColor("low")).toBe("green");
    expect(getRiskColor("normal")).toBe("cyan");
    expect(getRiskColor(undefined)).toBe("cyan");
  });

  it("formats large token counts compactly in ThinkingIndicator", () => {
    const frame = render(
      <ThinkingIndicator isActive={true} elapsedMs={4000} tokenCount={14200} />
    ).lastFrame() ?? "";
    expect(frame).toContain("14.2k tokens");
    expect(frame).not.toContain("14200 tokens");
  });

  it("preserves elapsed and token metrics on narrow 45-column viewports by trimming detail", () => {
    const frame = render(
      <ThinkingIndicator
        isActive={true}
        activity="running"
        detail="very/long/nested/directory/command/target.ts"
        elapsedMs={12000}
        tokenCount={14200}
        columns={45}
      />
    ).lastFrame() ?? "";
    expect(frame).toContain("Running code…");
    expect(frame).toContain("(12s · 14.2k tokens)");
  });
});

describe("Activity Indicator Presets & Shimmer", () => {
  it("resolves semantic activity states from live context signals", () => {
    expect(resolveActivityState({ hasModal: true, isThinking: true, activeToolName: "edit_file" })).toBe("asking");
    expect(resolveActivityState({ activeToolName: "read_file" })).toBe("searching");
    expect(resolveActivityState({ activeToolName: "write_file" })).toBe("writing");
    expect(resolveActivityState({ activeToolName: "execute_command" })).toBe("running");
    expect(resolveActivityState({ isThinking: true })).toBe("thinking");
    expect(resolveActivityState({})).toBe("working");
  });

  it("computes deterministic per-state frames and shimmer offsets", () => {
    expect(getActivitySpinnerFrame("thinking", 0)).toBe("·");
    expect(getActivitySpinnerFrame("thinking", 140)).toBe("✢");
    expect(getActivitySpinnerFrame("searching", 0)).toBe("◜");
    expect(getActivitySpinnerFrame("writing", 0)).toBe("╴");
    expect(getActivitySpinnerFrame("writing", 390)).toBe("≡");
    expect(getActivitySpinnerFrame("running", 0)).toBe("⣾");
    expect(getActivitySpinnerFrame("asking", 0)).toBe("?");
    expect(getShimmerOffset(10, 0, 55)).toBe(-2);
    expect(getShimmerOffset(10, 165, 55)).toBe(1);
    expect(getShimmerOffset(0, 100, 55)).toBe(-1);

    // Cosine gradient & RGB interpolation checks
    expect(interpolateHexColor("#000000", "#ffffff", 0)).toBe("#000000");
    expect(interpolateHexColor("#000000", "#ffffff", 1)).toBe("#ffffff");
    expect(interpolateHexColor("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(getCharShimmerWeight(0, 0, 0)).toBe(0);
    const midStyle = getShimmerCharStyle(10, 4, "#DDD6FE", 800, 0);
    expect(midStyle.color).toMatch(/^#[0-9a-fA-F]{6}$/);
  });

  it("renders all five activity presets cleanly with optional detail and reduced motion", () => {
    const cases = [
      { activity: "thinking", expected: "Thinking…" },
      { activity: "searching", expected: "Searching…" },
      { activity: "writing", expected: "Writing…" },
      { activity: "running", expected: "Running code…" },
      { activity: "asking", expected: "Asking you…" }
    ] as const;

    for (const c of cases) {
      const frame =
        render(<ThinkingIndicator isActive={true} activity={c.activity} />).lastFrame() ?? "";
      expect(frame).toContain(c.expected);
    }

    const detailFrame =
      render(
        <ThinkingIndicator isActive={true} activity="writing" detail="spinnerUtils.ts" />
      ).lastFrame() ?? "";
    expect(detailFrame).toContain("Writing…");
    expect(detailFrame).toContain("spinnerUtils.ts");

    const prev = process.env.FE_REDUCED_MOTION;
    process.env.FE_REDUCED_MOTION = "1";
    try {
      const reducedFrame =
        render(<ThinkingIndicator isActive={true} activity="writing" />).lastFrame() ?? "";
      expect(reducedFrame).toContain("● Writing…");
    } finally {
      if (prev === undefined) delete process.env.FE_REDUCED_MOTION;
      else process.env.FE_REDUCED_MOTION = prev;
    }

    const prevColor = process.env.NO_COLOR;
    process.env.NO_COLOR = "1";
    try {
      expect(isColorDisabled()).toBe(true);
      const monoFrame =
        render(<ThinkingIndicator isActive={true} activity="thinking" elapsedMs={2600} />).lastFrame() ?? "";
      expect(monoFrame).toContain("Analyzing context…");
    } finally {
      if (prevColor === undefined) delete process.env.NO_COLOR;
      else process.env.NO_COLOR = prevColor;
    }

    expect(getActivityDisplayLabel("thinking", 0)).toBe("Thinking…");
    expect(getActivityDisplayLabel("thinking", 2600)).toBe("Analyzing context…");
    expect(getActivityDisplayLabel("thinking", 5100)).toBe("Planning next step…");
    expect(getActivityDisplayLabel("thinking", 5100, "Custom")).toBe("Custom");
  });

  it("preserves │ gutter spacing on wrapped Markdown list items in MessageBubble", () => {
    const content = [
      "- Reveal mask math with a very long explanation that wraps across lines cleanly without collapsing gutter spacing",
      "1. Cursor scale was invisible because outer wrapper clipped inner scale transform cleanly across lines"
    ].join("\n");
    const { lastFrame } = render(
      <MessageBubble role="agent" content={content} columns={55} />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("│ • Reveal");
    expect(frame).toContain("│ 1. Cursor");
    expect(frame).not.toContain("│•");
    expect(frame).not.toContain("│1.");
  });

  it("truncates ultra-long commands in ApprovalPrompt to stay within compact terminal rows", () => {
    const hugeCmd = `node -e "${"console.log('verifying');".repeat(25)}"`;
    const { lastFrame } = render(
      <ApprovalPrompt
        toolName="execute_command"
        arguments={{ command: hugeCmd }}
        reason="Tool 'execute_command' requires approval for execute permission."
        terminalRows={22}
        onSubmit={() => {}}
      />
    );
    const frame = lastFrame() ?? "";
    expect(frame).toContain("⚠ Run command");
    expect(frame).toContain("…");
    expect(frame.split("\n").length).toBeLessThanOrEqual(20);
  });
});
