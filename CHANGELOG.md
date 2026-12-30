# Changelog

All notable changes to FeCode are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.2.3] - 2026-12-30

### Added
- **Skills Architecture, 18-Skill Portfolio & Progressive Disclosure**:
  - Added open Agent Skills frontmatter support (`description: >-`, `license`, `compatibility`, `metadata`, `paths`, `allowed-tools`, `disable-model-invocation`, `user-invocable`, `context: fork`) and full markdown body preservation (`rawBody`) in `parseSkillMarkdown()`.
  - Added three-tier progressive disclosure with compact `<available_skills>` catalog hints, on-demand `activate_skill`, active `<skill_content>` compaction preservation, isolated read-only `context: fork` execution, and trust-gated multi-scope discovery (`.fecode/skills`, `.agents/skills`, `.claude/skills`, ancestors, user home, built-in) enabled via `--trust-skills` or startup confirmation.
  - Upgraded all 13 existing `SKILL.md` skills for current framework releases (Next.js 14/15/16 `'use cache'` & async request APIs, Tailwind v4 `@theme` & `@custom-variant dark` / renamed utilities, React 19+ & React Compiler, Svelte 5 runes & `.svelte.ts` rules, Vue 3.5+ Reactive Props Destructure, modern CSS) with 10 curated `references/*.md` files.
  - Promoted `typescript-frontend` to canonical `SKILL.md` and added `browser-verification` (with zero-dependency `scripts/with-server.mjs`), `design-system-components`, `frontend-security`, and `skill-creator`.
  - Added scoped workspace rules discovery (`.fecode/rules/*.md`, `.agents/rules/*.md`, `AGENTS.md`), skill validation (`validateSkillCollection` / `npm run skills:check`), trigger precision evals & capability benchmarks, and CLI `/skill`, `/<skill-name>`, and `/learn` commands.
- **Execution Modes (`Shift+Tab` & `--mode`)**:
  - Added `Plan` (read-only), `Accept Edits`, and `Auto` execution modes across models, agent runtime, and CLI TUI, including approval-gated read-only Playwright MCP inspection support in `plan` mode.

### Improved
- **TUI Polish & Narrow-Viewport Resilience**:
  - Added `Ctrl+O` tool detail expand toggle, output/timeline scrolling, rail alignment, diff scroll bars, and narrow-terminal wrapping across `ApprovalPrompt`, `DiagnosticsView`, `WorkspaceStatus`, `PlanView`, `ProviderManagementView`, `ResumeView`, `RunHistoryView`, `RiskNotice`, `CurrentStepView`, `ThinkingIndicator`, and `RecoveryView`.
- **Agent Efficiency & Verification Discipline** *(includes v1.2.3-rc.1 improvements)*:
  - Isolated read-only Git inspection from `verificationAttempts`, added deterministic final synthesis turns at `maxTurns`, added `git_inspect` / `code_inspect` fast paths, split static prompt cache prefixes, added cross-turn tool deduplication, and resolved `Server Component` / `Server Action` skill routing false penalties.

### Security & Dependencies
- Eliminated `ComSpec` / `cmd.exe` shell spawning in `browser-verification/scripts/with-server.mjs` and replaced polynomial ReDoS patterns in `requestRecommender.ts`, `validator.ts`, `runtime.ts`, `ignoreUtils.ts`, and `editing/validator.ts`.
- Hardened skill resource reading (`allowedExternalReadDirs` symlink containment), skill capability/script risk non-downgrade across `dispatchToolCall` and `ExecutionHandoffManager`, and `DefaultCommandPolicy` / `NodeCommandExecutor`.

---

## [1.2.3-rc.1] - 2026-12-25

### Performance & Agent Efficiency
- **Stopping Conditions & Failure Recovery**:
  - Isolated read-only Git inspection commands (`git log`, `git show`, `git diff`, `git status`, etc.) and pre-execution syntax/policy rejections from `verificationAttempts`, fixed daemon null-exit accounting, and prevented masked failure false positives on `git` stdout logs.
  - Replaced post-failure `Request aborted` crashes and silent `maxTurns` loop exits with a deterministic tool-free final synthesis turn.
- **Adaptive Task Classification & Prompt Consolidation**:
  - Added dedicated `git_inspect` and read-only `code_inspect` strategy paths to prevent unnecessary codebase sweeps and test/build runs on Git and diagnostic queries.
  - Consolidated and deduplicated `DEFAULT_SYSTEM_PROMPT` and tool-agnostic `DEFAULT_CODING_POLICY` rules, and added `AgentPolicy` activation/priority scoping.
- **Tool Deduplication, Turn Budgets & Command Hardening**:
  - Added cross-turn canonical argument deduplication, in-context read memoization, and adaptive turn budgets per task kind.
  - Hardened `DefaultCommandPolicy` and `NodeCommandExecutor` (`GIT_PAGER=cat`, `GIT_TERMINAL_PROMPT=0`, selective `CI=true` on test runs, and blocking `git -c`, `--config-env`, `diff --no-index`, `--no-verify`, and `npx -c`).
- **Prompt Caching, Retry & Reasoning Optimization**:
  - Split static prompt prefixes from dynamic per-task context (with Anthropic `cache_control: ephemeral`), deterministically sorted tool schemas, eliminated nested fallback retry multiplication, failed fast on Gemini `429` quota errors, and scoped `low` reasoning hints to lightweight read-only tasks.

### Security & Dependencies
- Eliminated polynomial ReDoS patterns in `ignoreUtils.ts` and `editing/validator.ts`.
- Updated package dependencies and lockfile metadata (`chalk`).

---

## [1.2.2] - 2026-12-22

### Security & Hardening
- **Approval & Planning Integrity**:
  - Bound approval decisions and `resolveApproval` to request IDs, displayed full tool arguments in approval prompts, normalized string tool arguments, and pinned pre-image content hashes across approvals.
  - Enforced target binding and fail-closed approval gates across planning handoff, verification, and continuation.
- **Filesystem, Git & Secret Protection**:
  - Hardened path canonicalization, hardlink checks, file locking, atomic writes, git symlink lock resolution, and confined repair/emergency snapshot writes.
  - Restricted secret file searches, required approval for secret reads, expanded secret redaction, scrubbed provider secrets, and enforced private storage ownership checks.
- **Execution, MCP & Terminal Safety**:
  - Hardened MCP startup, dotenv loading, Windows command execution, POSIX process group isolation, task log security, and HTTP URL scheme validation.
  - Fenced untrusted workspace metadata, hardened tool result sanitization, stripped hostile terminal escape sequences, sanitized notifications, and hardened bracketed paste handling.

### Fixed & Improved
- **Provider Reliability & Streaming**:
  - Isolated API keys and base URLs across fallback providers, prioritized auth errors in fallback classification, removed nested retries, and improved model telemetry and streaming responsiveness.
  - Deduplicated tool dispatch and resolved Ink viewport overflow, duplicate approval UI rendering, and layout wrapping.
- **CI/CD & Release Automation**:
  - Added `.github/workflows/release.yml` and `scripts/ci/check-release-integrity.mjs` with SHA-pinned GitHub Actions, tarball checksum verification, and OIDC Trusted Publishing support.

---

## [1.2.1] - 2026-12-13

### Added
- **Sarvam AI Model Provider (`sarvam`)**:
  - Added full support for Sarvam AI (`sarvam-105b`, `sarvam-105b-conversations` 32k context telemetry, onboarding, and provider management).
- **Dynamic Activity Loaders & Shimmer Status Indicator**:
  - Five semantic activity states (`thinking`, `searching`, `writing`, `running`, `asking`) driven by live model waits, tool categories, and approval modals, with synchronized `ActivitySprite` rendering in `ThinkingIndicator`, `StatusBar`, and `CurrentStepView`.
  - Continuous truecolor cosine shimmer wave, long-wait narration phrase rotation (`2.5s`), active file/command context, `NO_COLOR` / `FORCE_COLOR=0` monochrome support, and `--preview-spinners`.

### Improved
- **Terminal UI Polish & Accessibility**:
  - Unified `BlockedView`, `RecoveryView`, `ReplanView`, and `ResumeView` on `ModalChoicePrompt` with arrow/Tab navigation and `Enter` confirmation.
  - Added scrollable windowing to provider model selection and bounded `PlanView`, `DiagnosticsView`, `ApprovalPrompt`, and `WorkspaceStatus` lists to terminal dimensions without truncating `runId`s or colliding view hotkeys.
  - Standardized `symbols.ts`, `getRiskColor`, `createRule`, typographic ellipses (`…`), compact token counts, non-color telemetry cues (`⚠` / `!`), and `FE_REDUCED_MOTION` / `REDUCED_MOTION` / `TERM=dumb` guards.

### Fixed & Hardened
- **Security & Bundling**:
  - Resolved `npm audit` dependency vulnerabilities (`cross-spawn`, `ws`, `protobufjs`) and eliminated polynomial ReDoS in `skills/parser.ts`.
  - Switched `EnhancedTextInput` and `ModalChoicePrompt` typing cursors to native Ink `<Text inverse>` and externalized `chalk` in `apps/cli/bundle.mjs` so bundled CLI cursors always render in interactive terminals.

---

## [1.2.0] - 2026-11-21

### Added
- **Model Context Protocol (MCP) Integration**:
  - Full client support for external MCP servers via `@modelcontextprotocol/sdk`.
  - Supports both standard stdio child process transports (`command`, `args`, `env`, `cwd`) and remote Streamable HTTP transports (`url`, `headers`).
  - Hierarchical project-scoped configuration discovery from `.fecode/mcp.json`.
  - Exposes external MCP tools dynamically to LLM providers alongside built-in engineering tools with automatic JSON Schema translation.
  - Interactive `/mcp` slash command in the TUI to list connected servers, latency, and available tools.
  - Integrated approval gating: all MCP tool invocations are treated as high-impact external actions requiring explicit user consent by default.
- **In-Flight Activity & Collapsible Tool Cards (Tier-1 Standard)**:
  - Clean, single-line tool chips (`✓ Read`, `✓ Edit`, `✓ Exec`, `✗ Exec`) replacing legacy verbose plain-text execution logs.
  - Tier-1 Smart Collapsing: automatically compresses routine background exploration (read/search/list operations) into a single summary line (`✓ Explored workspace`), preventing terminal scrollback blowout.
  - Individual spotlighting: all file mutations and command failures remain prominently highlighted with duration and error diagnostics.
- **Context Window & Token Telemetry in Status Bar**:
  - Live context telemetry pill in the status bar (`currentTokens/contextLimit tokens (percentage%)`).
  - Dynamic model context window lookup (1M for Gemini, 200k for Claude, 128k for OpenAI/DeepSeek/Qwen/Mistral).
  - Accurate retention of active conversation memory from `agent.getState().messages` without dropping context occupancy when idle.
  - Dynamic color thresholds: cyan for nominal usage, yellow warning at ≥65%, and red alert at ≥85%.

### Fixed & Hardened
- **Windows Command Injection Prevention (`policy.ts`)**:
  - Fixed backslash escape bypass where `\` was treated as an escape character in Windows `cmd.exe` mode, preventing shell chaining operators from evading validation.
- **Agent Autonomy & Anti-Hallucination Guardrails (`systemPrompt.ts`)**:
  - Enforced silent, direct tool invocation to prevent models from outputting verbose stream-of-consciousness monologues before calling tools.
  - Added strict truthfulness guardrails preventing hallucinated bugs when code is working and tests pass.
- **TUI Screen Stacking & Transition Stability**:
  - Eliminated out-of-band screen clear escape sequences desynchronizing Ink's log-update render tree during secondary view transitions.

---

## [1.1.3] - 2026-10-24

### Added
- **Anthropic Claude Model Provider (`anthropic`)**:
  - Implemented `AnthropicModelProvider` conforming to the unified `ModelProvider` interface, supporting Claude 3.5 Sonnet, Claude 3.5 Haiku, and Claude 3 Opus.
  - Native streaming, structured tool calling, token usage tracking, and multi-turn message handling via `@anthropic-ai/sdk`.
  - Configurable via `ANTHROPIC_API_KEY` (or `FE_ANTHROPIC_API_KEY`), `FE_PROVIDER=anthropic`, and `FE_MODEL`.
- **Centralized UI Design System & Symbol Standardization**:
  - Centralized UI symbols module (`symbols.ts`) replacing legacy inconsistent emojis with calm, professional, terminal-native Unicode glyphs.
  - Standardized component borders with a consistent two-tier hierarchy (round borders for primary panels, clean single borders for cards).
  - Modernized `WelcomeView` with FE ASCII art monogram logo and idle state metadata.
  - Added `KeymapView` overlay providing an interactive keyboard shortcut reference.
  - Added native out-of-window notifications using terminal bell (`\x07`) and OSC 9 escape sequences when long-running tasks complete.
- **Enhanced Terminal Text Input**:
  - Added `EnhancedTextInput` supporting `Ctrl+Backspace`, `Ctrl+Delete`, `Ctrl+A`, and word-by-word arrow navigation.
  - Handled multi-chunk bracketed paste across stdin buffers without fracturing paste tokens.

### Improved & Polished
- **Approval & Execution Views**:
  - Streamlined `ApprovalPrompt` with concise action titles, interactive selection, and scrollable inline diff inspection.
  - Displayed exact shell commands to be executed in execution approval prompts.
  - Grouped consecutive identical tool calls in `ExecutionTimeline` for clean, compact activity streams.
  - Added live elapsed time display and synchronized token spinners across `ThinkingIndicator` and `StatusBar`.
- **Markdown & Message Formatting**:
  - Added syntax line numbers, file path header tags, and responsive dividers in `MessageBubble`.
  - Automatically collapsed home directory paths with tilde `~` across headers and status views.
  - Normalized Windows backslashes to forward slashes in path formatting.
  - Stripped internal UUID clutter from header bars and eliminated redundant task summary cards on read-only queries.

### Fixed
- **Terminal Stability & First-Turn Rendering**:
  - Eliminated rogue terminal clear on first turn to ensure clean welcome screen transitions without duplicate blocks or empty agent bubbles.
  - Hid hardware terminal cursor during generation and synchronized header status flags.
  - Resolved `INIT_CWD` to preserve actual terminal working directory when running in npm workspaces.
  - Resolved Backspace key handling in raw mode by properly distinguishing `0x7f` from escape sequence delete.
- **Provider & Agent Robustness**:
  - Added recursive depth parameter to `list_directory` and updated agent exploration guidance.
  - Resolved `ECONNRESET` on NVIDIA NIM endpoints with socket pooling retry and client connection refresh.
- **Dependency Upgrades**:
  - Updated `vitest` and `@vitest/coverage-v8` to 4.1.12, alongside `@oxc-project/types` and rolldown.

---

## [1.1.2] - 2026-10-16

### Security & Process Safety
- **Windows Shell-Injection Fix (`policy.ts`, `nodeExecutor.ts`, `taskManager.ts`)**:
  - Enforced `{ honorSingleQuotes: false }` for Windows `cmd.exe` batch execution (`shell: true`), preventing shell metacharacters inside single quotes from bypassing policy validation.
- **Prompt-Injection Fence Bypass Fix (`toolResultSanitizer.ts`)**:
  - Removed naive boundary check that skipped neutralization if content started and ended with boundary tags, ensuring all content is unconditionally neutralized and safely wrapped.
- **Terminal UI Deceptive Prompt Protection & Process Isolation**:
  - Sanitized deceptive terminal escape sequences and isolated child process stdout/stderr from hijacking interactive prompts.
- **Command Injection & Metacharacter Hardening**:
  - Resolved partial command failures, exit code masking, and Windows batch metacharacter injection in `nodeExecutor`.

### File Operations, Concurrency & Binary Safety
- **Multi-Layer Binary File Protection (`binaryUtils.ts`)**:
  - Added binary file detection (checking for null bytes and high non-ASCII density in the first 4KB).
  - Guarded `editFile`, `readFile`, and `searchFiles` against reading, corrupting, or modifying binary files.
- **Concurrent Git Operations & Mutex Locks**:
  - Serialized concurrent git operations and enforced file-write mutex locks to prevent race conditions during parallel tool executions.
  - Added recovery from stale git lock files (`index.lock`) after timeouts.
- **Partial Mutation Rollback on Cancellation**:
  - Implemented rollback of partial file mutations and emitted recovery notifications when a user cancels an in-progress turn.
- **SearchFilesTool Hardening**:
  - Converted directory exploration to iterative BFS traversal with a symlink cycle guard.
  - Added configurable `maxDepth` and `maxFileSize` limits with stream error handlers to prevent runaway traversals in large repositories.
- **Tool Serialization Resilience**:
  - Handled circular references, BigInt values, and malformed tool outputs without JSON serialization crashes.

### Agent Planning & Provider Fallback
- **Planning Intent & Keyword Accuracy (`planner.ts`)**:
  - Replaced substring matching with regex word boundaries (`\b`), preventing false positives on words like "suffix" or "building".
  - Expanded `MUTATION_KEYWORDS` with verbs like "add", "change", "replace", "rename", "patch", and added `READ_ONLY_SIGNALS`. Ambiguous requests now default to non-read-only plans.
- **Plan Step Lifecycle Consistency (`taskPlan.ts`, `executor.ts`)**:
  - Added `skipPlanStep()` to cleanly transition unsatisfied steps and their dependents to `"skipped"` without prematurely failing the entire plan.
  - Updated plan completion checks to succeed when all steps reach terminal status (`completed` or `skipped`).
- **Provider Fallback per-Request Reset (`fallbackProvider.ts`)**:
  - Added primary candidate reset at the start of each `generate()` call, allowing recovery to the primary provider once transient rate limits clear.

### CLI & TUI UX Enhancements
- **Bracketed Paste Mode & Multi-Line Paste Support**:
  - Enabled bracketed paste mode on terminal startup and restored on exit.
  - Implemented automatic multi-line paste collapse in the input bar with transparent expansion when submitted to `agent.run()`.
- **Full Response Display & Markdown Formatting**:
  - Rendered complete assistant responses without line clamping or omitted lines.
  - Added markdown formatting and smooth arrow-key scrolling for multi-turn sessions and long responses.
- **System Prompt Documentation**:
  - Documented background daemon management (`manage_task` and `isDaemon` flag) directly in the default agent system prompt.

---

## [1.1.1] - 2026-10-10

### Fixed & Security Hardening
- **Path Traversal & Symlink Safety**:
  - Resolved symlink and NTFS junction directory traversal vulnerabilities in `pathUtils` by enforcing strict canonical path boundary checks.
  - Added checks to reject FIFOs, device files, and non-regular special files before opening.
- **Process Isolation & Command Injection Defense**:
  - Prevented shell newline command injection in command policy validation.
  - Scrubbed and isolated sensitive environment variables from being leaked into child processes.
  - Sanitized command output against hostile ANSI/OSC escape sequences with safe grapheme-aware Unicode slicing.
- **Atomic File Writing & Concurrency Safety**:
  - Hardened `atomicWriter` to handle `EXDEV` cross-device moves, Windows long paths (`\\?\`), and avoid file truncation/zeroing on `ENOSPC`.
  - Enforced pre-rename content SHA-256 hash verification in `editFile` to prevent silent overwrite races.
  - Hardened `readFile` with non-blocking opens and graceful stream error handling.
- **Context Budgeting & Injection Defense**:
  - Added prompt injection defense meta-rules to the default agent system prompt.
  - Added XML boundary fencing and tag neutralization for untrusted tool outputs and repository code snippets.
  - Prevented JSON corruption and malformed payloads during tool result truncation.
  - Fixed CRLF normalization, gitignore search handling, dynamic context budgeting, and prompt history indexing.
- **Provider Timeouts & Stream Watchdog**:
  - Added configurable request timeout (`FE_REQUEST_TIMEOUT_MS` / `OPENAI_TIMEOUT_MS`, default 60s) to `OpenAIModelProvider` and `OpenAICompatibleModelProvider` to prevent indefinite hangs on stalled endpoints.
  - Added stream chunk idle watchdog (`FE_STREAM_IDLE_TIMEOUT_MS`, default 45s) to safely detect and abort frozen SSE connections.
  - Classified connection timeouts and stream stalls as retryable `transient_network` errors without confusing them with user cancellation.
- **Dependency Audit**:
  - Updated `source-map-js` to 1.2.2 to resolve npm audit vulnerability.

### Added & Improved
- **Background Task Management**:
  - Implemented `TaskManager` and registered `manage_task` tool to support daemon background processes (`isDaemon`).
  - Added robust teardown preventing stream `ENOENT` crashes during task termination.
- **Context Compaction & Turn Summarization**:
  - Implemented structured turn summarization and compaction digests to maintain coherence in long-running agent loops.
- **CLI & TUI UX Improvements**:
  - Stabilized terminal viewport rendering during LLM thinking blocks and reasoning token streams.
  - Enabled arrow-key history scrolling and interactive approval selection via arrow keys and Enter.
  - Added pagination for `/sessions` and secondary views with viewport height clamping to eliminate keystroke jitter.
  - Optimized terminal rendering performance with turn memoization and stream batching.

---

## [1.1.0] - 2026-10-01

### Added
- **Generic OpenAI-Compatible Provider (`openai-compatible`)**:
  - Implemented `OpenAICompatibleModelProvider` conforming to the unified `ModelProvider` interface, allowing connections to any service providing the OpenAI chat completions specification (NVIDIA NIM, DeepSeek API, vLLM, Together AI, local gateways) without vendor-specific code modifications.
  - Strict separation of transport protocol (`FE_PROVIDER=openai-compatible`) from model identity (`FE_MODEL`).
- **Custom OpenAI-Compatible Endpoint Configuration**:
  - Added support for `OPENAI_BASE_URL` and `FE_OPENAI_BASE_URL` to configure custom service endpoints.
  - Added optional dedicated `OPENAI_COMPATIBLE_API_KEY` / `FE_OPENAI_COMPATIBLE_API_KEY` to prevent credential collision when both standard OpenAI and OpenAI-compatible endpoints are configured.
- **NVIDIA API Compatibility & DeepSeek Acceptance**:
  - Validated compatibility with NVIDIA NIM endpoints (`https://integrate.api.nvidia.com/v1`) and NVIDIA-hosted DeepSeek models (`deepseek-ai/deepseek-v4.1-flash`).
- **Streaming & Reasoning Token Extraction**:
  - Live token streaming with non-buffered async iterable event dispatch.
  - Automatic extraction and display of reasoning tokens (`reasoning_content` / `reasoning`) wrapped in `<think>` tags within the terminal TUI's collapsible thinking block.
  - Structured function and tool calling with multi-chunk argument accumulation.
- **Provider Fallback Integration**:
  - Full participation of `openai-compatible` as either primary provider or fallback candidate in `FE_FALLBACK_PROVIDERS`.

### Safety / Reliability
- **Mid-Stream Fallback Protection**:
  - Safe discard of uncommitted output fragments when quota exhaustion occurs mid-stream.
  - Interruption notices rendered in TUI, restarting generation on replacement providers with clean conversation history.
- **Incomplete Tool-Call Suppression**:
  - Incomplete or fragmented tool calls from failed or aborted attempts are dropped and never dispatched or executed.
- **Post-Dispatch Fallback Blocking**:
  - Preserved the atomic turn execution boundary, blocking automatic fallback if tools were already dispatched within the turn.
- **Cancellation-Safe Provider Attempts**:
  - `AbortSignal` cancellation immediately aborts active streams, terminates candidate attempts, and prevents unintended fallback switches.
- **Credential Redaction & Isolation**:
  - Extended error and reason sanitization to detect and redact NVIDIA `nvapi-...` credentials.
  - Dynamic redaction of active configured credentials from thrown errors and diagnostics.
- **Provider Error Classification**:
  - Structured categorization of HTTP 401 (authentication), HTTP 404 (unsupported model), HTTP 429 (quota exhaustion/rate limit), and transient network errors.

### Documentation
- Documented `openai-compatible` configuration, environment variables, and NVIDIA DeepSeek integration examples in `docs/v1/configuration.md` and `README.md`.
- Added clear guidance on endpoint URL resolution and secret management.

---

## [1.0.3] - 2026-09-26

### Added
- **Deterministic Opt-In Provider Auto-Fallback**:
  - Configurable multi-provider fallback chains across Gemini, OpenAI, and Ollama when qualifying quota exhaustion or rate limit conditions occur (`FE_AUTO_FALLBACK=true`).
  - Structured provider error classification (`classifyProviderError`) distinguishing fallback-eligible quota/rate-limit conditions, retryable transient failures, terminal authentication errors, and context length limits.
  - Bounded retry policy for transient errors before switching to replacement providers.
  - Strict preservation of provider-specific credentials (`GEMINI_API_KEY`, `OPENAI_API_KEY`, Ollama host) without credential cross-contamination.
- **Mid-Stream Safety & Streaming Guarantees**:
  - Interrupted partial text deltas are safely discarded upon mid-stream quota exhaustion, guaranteeing conversation history contains only final, clean generation.
  - Incomplete tool-call fragments generated prior to mid-stream failure are cleanly discarded and never dispatched or persisted.
  - Deterministic same-turn execution boundary: blocks automatic fallback if tools were already dispatched within the current turn, preventing replay of side effects and duplicate operations.
  - Cancellation safeguards: immediate termination of fallback chains upon signal abort, rejecting late events from superseded attempts.
- **Diagnostics, Telemetry & TUI Notices**:
  - Structured tracking of fallback decisions, provider attempt states (`streaming`, `completed`, `exhausted`, `superseded`, `cancelled`, `failed`), token discards, and uninterrupted durable run session resumption.
  - Non-intrusive Ink/React TUI fallback notices and interruption indicators.
  - Comprehensive secret redaction ensuring API keys, bearer tokens, and credentials are never leaked in error messages, fallback reasons, or persistent run history.

### Fixed
- **Package Manifest Metadata**:
  - Added explicit `"license": "MIT"` metadata in `apps/cli/package.json` aligning published npm package metadata with repository license.

---

## [1.0.2] - 2026-09-21

### Fixed
- **Terminal UI Rendering & Layout Stability**:
  - Repositioned Command Palette suggestions below the input prompt line (`› `) in `TaskInput`, eliminating vertical cursor jumping while typing slash commands.
  - Added responsive viewport-aware height capping to `CommandPalette` to prevent ANSI erase clamping and scrollback duplication in 24-row terminals.
  - Automatically dismiss command suggestions upon typing a trailing space or accepting a Tab autocomplete suggestion.
  - Emitted ANSI terminal clear sequence `\x1b[2J\x1b[H` on interactive startup, guaranteeing maximum vertical headroom.
- **Git Workspace View Activation**:
  - Fixed `/git` slash command to directly open the Git workspace view.
  - Reset approval prompt inputs and modal input buffers upon rejection or cancellation.
- **Header Telemetry**:
  - Wired real-time elapsed timer duration during live task execution.
  - Displayed persistent Session ID in Header while idle.
- **Status Bar Integration**:
  - Wired active plan step progress and current step title to the live status bar during plan execution.
- **Secondary Views & Durable Runs Isolation**:
  - Isolated secondary views (`/plan`, `/runs`, `/debug`, `/help`, `/git`) to prevent rendering conversation turns underneath.
  - Wired full durable historical runs list into `RunHistoryView`.
  - Added top scroll indicator (`▲ …N more`) to `CommandPalette` when navigated past visible bounds.

---

## [1.0.1] - 2026-09-17

### Fixed
- Included `README.md` and packaged assets in published npm package distribution.
- Resolved package naming and dependency references in `package-lock.json`.

---

## [1.0.0] - 2026-09-11

### Initial General Availability Release

FeCode V1.0.0 is the first production release of the terminal-native, safety-first AI coding assistant. FeCode transforms natural language developer requests into explicit, inspectable task plans executed through strict safety and approval boundaries.

### Core Capabilities

#### 1. Interactive Terminal UI (TUI)
- Persistent terminal interface built with **Ink** and **React**.
- Responsive layout adapting dynamically across wide (≥100 cols), medium (70–99 cols), and compact terminal dimensions.
- Header with real-time Git branch, working directory, and live status badges (`PLANNING`, `EXECUTING`, `VERIFYING`, `APPROVAL REQUIRED`, `BLOCKED`, `COMPLETED`, `FAILED`, `CANCELLED`).
- Deterministic unicode progress bar tracking step-level completion.
- Interactive modals for approvals, blocked states, guided recovery, replanning, and historical run resumption.
- Context-sensitive keyboard shortcuts (`Tab`, `↑`/`↓`, `Ctrl+C`, `Esc`, `y`/`n`).

#### 2. Planning & Execution Lifecycle
- Multi-step task planner decomposing developer requests into structured, typed plan steps (`inspect`, `create`, `modify`, `command`, `test`, `verify`).
- Formal state machine governing transitions: `planned` → `ready` → `waiting_approval` → `executing` → `verifying` → `completed` (or `blocked` / `failed` / `cancelled`).
- Read-only preliminary repository exploration to inform plan generation before requesting state changes.

#### 3. Deterministic Risk Engine & Protected Boundary
- Automated risk classification engine categorizing operations into `NORMAL`, `ELEVATED`, or `CRITICAL`.
- Authoritative `ExecutionHandoffManager` as the sole gateway for protected operations; tools have no direct execution path to host OS.
- Mandatory interactive approval gates for elevated actions (file modifications, deletions, and shell command executions).
- Non-transferable, single-use approvals preventing authorization bleed across steps or tasks.

#### 4. Checkpoints, Rollback & Reconciliation
- Automatic pre-execution workspace state snapshots via Git repository integration.
- Single-use checkpoint consumption preventing stale rollback attempts.
- Guided recovery pipeline assessing failure causes and offering explicit remediation (`recheck`, `replan`, `continue`).
- Pre/post execution change attribution isolating FeCode edits from pre-existing uncommitted user changes.

#### 5. Durable History, Resumption & Replanning
- Serialized run records persisting task plans, tool invocations, token consumption, and exit summaries to disk.
- Complete credential and token sanitization prior to disk persistence.
- Safe resume capability: Resumed tasks receive a fresh run ID, preserve lineage, and require fresh authorization.
- Explicit replanning mechanism adapting invalid or stale plans without unprompted auto-execution.

#### 6. Multi-Provider LLM Integration
- Unified streaming abstraction supporting:
  - **Google Gemini**: `gemini-2.5-flash`, `gemini-1.5-pro`
  - **OpenAI**: `gpt-4o`, `gpt-4o-mini`
  - **Ollama**: Local, completely offline execution with `qwen2.5-coder` and compatible models.
- Layered configuration hierarchy: CLI arguments > Environment variables > `.env` > Built-in defaults.

#### 7. Packaging & Distribution
- Monorepo structure with clean package separation: `@fecode/cli`, `@fecode/agent`, `@fecode/models`, `@fecode/shared`.
- Dual binary entry points: `fe` and `fecode`.
- Node.js runtime compatibility: `>= 20.0.0` (v20, v22, v24).
- Production distribution tarballs certified zero-leak (no secrets, test files, or source maps).

### Deferred Scope (Post-V1 Backlog)
The following capabilities are intentionally deferred beyond V1.0.0 to ensure core execution safety:
- Multi-provider dynamic runtime failover (Target: V1.1)
- Third-party skill/plugin marketplace (Target: V1.2)
- Cloud sandbox remote execution (Target: V2.0)
- Concurrent multi-agent worktree swarms (Target: V2.0)
- Desktop / GUI applications (Electron/Tauri) — Deferred indefinitely in favor of 100% terminal focus.
- Autonomous background execution loops — Deferred indefinitely in adherence to human-in-the-loop safety principles.
