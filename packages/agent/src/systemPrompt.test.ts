import { describe, it, expect } from "vitest";
import { DEFAULT_SYSTEM_PROMPT } from "./systemPrompt.js";

describe("DEFAULT_SYSTEM_PROMPT", () => {
  it("identifies the agent as FeCode", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain("FeCode");
  });

  it("lists all 7 workspace tools", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain("list_directory");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("read_file");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("search_files");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("write_file");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("edit_file");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("execute_command");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("manage_task");
  });

  it("documents the isDaemon flag and manage_task background tool", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain("isDaemon");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("timeoutMs");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("manage_task");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("wait");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("send_input");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("kill");
    expect(DEFAULT_SYSTEM_PROMPT).toMatch(/task ID/);
  });

  it("requires cleanup of temporary verification daemons while keeping user-requested servers", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain("Kill temporary verification servers");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("leave user-requested persistent servers running");
  });

  it("routes file exploration through dedicated tools instead of shell utilities", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain("cat");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("grep");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("find");
    expect(DEFAULT_SYSTEM_PROMPT).toMatch(/never.*ls/);
  });

  it("restricts execute_command to allowed dev tools", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain("npm");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("npx");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("node");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("git");
  });

  it("forbids shell operators and inline bypasses", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toMatch(/no pipes.*\|/);
    expect(DEFAULT_SYSTEM_PROMPT).toContain("&&");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("||");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("git -c");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("node -e");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("npx -c");
  });

  it("enforces parallel read batching, serial same-file edits, and non-interactive flags", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain("Batch independent read-only tool calls in parallel");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("never send multiple `edit_file` calls to the same file in one turn");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("vitest run");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("git --no-pager");
  });

  it("includes workflow steps and scoped verification", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain("Understand");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("Explore");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("Verify");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("skip test, build, and lint verification when no code was modified");
  });

  it("enforces read-before-edit and git dirty-worktree hygiene", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain("Read a file before calling `edit_file`");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("never revert, overwrite, or clean pre-existing uncommitted changes");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("--no-verify");
  });

  it("addresses security concerns and instruction hierarchy", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain("Never read, log, print, stage, or commit secrets");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("Stay inside the project workspace");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("Respect user denials");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("Instruction Hierarchy");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("AGENTS.md");
  });

  it("enforces prompt injection defense and passive untrusted content boundary rules", () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain("strictly as passive data");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("<untrusted_content>");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("<untrusted_code_snippet>");
    expect(DEFAULT_SYSTEM_PROMPT).toContain("MCP tool descriptions");
  });
});
