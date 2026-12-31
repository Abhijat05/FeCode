import {
  DefaultPermissionManager,
  DefaultToolExecutor,
  DefaultToolRegistry
} from "@fecode/models";
import type {
  ApprovalDecision,
  ApprovalRequest,
  ApprovalResolver,
  ExecutionMode,
  ModelMessage,
  ModelProvider,
  ModelRequest,
  PermissionManager,
  ReasoningEffortLevel,
  TokenUsage,
  ToolCall,
  ToolExecutor,
  ToolRegistry,
  ToolResult
} from "@fecode/models";
import type { Agent, AgentEvent, AgentInput } from "./index.js";
import { DEFAULT_SYSTEM_PROMPT } from "./systemPrompt.js";
import type { CommandResult } from "./commands/types.js";
import type { ProjectContext } from "./project/types.js";
import type { Skill, SkillRegistry } from "./skills/types.js";
import { SkillActivationPolicy } from "./skills/activation.js";
import { composeSystemPromptParts } from "./skills/composer.js";
import {
  ActivateSkillTool,
  formatSkillActivationContent,
  type ActivateSkillOutput
} from "./skills/activateSkillTool.js";
import type { TokenOptimizer } from "./optimization/types.js";
import { DefaultTokenOptimizer } from "./optimization/defaultOptimizer.js";
import type { AgentPolicyRegistry } from "./policies/types.js";
import { DefaultAgentPolicyRegistry } from "./policies/registry.js";
import type { TaskPlan as LegacyTaskPlan } from "./tasks/types.js";
import { failTaskStep } from "./tasks/taskPlan.js";
import { SafeEditValidator, getSecretReadApprovalReason } from "./editing/validator.js";
import {
  calculateDiffStats,
  createChangeReview,
  type ChangeReviewFile
} from "./editing/changeReview.js";
import type { ProductRuntime } from "./product/types.js";
import { DefaultProductRuntime } from "./product/productRuntime.js";
import { DefaultCommandPolicy } from "./commands/policy.js";
import type { CommandPolicy } from "./commands/types.js";
import { isReadOnlyGitInspectCommand } from "./commands/failureDetector.js";

export type AgentStatus =
  | "idle"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export interface AgentState {
  sessionId: string;
  status: AgentStatus;
  messages: ModelMessage[];
  tokenUsage?: TokenUsage;
  verificationAttempts?: number;
  activePlan?: LegacyTaskPlan;
}

import type { RepositoryExplorer, ExplorationResult } from "./exploration/types.js";
import type { CodeContextSelector, CodeContextResult } from "./context/types.js";
import { optimizeModelMessages } from "./context/messageOptimizer.js";
import { sanitizeToolResultForContext } from "./context/toolResultSanitizer.js";
import { estimateTokens } from "./optimization/estimator.js";
import type { AgentExecutionStrategy } from "./strategy/types.js";
import { DefaultAgentExecutionStrategy } from "./strategy/executionStrategy.js";
import { TaskCompletionTracker } from "./completion/tracker.js";
import type { TaskCompletionSummary } from "./completion/types.js";
import type { PersistedSessionData } from "./session/types.js";
import type { GitRepository } from "./git/types.js";
import { DefaultGitRepository } from "./git/gitRepository.js";
import { computeChangeAttribution } from "./git/attribution.js";
import type { CheckpointManager, CheckpointStore } from "./checkpoints/types.js";
import { DefaultCheckpointManager } from "./checkpoints/checkpointManager.js";
import type { RecoveryManager } from "./recovery/types.js";
import { DefaultRecoveryManager } from "./recovery/recoveryManager.js";
import type { ExecutionPolicy, TaskRiskContext, TaskRiskAssessment } from "./policy/types.js";
import { DefaultTaskRiskPolicy } from "./policy/taskRiskPolicy.js";
import type {
  AgentRunStateMachine,
  AgentRunStatus,
  AgentRunTransitionResult
} from "./run/types.js";
import { DefaultAgentRunStateMachine } from "./run/stateMachine.js";
import type {
  ProviderAttemptDiagnosticRecord,
  RunDiagnosticsManager,
  RunSummary
} from "./diagnostics/types.js";

interface ProviderWithAttemptHistory {
  getAttemptHistory(): ProviderAttemptDiagnosticRecord[];
}

function hasAttemptHistory(provider: unknown): provider is ProviderWithAttemptHistory {
  return (
    typeof provider === "object" &&
    provider !== null &&
    "getAttemptHistory" in provider &&
    typeof (provider as { getAttemptHistory?: unknown }).getAttemptHistory === "function"
  );
}
import { DefaultRunDiagnosticsManager } from "./diagnostics/runDiagnosticsManager.js";
import type {
  DurableRunRecord,
  ResumeManager,
  ResumePreparation,
  ResumeRunOptions,
  RunHistoryStore,
  WorkspaceFingerprint
} from "./history/types.js";
import { DefaultRunHistoryStore } from "./history/runHistoryStore.js";
import { DefaultResumeManager } from "./history/resumeManager.js";
import { getProjectIdentifier } from "./history/projectIdentifier.js";
import { captureWorkspaceFingerprint } from "./history/workspaceFingerprint.js";
import type {
  TaskPlan,
  TaskPlanner,
  PlanExecutor,
  ReplanManager,
  ReplanAssessment,
  ReplanRequest,
  ReplanResult,
  ExecutionFeedback,
  ExecutionFeedbackManager,
  PlanAdaptationAssessment,
  StepRetryPolicy,
  ExecutionDecision,
  ExecutionDecisionRequest,
  ExecutionDecisionResult,
  ExecutionDecisionManager,
  FinalWorkspaceReconciler,
  FinalReconciliationPolicy,
  ExecutionRecoveryManager,
  ExecutionRecoveryAssessment,
  ExecutionRecoveryOptions,
  ExecutionRecoveryResult,
  RecoveryOutcomeStatus,
  RecoveryContinuationManager,
  RecoveryContinuationPreparation,
  RecoveryContinuationRequest,
  ExecutionHandoffManager
} from "./planning/types.js";
import { DefaultTaskPlanner } from "./planning/planner.js";
import { DefaultPlanExecutor } from "./planning/executor.js";
import { DefaultReplanManager } from "./planning/replanManager.js";
import { DefaultExecutionFeedbackManager } from "./planning/executionFeedback.js";
import { DefaultStepRetryPolicy } from "./planning/retryPolicy.js";
import { DefaultExecutionDecisionManager } from "./planning/decisionManager.js";
import { DefaultFinalWorkspaceReconciler } from "./planning/reconciliation.js";
import { DefaultExecutionRecoveryManager } from "./planning/executionRecoveryManager.js";
import { DefaultRecoveryContinuationManager } from "./planning/continuationManager.js";
import { DefaultExecutionHandoffManager } from "./planning/handoffManager.js";
import {
  transitionPlanStatus,
  completePlanStep,
  failPlanStep
} from "./planning/taskPlan.js";

function sortJsonKeys(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (seen.has(value)) {
    return "[Circular]";
  }
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map((item) => sortJsonKeys(item, seen));
  }
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    sorted[key] = sortJsonKeys((value as Record<string, unknown>)[key], seen);
  }
  return sorted;
}

function canonicalizeToolCallKey(name: string, args: unknown): string {
  try {
    return `${name}::${JSON.stringify(sortJsonKeys(args ?? {}))}`;
  } catch {
    return `${name}::${String(args)}`;
  }
}

const READ_ONLY_MEMOIZABLE_TOOLS = new Set([
  "read_file",
  "list_directory",
  "search_files"
]);

const READ_ONLY_PLAYWRIGHT_MCP_TOOLS = new Set([
  "mcp__playwright__browser_snapshot",
  "mcp__playwright__browser_console_messages",
  "mcp__playwright__browser_network_requests",
  "mcp__playwright__browser_take_screenshot",
  "mcp__playwright__browser_wait_for"
]);

function extractActiveSkillsFromMessages(messages: ModelMessage[]): string[] {
  const names: string[] = [];
  const seen = new Set<string>();

  for (const msg of messages) {
    if (!msg.content || !msg.content.includes("<skill_content")) continue;
    let searchFrom = 0;
    while (searchFrom < msg.content.length) {
      const startIdx = msg.content.indexOf("<skill_content", searchFrom);
      if (startIdx === -1) break;
      const openEndIdx = msg.content.indexOf(">", startIdx);
      if (openEndIdx === -1) break;

      const openTag = msg.content.slice(startIdx, openEndIdx + 1);
      if (!openTag.includes('status="already_active"')) {
        const nameAttr = 'name="';
        const attrIdx = openTag.indexOf(nameAttr);
        if (attrIdx !== -1) {
          const valStart = attrIdx + nameAttr.length;
          const valEnd = openTag.indexOf('"', valStart);
          const skillName = valEnd !== -1 ? openTag.slice(valStart, valEnd) : undefined;
          if (skillName && !seen.has(skillName)) {
            seen.add(skillName);
            names.push(skillName);
          }
        }
      }
      searchFrom = openEndIdx + 1;
    }
  }

  return names;
}

function stripSkillContentBlocks(content: string, skillName: string): string {
  let out = "";
  let cursor = 0;
  const openNeedle = "<skill_content";
  const closeSkill = "</skill_content>";
  const openRes = "<skill_resources>";
  const closeRes = "</skill_resources>";
  const targetAttr = `name="${skillName}"`;

  while (cursor < content.length) {
    const startIdx = content.indexOf(openNeedle, cursor);
    if (startIdx === -1) {
      out += content.slice(cursor);
      break;
    }
    const openEndIdx = content.indexOf(">", startIdx);
    if (openEndIdx === -1) {
      out += content.slice(cursor);
      break;
    }

    const openTag = content.slice(startIdx, openEndIdx + 1);
    const closeIdx = content.indexOf(closeSkill, openEndIdx + 1);
    if (closeIdx === -1 || !openTag.includes(targetAttr)) {
      out += content.slice(cursor, openEndIdx + 1);
      cursor = openEndIdx + 1;
      continue;
    }

    out += content.slice(cursor, startIdx);
    out += `[Skill '${skillName}' deactivated by user]`;
    let afterBlock = closeIdx + closeSkill.length;

    // Also strip immediately following <skill_resources>...</skill_resources> if present
    let trimmedAfter = afterBlock;
    while (trimmedAfter < content.length && /\s/.test(content[trimmedAfter]!)) {
      trimmedAfter++;
    }
    if (content.startsWith(openRes, trimmedAfter)) {
      const resCloseIdx = content.indexOf(closeRes, trimmedAfter + openRes.length);
      if (resCloseIdx !== -1) {
        afterBlock = resCloseIdx + closeRes.length;
      }
    }

    cursor = afterBlock;
  }

  return out;
}

function detectSkillScriptCommand(
  toolName: string,
  args: Record<string, unknown>,
  activeSkillNames: Set<string>,
  registry?: SkillRegistry
): string | undefined {
  if (toolName !== "execute_command") return undefined;
  const cmd = typeof args.command === "string" ? args.command.trim() : "";
  if (!cmd) return undefined;

  const lowerCmd = cmd.toLowerCase().replace(/\\/g, "/");
  if (registry && activeSkillNames.size > 0) {
    for (const skillName of activeSkillNames) {
      const skill = registry.get(skillName);
      if (skill?.baseDir) {
        const normalizedBase = skill.baseDir.toLowerCase().replace(/\\/g, "/");
        if (lowerCmd.includes(normalizedBase)) {
          return cmd;
        }
      }
    }
  }

  if (
    activeSkillNames.size > 0 &&
    /(?:^|[\s"'`])(?:\.fecode|\.agents|\.claude)\/skills\/|(?:^|[\s"'`])skills\/[^/\s]+\/scripts\//.test(
      lowerCmd
    )
  ) {
    return cmd;
  }

  return undefined;
}

export interface AgentRuntimeOptions {
  systemPrompt?: string;
  sessionId?: string;
  registry?: ToolRegistry;
  executor?: ToolExecutor;
  permissionManager?: PermissionManager;
  approvalResolver?: ApprovalResolver;
  maxVerificationAttempts?: number;
  projectContext?: ProjectContext;
  skillRegistry?: SkillRegistry;
  activationPolicy?: SkillActivationPolicy;
  skillDisclosureMode?: "inline" | "progressive";
  isForkedSkillRun?: boolean;
  tokenOptimizer?: TokenOptimizer;
  policyRegistry?: AgentPolicyRegistry;
  repositoryExplorer?: RepositoryExplorer;
  codeContextSelector?: CodeContextSelector;
  executionStrategy?: AgentExecutionStrategy;
  gitRepository?: GitRepository;
  checkpointManager?: CheckpointManager;
  checkpointStore?: CheckpointStore;
  recoveryManager?: RecoveryManager;
  executionPolicy?: ExecutionPolicy;
  diagnosticsManager?: RunDiagnosticsManager;
  historyStore?: RunHistoryStore;
  historyStorageDir?: string;
  resumeManager?: ResumeManager;
  planner?: TaskPlanner;
  planExecutor?: PlanExecutor;
  replanManager?: ReplanManager;
  feedbackManager?: ExecutionFeedbackManager;
  retryPolicy?: StepRetryPolicy;
  decisionManager?: ExecutionDecisionManager;
  reconciler?: FinalWorkspaceReconciler;
  reconciliationPolicy?: FinalReconciliationPolicy;
  executionRecoveryManager?: ExecutionRecoveryManager;
  recoveryContinuationManager?: RecoveryContinuationManager;
  handoffManager?: ExecutionHandoffManager;
  maxRecoveryDepth?: number;
  maxReplanDepth?: number;
  maxRetainedRuns?: number;
  emitRunEvents?: boolean;
  maxIdenticalToolCalls?: number;
  maxTurns?: number;
  eagerToolDispatch?: boolean;
  executionMode?: ExecutionMode;
}

export class AgentRuntime implements Agent {
  private modelProvider: ModelProvider;
  private readonly systemPrompt: string;
  private readonly registry: ToolRegistry;
  private readonly executor: ToolExecutor;
  private readonly permissionManager: PermissionManager;
  private readonly approvalResolver?: ApprovalResolver;
  private readonly maxVerificationAttempts: number;
  private readonly maxIdenticalToolCalls: number;
  private readonly maxTurns: number;
  private readonly hasExplicitMaxTurns: boolean;
  private readonly emitRunEvents: boolean;
  private readonly projectContext?: ProjectContext;
  private readonly skillRegistry?: SkillRegistry;
  private readonly activationPolicy?: SkillActivationPolicy;
  private readonly skillDisclosureMode: "inline" | "progressive";
  private readonly isForkedSkillRun: boolean;
  private readonly sessionActivatedSkills: Set<string> = new Set();
  private readonly activeSkillCapabilities: Set<string> = new Set();
  private readonly tokenOptimizer: TokenOptimizer;
  private readonly policyRegistry: AgentPolicyRegistry;
  private readonly repositoryExplorer?: RepositoryExplorer;
  private readonly codeContextSelector?: CodeContextSelector;
  private readonly executionStrategy: AgentExecutionStrategy;
  private readonly gitRepository?: GitRepository;
  private readonly checkpointManager: CheckpointManager;
  private readonly recoveryManager: RecoveryManager;
  private readonly executionPolicy: ExecutionPolicy;
  private readonly diagnosticsManager: RunDiagnosticsManager;
  private readonly historyStore: RunHistoryStore;
  private readonly resumeManager: ResumeManager;
  private readonly planner: TaskPlanner;
  private readonly planExecutor: PlanExecutor;
  private readonly replanManager: ReplanManager;
  private readonly feedbackManager: ExecutionFeedbackManager;
  private readonly retryPolicy: StepRetryPolicy;
  private readonly decisionManager: ExecutionDecisionManager;
  private readonly reconciler: FinalWorkspaceReconciler;
  private readonly reconciliationPolicy: FinalReconciliationPolicy;
  private readonly executionRecoveryManager: ExecutionRecoveryManager;
  private readonly recoveryContinuationManager: RecoveryContinuationManager;
  private readonly handoffManager: ExecutionHandoffManager;
  private readonly maxReplanDepth: number;
  private readonly eagerToolDispatch: boolean;
  private defaultExecutionMode?: ExecutionMode;
  private readonly completionTracker: TaskCompletionTracker = new TaskCompletionTracker();
  private readonly safeEditValidator: SafeEditValidator = new SafeEditValidator();
  private readonly commandPolicy: CommandPolicy = new DefaultCommandPolicy();
  private currentRunStateMachine?: AgentRunStateMachine;
  private currentParentRunId?: string;
  private currentResumeDepth?: number;
  private currentProjectId?: string;
  private currentWorkspaceFingerprint?: WorkspaceFingerprint;
  private currentPlan?: TaskPlan;
  private state: AgentState;
  private activeController: AbortController | null = null;
  private lastToolCallKey: string | null = null;
  private consecutiveToolCallCount: number = 0;
  private readonly runToolCallCounts: Map<string, number> = new Map();
  private readonly readToolCallRecordIds: Map<string, string> = new Map();
  private lastModelUncompactedToolIds: Set<string> = new Set();
  private haltToolExecutionForRun: boolean = false;
  private haltToolExecutionReason?: string;

  constructor(modelProvider: ModelProvider, options: AgentRuntimeOptions = {}) {
    this.modelProvider = modelProvider;
    this.systemPrompt = options.systemPrompt || DEFAULT_SYSTEM_PROMPT;
    this.registry = options.registry || new DefaultToolRegistry();
    this.executor =
      options.executor || new DefaultToolExecutor(this.registry);
    this.permissionManager =
      options.permissionManager || new DefaultPermissionManager();
    this.approvalResolver = options.approvalResolver;
    this.maxVerificationAttempts = options.maxVerificationAttempts ?? 6;
    this.maxIdenticalToolCalls = options.maxIdenticalToolCalls ?? 3;
    this.hasExplicitMaxTurns = options.maxTurns !== undefined;
    this.maxTurns = options.maxTurns ?? 60;
    this.eagerToolDispatch =
      options.eagerToolDispatch ??
      (process.env.FE_EAGER_TOOL_DISPATCH === "true");
    this.defaultExecutionMode = options.executionMode;
    this.emitRunEvents = options.emitRunEvents ?? false;
    this.projectContext = options.projectContext;
    this.skillRegistry = options.skillRegistry;
    this.activationPolicy = options.activationPolicy;
    this.isForkedSkillRun = options.isForkedSkillRun ?? false;
    this.skillDisclosureMode =
      options.skillDisclosureMode ??
      (this.registry.get("activate_skill") ? "progressive" : "inline");
    if (
      this.skillDisclosureMode === "progressive" &&
      this.skillRegistry &&
      !this.isForkedSkillRun &&
      !this.registry.get("activate_skill")
    ) {
      this.registry.register(
        new ActivateSkillTool({
          skillRegistry: this.skillRegistry,
          isAlreadyActive: (skillName) => this.sessionActivatedSkills.has(skillName),
          forkRunner: (params) => this.runForkedSkill(params)
        })
      );
    }
    this.tokenOptimizer = options.tokenOptimizer || new DefaultTokenOptimizer();
    this.policyRegistry = options.policyRegistry || new DefaultAgentPolicyRegistry();
    this.repositoryExplorer = options.repositoryExplorer;
    this.codeContextSelector = options.codeContextSelector;
    this.executionStrategy = options.executionStrategy || new DefaultAgentExecutionStrategy();
    this.gitRepository = options.gitRepository || new DefaultGitRepository();
    this.checkpointManager =
      options.checkpointManager ||
      new DefaultCheckpointManager(options.checkpointStore, this.gitRepository);
    this.recoveryManager =
      options.recoveryManager ||
      new DefaultRecoveryManager(options.checkpointStore, this.gitRepository);
    this.executionPolicy =
      options.executionPolicy || new DefaultTaskRiskPolicy();
    this.diagnosticsManager =
      options.diagnosticsManager ||
      new DefaultRunDiagnosticsManager({
        maxRetainedRuns: options.maxRetainedRuns
      });
    this.historyStore =
      options.historyStore ||
      new DefaultRunHistoryStore({ storageDir: options.historyStorageDir });
    this.planner = options.planner || new DefaultTaskPlanner();
    this.feedbackManager =
      options.feedbackManager || new DefaultExecutionFeedbackManager();
    this.retryPolicy = options.retryPolicy || new DefaultStepRetryPolicy();
    this.decisionManager =
      options.decisionManager || new DefaultExecutionDecisionManager();
    this.reconciler =
      options.reconciler || new DefaultFinalWorkspaceReconciler();
    this.reconciliationPolicy = options.reconciliationPolicy || {
      required: true
    };
    this.handoffManager =
      options.handoffManager ||
      new DefaultExecutionHandoffManager({
        registry: this.registry,
        executor: this.executor,
        permissionManager: this.permissionManager,
        approvalResolver: this.approvalResolver,
        executionPolicy: this.executionPolicy,
        checkpointManager: this.checkpointManager,
        diagnosticsManager: this.diagnosticsManager,
        gitRepository: this.gitRepository
      });
    this.planExecutor =
      options.planExecutor ||
      new DefaultPlanExecutor({
        registry: this.registry,
        executor: this.executor,
        permissionManager: this.permissionManager,
        approvalResolver: this.approvalResolver,
        executionPolicy: this.executionPolicy,
        checkpointManager: this.checkpointManager,
        diagnosticsManager: this.diagnosticsManager,
        safeEditValidator: this.safeEditValidator,
        gitRepository: this.gitRepository,
        maxVerificationAttempts: this.maxVerificationAttempts,
        feedbackManager: this.feedbackManager,
        retryPolicy: this.retryPolicy,
        reconciler: this.reconciler,
        reconciliationPolicy: this.reconciliationPolicy,
        handoffManager: this.handoffManager
      });
    this.maxReplanDepth = options.maxReplanDepth ?? 5;
    this.replanManager =
      options.replanManager ||
      new DefaultReplanManager({
        planner: this.planner,
        executionPolicy: this.executionPolicy,
        gitRepository: this.gitRepository,
        skillRegistry: this.skillRegistry,
        activationPolicy: this.activationPolicy,
        projectContext: this.projectContext,
        historyStore: this.historyStore,
        diagnosticsManager: this.diagnosticsManager,
        maxReplanDepth: this.maxReplanDepth
      });
    this.resumeManager =
      options.resumeManager ||
      new DefaultResumeManager({
        historyStore: this.historyStore,
        gitRepository: this.gitRepository,
        executionPolicy: this.executionPolicy,
        skillRegistry: this.skillRegistry,
        activationPolicy: this.activationPolicy,
        projectContext: this.projectContext
      });
    this.executionRecoveryManager =
      options.executionRecoveryManager ||
      new DefaultExecutionRecoveryManager({
        executionPolicy: this.executionPolicy,
        permissionManager: this.permissionManager,
        approvalResolver: this.approvalResolver,
        reconciler: this.reconciler,
        replanManager: this.replanManager,
        checkpointManager: this.checkpointManager,
        checkpointRecoveryManager: this.recoveryManager,
        diagnosticsManager: this.diagnosticsManager,
        historyStore: this.historyStore,
        gitRepository: this.gitRepository,
        maxRecoveryDepth: options.maxRecoveryDepth
      });
    this.recoveryContinuationManager =
      options.recoveryContinuationManager ||
      new DefaultRecoveryContinuationManager({
        planExecutor: this.planExecutor,
        reconciler: this.reconciler,
        executionPolicy: this.executionPolicy,
        replanManager: this.replanManager,
        skillRegistry: this.skillRegistry,
        activationPolicy: this.activationPolicy,
        permissionManager: this.permissionManager,
        approvalResolver: this.approvalResolver,
        checkpointManager: this.checkpointManager,
        diagnosticsManager: this.diagnosticsManager,
        historyStore: this.historyStore,
        gitRepository: this.gitRepository
      });

    this.state = {
      sessionId:
        options.sessionId ||
        `session-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
      status: "idle",
      messages: [],
      verificationAttempts: 0
    };
  }

  public getRegistry(): ToolRegistry {
    return this.registry;
  }

  public getSkillRegistry(): SkillRegistry | undefined {
    return this.skillRegistry;
  }

  public getActiveSkills(): string[] {
    return Array.from(this.sessionActivatedSkills);
  }

  public activateSkillManually(skillName: string): {
    ok: boolean;
    skill?: Skill;
    alreadyActive?: boolean;
    error?: string;
  } {
    const requested = skillName.trim();
    if (!requested) {
      return { ok: false, error: "Skill name is required." };
    }
    if (!this.skillRegistry) {
      return { ok: false, error: "No skill registry configured." };
    }
    const skill = this.skillRegistry.get(requested);
    if (!skill) {
      return { ok: false, error: `Unknown skill '${requested}'.` };
    }
    if (this.sessionActivatedSkills.has(skill.name)) {
      return { ok: true, skill, alreadyActive: true };
    }

    this.sessionActivatedSkills.add(skill.name);
    for (const cap of skill.capabilities ?? []) {
      this.activeSkillCapabilities.add(cap);
    }

    this.state.messages.push({
      role: "user",
      content: `[Skill manually activated by user: ${skill.name}]\n${formatSkillActivationContent(skill)}`
    });

    return { ok: true, skill, alreadyActive: false };
  }

  public deactivateSkill(skillName: string): boolean {
    const target = skillName.trim();
    if (!target || !this.sessionActivatedSkills.has(target)) {
      return false;
    }

    this.sessionActivatedSkills.delete(target);
    this.activeSkillCapabilities.clear();
    for (const remaining of this.sessionActivatedSkills) {
      const skill = this.skillRegistry?.get(remaining);
      for (const cap of skill?.capabilities ?? []) {
        this.activeSkillCapabilities.add(cap);
      }
    }

    this.state.messages = this.state.messages.map((msg) => {
      if (!msg.content || !msg.content.includes("<skill_content")) {
        return msg;
      }
      const nextContent = stripSkillContentBlocks(msg.content, target);
      return nextContent === msg.content ? msg : { ...msg, content: nextContent };
    });

    return true;
  }

  public getModelProvider(): ModelProvider {
    return this.modelProvider;
  }

  public setModelProvider(modelProvider: ModelProvider): void {
    if (this.state.status === "running") {
      throw new Error("Cannot reconfigure model provider while an agent turn is executing.");
    }
    this.modelProvider = modelProvider;
  }

  public getCompletionSummary(): TaskCompletionSummary {
    return this.completionTracker.getSummary();
  }

  public getCheckpointManager(): CheckpointManager {
    return this.checkpointManager;
  }

  public getRecoveryManager(): RecoveryManager {
    return this.recoveryManager;
  }

  public getExecutionPolicy(): ExecutionPolicy {
    return this.executionPolicy;
  }

  public getHistoryStore(): RunHistoryStore {
    return this.historyStore;
  }

  public getResumeManager(): ResumeManager {
    return this.resumeManager;
  }

  public getPlanner(): TaskPlanner {
    return this.planner;
  }

  public getPlanExecutor(): PlanExecutor {
    return this.planExecutor;
  }

  public getReplanManager(): ReplanManager {
    return this.replanManager;
  }

  public getExecutionFeedbackManager(): ExecutionFeedbackManager {
    return this.feedbackManager;
  }

  public getRetryPolicy(): StepRetryPolicy {
    return this.retryPolicy;
  }

  public getExecutionDecisionManager(): ExecutionDecisionManager {
    return this.decisionManager;
  }

  public getHandoffManager(): ExecutionHandoffManager {
    return this.handoffManager;
  }

  public async resolveExecutionDecision(
    requestOrDecisionId: string | ExecutionDecisionRequest,
    decision: ExecutionDecision | string,
    options: {
      cwd?: string;
      userRequest?: string;
    } = {}
  ): Promise<ExecutionDecisionResult> {
    const result = await this.decisionManager.resolveDecision(
      requestOrDecisionId,
      decision,
      {
        cwd: options.cwd || process.cwd(),
        userRequest: options.userRequest || this.currentPlan?.userRequestSummary,
        plan: this.currentPlan
      }
    );

    const runId = result.resultingRunId || this.state.sessionId;
    this.diagnosticsManager.recordDecisionResolution(runId, result);

    return result;
  }

  public getExecutionFeedback(runIdOrPlanId?: string): ExecutionFeedback[] {
    const targetId =
      runIdOrPlanId || this.currentPlan?.planId || this.state.sessionId;
    return this.feedbackManager.getFeedback(targetId);
  }

  public getPlanAdaptationAssessment(
    planId?: string
  ): PlanAdaptationAssessment | undefined {
    const plan = planId ? undefined : this.currentPlan;
    if (!plan) return undefined;
    return this.feedbackManager.assessPlanAdaptation(plan);
  }

  public getTaskPlan(): TaskPlan | undefined {
    return this.currentPlan;
  }

  public async prepareReplan(
    planIdOrRunId?: string,
    options: {
      cwd?: string;
      userRequest?: string;
      reason?: import("./planning/types.js").ReplanReason | string;
      explanation?: string;
      failedStepId?: string;
    } = {}
  ): Promise<ReplanAssessment> {
    const targetId = planIdOrRunId || this.currentPlan?.planId;
    if (!targetId) {
      throw new Error("No active or historical plan specified for replanning.");
    }
    const cwd = options.cwd || process.cwd();
    return this.replanManager.prepareReplan(targetId, {
      cwd,
      userRequest: options.userRequest || this.currentPlan?.userRequestSummary,
      reason: options.reason || "user_requested",
      explanation: options.explanation,
      failedStepId: options.failedStepId
    });
  }

  public async executeReplan(
    request: ReplanRequest
  ): Promise<ReplanResult> {
    const result = await this.replanManager.executeReplan(request);
    if (result.status === "created" && result.newPlan) {
      this.currentPlan = result.newPlan;
    }
    return result;
  }

  public getReconciler(): FinalWorkspaceReconciler {
    return this.reconciler;
  }

  public getExecutionRecoveryManager(): ExecutionRecoveryManager {
    return this.executionRecoveryManager;
  }

  public async assessExecutionRecovery(
    planIdOrRunId?: string,
    options: ExecutionRecoveryOptions = { cwd: process.cwd() }
  ): Promise<ExecutionRecoveryAssessment> {
    const targetPlan = planIdOrRunId
      ? await this.replanManager.getPlan(planIdOrRunId)
      : this.currentPlan;
    if (!targetPlan) {
      throw new Error(
        "No active or historical plan specified for recovery assessment."
      );
    }
    return this.executionRecoveryManager.assessRecovery(targetPlan, options);
  }

  public async *executeExecutionRecovery(
    assessment: ExecutionRecoveryAssessment,
    options: ExecutionRecoveryOptions = { cwd: process.cwd() }
  ): AsyncIterable<AgentEvent> {
    const targetPlan = this.currentPlan;
    if (!targetPlan) {
      throw new Error("No plan available for recovery execution.");
    }

    for await (const ev of this.executionRecoveryManager.executeRecovery(
      targetPlan,
      assessment,
      options
    )) {
      yield ev;

      if (ev.type === "recovery_started" && "strategy" in ev) {
        this.currentRunStateMachine?.transition(
          "recovering",
          `Execution recovery started: ${ev.strategy}`
        );
      } else if (ev.type === "recovery_outcome_determined") {
        this.diagnosticsManager.recordRecoveryResult(targetPlan.runId, ev.result);
        if (
          ev.outcome === "recovered" ||
          ev.outcome === "recovered_with_changes"
        ) {
          if (ev.result.finalPlanStatus === "completed") {
            this.currentRunStateMachine?.transition(
              "completed",
              "Execution recovery completed and workspace reconciled"
            );
          } else {
            this.currentRunStateMachine?.transition(
              "idle",
              "Execution recovery succeeded; plan ready for continuation"
            );
          }
        } else if (ev.outcome === "still_blocked") {
          this.currentRunStateMachine?.transition(
            "idle",
            `Execution recovery still blocked: ${ev.result.blockingReasons?.join("; ") || "inconsistent workspace"}`
          );
        } else if (ev.outcome === "failed") {
          this.currentRunStateMachine?.transition(
            "failed",
            `Execution recovery failed: ${ev.result.failureReason || "unknown error"}`
          );
        } else if (ev.outcome === "cancelled") {
          this.currentRunStateMachine?.transition(
            "cancelled",
            `Execution recovery cancelled: ${ev.result.cancellationReason || "user request"}`
          );
        }
      } else if (ev.type === "recovery_completed" && "result" in ev) {
        this.diagnosticsManager.recordRecoveryResult(targetPlan.runId, ev.result);
      } else if (ev.type === "recovery_failed") {
        this.diagnosticsManager.recordRecoveryResult(targetPlan.runId, ev.result);
      }
    }
  }

  public getRecoveryContinuationManager(): RecoveryContinuationManager {
    return this.recoveryContinuationManager;
  }

  public async prepareRecoveryContinuation(
    options: {
      cwd?: string;
      recoveryResult?: ExecutionRecoveryResult;
      recoveryOutcome?: RecoveryOutcomeStatus;
      userRequest?: string;
    } = {}
  ): Promise<RecoveryContinuationPreparation> {
    const targetPlan = this.currentPlan;
    if (!targetPlan) {
      throw new Error("No plan available for recovery continuation.");
    }
    const targetCwd = options.cwd || process.cwd();
    return this.recoveryContinuationManager.prepareContinuation(targetPlan, {
      cwd: targetCwd,
      recoveryResult: options.recoveryResult,
      recoveryOutcome: options.recoveryOutcome,
      userRequest: options.userRequest
    });
  }

  public async *continueRecoveredPlan(
    preparation: RecoveryContinuationPreparation,
    request: RecoveryContinuationRequest
  ): AsyncIterable<AgentEvent> {
    const targetPlan = this.currentPlan;
    if (!targetPlan) {
      throw new Error("No plan available for recovery continuation.");
    }

    for await (const ev of this.recoveryContinuationManager.executeContinuation(
      targetPlan,
      preparation,
      request
    )) {
      yield ev;

      if (ev.type === "recovery_continuation_started") {
        this.currentRunStateMachine?.transition(
          "executing",
          `Recovery continuation started for plan ${ev.planId}`
        );
      } else if (ev.type === "recovery_continuation_completed") {
        this.diagnosticsManager.recordContinuationResult(
          targetPlan.runId,
          ev.result
        );
        if (ev.result.finalPlanStatus === "completed") {
          this.currentRunStateMachine?.transition(
            "completed",
            "Recovery continuation completed all plan steps"
          );
        } else {
          this.currentRunStateMachine?.transition(
            "idle",
            `Recovery continuation finished with plan status ${ev.result.finalPlanStatus}`
          );
        }
      } else if (ev.type === "recovery_continuation_blocked") {
        this.diagnosticsManager.recordContinuationResult(
          targetPlan.runId,
          ev.result
        );
        this.currentRunStateMachine?.transition(
          "idle",
          `Recovery continuation blocked: ${ev.blockingReasons?.join("; ")}`
        );
      } else if (ev.type === "recovery_continuation_failed") {
        this.diagnosticsManager.recordContinuationResult(
          targetPlan.runId,
          ev.result
        );
        this.currentRunStateMachine?.transition(
          "failed",
          `Recovery continuation failed: ${ev.reason}`
        );
      } else if (ev.type === "recovery_continuation_cancelled") {
        this.diagnosticsManager.recordContinuationResult(
          targetPlan.runId,
          ev.result
        );
        this.currentRunStateMachine?.transition(
          "cancelled",
          `Recovery continuation cancelled: ${ev.reason}`
        );
      }
    }
  }

  public async *executeApprovedPlan(
    plan?: TaskPlan,
    options: { cwd?: string } = {}
  ): AsyncIterable<AgentEvent> {
    const targetPlan = plan || this.currentPlan;
    if (!targetPlan) {
      throw new Error("No execution plan available to execute.");
    }
    const runId = targetPlan.runId || `run-${Date.now()}`;
    const targetCwd = options.cwd || process.cwd();

    for await (const ev of this.planExecutor.executePlan(targetPlan, {
      runId,
      cwd: targetCwd,
      signal: this.activeController?.signal,
      initialFingerprint: this.currentWorkspaceFingerprint,
      emitRunEvents: this.emitRunEvents
    })) {
      yield ev;

      if (ev.type === "final_reconciliation_started") {
        this.currentRunStateMachine?.transition(
          "reconciling",
          "Final workspace reconciliation started"
        );
      } else if (ev.type === "final_reconciliation_completed") {
        this.currentRunStateMachine?.transition(
          "completed",
          "Final workspace reconciliation completed successfully"
        );
      } else if (ev.type === "plan_blocked") {
        const req = this.decisionManager.createDecisionRequest({
          runId,
          planId: ev.planId,
          blockedStepId: ev.blockedStepId || "",
          affectedStepIds: ev.affectedSteps,
          reason: ev.reason
        });
        this.diagnosticsManager.recordDecisionRequest(runId, req);
        yield {
          type: "execution_decision_requested",
          request: req,
          timestamp: Date.now()
        };
      }
    }
  }

  public async *resumeExecution(
    planId?: string,
    options: { cwd?: string } = {}
  ): AsyncIterable<AgentEvent> {
    const targetPlan = planId ? await this.replanManager.getPlan(planId) : this.currentPlan;
    if (!targetPlan) {
      throw new Error("No execution plan available to resume.");
    }
    const runId = targetPlan.runId || `run-${Date.now()}`;
    const targetCwd = options.cwd || process.cwd();

    for await (const ev of this.planExecutor.executePlan(
      targetPlan,
      {
        runId,
        cwd: targetCwd,
        signal: this.activeController?.signal,
        initialFingerprint: this.currentWorkspaceFingerprint,
        emitRunEvents: this.emitRunEvents
      },
      { isResume: true }
    )) {
      yield ev;

      if (ev.type === "final_reconciliation_started") {
        this.currentRunStateMachine?.transition(
          "reconciling",
          "Final workspace reconciliation started"
        );
      } else if (ev.type === "final_reconciliation_completed") {
        this.currentRunStateMachine?.transition(
          "completed",
          "Final workspace reconciliation completed successfully"
        );
      } else if (ev.type === "plan_blocked") {
        const req = this.decisionManager.createDecisionRequest({
          runId,
          planId: ev.planId,
          blockedStepId: ev.blockedStepId || "",
          affectedStepIds: ev.affectedSteps,
          reason: ev.reason
        });
        this.diagnosticsManager.recordDecisionRequest(runId, req);
        yield {
          type: "execution_decision_requested",
          request: req,
          timestamp: Date.now()
        };
      }
    }
  }

  public async prepareResume(
    runId: string,
    cwd: string
  ): Promise<ResumePreparation> {
    return this.resumeManager.prepareResume(runId, cwd);
  }

  public async *resumeRun(
    runId: string,
    options: ResumeRunOptions = {}
  ): AsyncIterable<AgentEvent> {
    const originalRun = await this.historyStore.getRun(runId);
    if (!originalRun) {
      throw new Error(`Run not found in history: ${runId}`);
    }

    const targetCwd = options.cwd || originalRun.cwd;
    const prep = await this.resumeManager.prepareResume(runId, targetCwd);

    if (!prep.canResume) {
      throw new Error(prep.explanation);
    }

    if (!options.approved) {
      throw new Error("Explicit user approval is required to resume a task.");
    }

    const resumeMessage = this.resumeManager.buildResumeContext(
      originalRun,
      prep
    );

    yield* this.run({
      message: resumeMessage,
      cwd: targetCwd,
      parentRunId: originalRun.runId,
      resumeDepth: prep.resumeDepth
    });
  }

  public async getHistoricalRun(
    runId: string
  ): Promise<DurableRunRecord | null> {
    return this.historyStore.getRun(runId);
  }

  public async getRunLineage(runId: string): Promise<DurableRunRecord[]> {
    return this.historyStore.getRunLineage(runId);
  }

  public async listHistoricalRuns(options?: {
    projectId?: string;
    limit?: number;
    allProjects?: boolean;
    cwd?: string;
  }): Promise<DurableRunRecord[]> {
    let projectId = options?.projectId;
    if (!projectId && !options?.allProjects) {
      if (this.currentProjectId) {
        projectId = this.currentProjectId;
      } else if (options?.cwd) {
        try {
          projectId = await getProjectIdentifier(options.cwd, this.gitRepository);
        } catch {
          // ignore
        }
      }
    }
    return this.historyStore.listRuns({
      projectId: options?.allProjects ? undefined : projectId,
      limit: options?.limit
    });
  }

  public getRunStateMachine(): AgentRunStateMachine | undefined {
    return this.currentRunStateMachine;
  }

  public getRunSummary(runId?: string): RunSummary | undefined {
    if (runId) {
      return this.diagnosticsManager.getRunSummary(runId);
    }
    return this.diagnosticsManager.getLatestRunSummary();
  }

  public getRunEvents(runId?: string): AgentEvent[] | undefined {
    if (runId) {
      return this.diagnosticsManager.getRunEvents(runId);
    }
    const latest = this.diagnosticsManager.getLatestRunSummary();
    return latest ? this.diagnosticsManager.getRunEvents(latest.runId) : undefined;
  }

  public listRuns(): RunSummary[] {
    return this.diagnosticsManager.listRuns();
  }

  public getLatestRunSummary(): RunSummary | undefined {
    return this.diagnosticsManager.getLatestRunSummary();
  }

  public getDiagnosticsManager(): RunDiagnosticsManager {
    return this.diagnosticsManager;
  }

  public getGitRepository(): GitRepository | undefined {
    return this.gitRepository;
  }

  public getApprovalResolver(): ApprovalResolver | undefined {
    return this.approvalResolver;
  }

  public getProductRuntime(options?: {
    initialCwd?: string;
    initialSessionId?: string;
  }): ProductRuntime {
    return new DefaultProductRuntime({
      agentRuntime: this,
      gitRepository: this.gitRepository,
      approvalResolver: this.approvalResolver,
      initialCwd: options?.initialCwd,
      initialSessionId: options?.initialSessionId
    });
  }

  public assessTaskRisk(context: TaskRiskContext): TaskRiskAssessment {
    return this.executionPolicy.assess(context);
  }

  public getState(): AgentState {
    return {
      ...this.state,
      messages: [...this.state.messages],
      tokenUsage: this.state.tokenUsage ? { ...this.state.tokenUsage } : undefined,
      activePlan: this.state.activePlan
        ? {
            ...this.state.activePlan,
            steps: this.state.activePlan.steps.map((s) => ({ ...s }))
          }
        : undefined
    };
  }

  public getPlan(): LegacyTaskPlan | undefined {
    return this.state.activePlan;
  }

  public setPlan(plan: LegacyTaskPlan): void {
    this.state.activePlan = plan;
  }

  public clear(): void {
    this.state.messages = [];
    this.state.activePlan = undefined;
    this.state.verificationAttempts = 0;
    this.lastToolCallKey = null;
    this.consecutiveToolCallCount = 0;
    this.completionTracker.reset();
    this.sessionActivatedSkills.clear();
    this.activeSkillCapabilities.clear();
    this.state.status = "idle";
    if (this.repositoryExplorer) {
      this.repositoryExplorer.invalidate();
    }
    if (this.codeContextSelector) {
      this.codeContextSelector.invalidate();
    }
  }

  public restoreSession(data: PersistedSessionData): void {
    this.state.sessionId = data.sessionId;
    this.state.messages = [...(data.messages || [])];
    this.state.status =
      data.status === "completed"
        ? "completed"
        : data.status === "cancelled"
          ? "cancelled"
          : data.status === "blocked"
            ? "failed"
            : "idle";
    this.state.verificationAttempts = 0;
    this.lastToolCallKey = null;
    this.consecutiveToolCallCount = 0;
    this.completionTracker.reset();
    this.sessionActivatedSkills.clear();
    this.activeSkillCapabilities.clear();
    for (const skillName of extractActiveSkillsFromMessages(this.state.messages)) {
      this.sessionActivatedSkills.add(skillName);
      const skill = this.skillRegistry?.get(skillName);
      for (const cap of skill?.capabilities ?? []) {
        this.activeSkillCapabilities.add(cap);
      }
    }
  }

  public transitionRunStateDirect(
    nextStatus: AgentRunStatus,
    reason: string
  ): AgentRunTransitionResult {
    if (!this.currentRunStateMachine) {
      return {
        success: false,
        from: "idle",
        to: nextStatus,
        reason,
        error: "No active run state machine"
      };
    }
    const res = this.currentRunStateMachine.transition(nextStatus, reason);
    if (res.success) {
      if (nextStatus === "completed") {
        this.state.status = "completed";
      } else if (nextStatus === "cancelled") {
        this.state.status = "cancelled";
      } else if (nextStatus === "failed") {
        this.state.status = "failed";
      } else {
        this.state.status = "running";
      }
    }
    return res;
  }

  private *transitionRunState(
    nextStatus: AgentRunStatus,
    reason: string
  ): Generator<AgentEvent, AgentRunTransitionResult, undefined> {
    if (!this.currentRunStateMachine) {
      return {
        success: false,
        from: "idle",
        to: nextStatus,
        reason,
        error: "No active run state machine"
      };
    }

    const runId = this.currentRunStateMachine.getContext().runId;
    const currentStatus = this.currentRunStateMachine.getState();
    const result = this.currentRunStateMachine.transition(nextStatus, reason);

    if (result.success) {
      if (nextStatus === "completed") {
        this.state.status = "completed";
      } else if (nextStatus === "cancelled") {
        this.state.status = "cancelled";
      } else if (nextStatus === "failed") {
        this.state.status = "failed";
      } else {
        this.state.status = "running";
      }

      const stateEv: AgentEvent = {
        type: "state_changed",
        runId,
        from: currentStatus,
        to: nextStatus,
        reason,
        timestamp: Date.now()
      };
      this.diagnosticsManager.recordStateChange(runId, {
        timestamp: Date.now(),
        from: currentStatus,
        to: nextStatus,
        reason
      });
      this.diagnosticsManager.recordEvent(runId, stateEv);

      if (this.emitRunEvents) {
        yield stateEv;
      }

      if (nextStatus === "completed") {
        this.diagnosticsManager.completeRun(runId, "completed");
        const termEv: AgentEvent = {
          type: "run_completed",
          runId
        };
        this.diagnosticsManager.recordEvent(runId, termEv);
        if (this.emitRunEvents) {
          yield termEv;
        }
      } else if (nextStatus === "failed") {
        this.diagnosticsManager.completeRun(runId, "failed", reason);
        const termEv: AgentEvent = {
          type: "run_failed",
          runId,
          error: reason
        };
        this.diagnosticsManager.recordEvent(runId, termEv);
        if (this.emitRunEvents) {
          yield termEv;
        }
      } else if (nextStatus === "cancelled") {
        this.diagnosticsManager.completeRun(runId, "cancelled", reason);
        const termEv: AgentEvent = {
          type: "run_cancelled",
          runId
        };
        this.diagnosticsManager.recordEvent(runId, termEv);
        if (this.emitRunEvents) {
          yield termEv;
        }
      }
    }

    return result;
  }

  async *run(input: AgentInput): AsyncIterable<AgentEvent> {
    if (input.sessionId && this.state.messages.length === 0) {
      this.state.sessionId = input.sessionId;
    }

    this.currentParentRunId = input.parentRunId;
    this.currentResumeDepth = input.resumeDepth;
    this.state.status = "running";
    this.activeController = new AbortController();
    this.completionTracker.reset();
    this.completionTracker.setRequest(input.message);
    this.lastToolCallKey = null;
    this.consecutiveToolCallCount = 0;
    this.runToolCallCounts.clear();
    this.readToolCallRecordIds.clear();
    this.lastModelUncompactedToolIds.clear();
    this.haltToolExecutionForRun = false;
    this.haltToolExecutionReason = undefined;
    this.state.verificationAttempts = 0;

    const stateMachine = new DefaultAgentRunStateMachine({
      cwd: input.cwd,
      maxVerificationAttempts: this.maxVerificationAttempts
    });
    this.currentRunStateMachine = stateMachine;
    const runId = stateMachine.getContext().runId;

    if (this.gitRepository) {
      try {
        const isRepo = await this.gitRepository.isRepository(input.cwd);
        if (isRepo) {
          const baseline = await this.gitRepository.getSnapshot(input.cwd);
          this.completionTracker.setBaselineSnapshot(baseline);
          this.currentWorkspaceFingerprint = {
            capturedAt: Date.now(),
            gitBranch: baseline.branch || undefined,
            isGitDirty: baseline.files.length > 0
          };
        }
      } catch {
        // ignore git errors
      }
    }

    try {
      this.currentProjectId = await getProjectIdentifier(
        input.cwd,
        this.gitRepository
      );
      if (!this.currentWorkspaceFingerprint) {
        this.currentWorkspaceFingerprint = await captureWorkspaceFingerprint(
          input.cwd,
          undefined,
          this.gitRepository
        );
      }
    } catch {
      // Ignore
    }

    const initialRisk = this.executionPolicy.assess({
      userMessage: input.message,
      cwd: input.cwd,
      affectedFiles: [],
      operations: []
    });

    this.diagnosticsManager.startRun({
      runId,
      parentRunId: this.currentParentRunId,
      resumeDepth: this.currentResumeDepth,
      cwd: input.cwd,
      userRequest: input.message,
      riskLevel: initialRisk.level,
      riskReasons: initialRisk.reasons,
      requiresCheckpoint: initialRisk.requiresCheckpoint,
      requiresExplicitApproval: initialRisk.requiresExplicitApproval,
      maxVerificationAttempts: this.maxVerificationAttempts,
      maxRecoveryAttempts: 1
    });

    // Persist initial (interrupted) run record
    const initialSummary = this.diagnosticsManager.getRunSummary(runId);
    if (initialSummary) {
      try {
        await this.historyStore.saveRun(
          {
            ...initialSummary,
            finalStatus: "interrupted"
          },
          this.currentProjectId,
          this.currentWorkspaceFingerprint,
          this.currentParentRunId,
          this.currentResumeDepth
        );
      } catch {
        // Non-fatal persistence error
      }
    }

    const runStartedEv: AgentEvent = { type: "run_started", runId };
    this.diagnosticsManager.recordEvent(runId, runStartedEv);
    if (this.emitRunEvents) {
      yield runStartedEv;
    }

    yield* this.transitionRunState(
      "planning",
      "Task started and context initialized"
    );

    try {
      const activeSkillNames =
        this.skillDisclosureMode === "progressive"
          ? Array.from(this.sessionActivatedSkills)
          : this.skillRegistry
            ? this.skillRegistry.list().map((s) => s.name)
            : [];
      this.currentPlan = await this.planner.createPlan({
        runId,
        userMessage: input.message,
        cwd: input.cwd,
        activeSkills: activeSkillNames,
        authoritativeRisk: initialRisk.level,
        affectedFiles: []
      });
      if (this.currentPlan) {
        this.diagnosticsManager.recordPlan(runId, this.currentPlan);
        if (this.emitRunEvents) {
          yield { type: "plan_created", plan: this.currentPlan };
        }
      }
    } catch {
      // Non-fatal planning error
    }

    if (
      initialRisk.requiresCheckpoint &&
      this.checkpointManager &&
      !this.completionTracker.getSummary().checkpointId
    ) {
      try {
        const cpRes = await this.checkpointManager.create({
          cwd: input.cwd,
          taskId: this.state.sessionId,
          reason:
            initialRisk.reasons.join("; ") || "Elevated/Critical risk task",
          signal: this.activeController.signal
        });
        if (cpRes.success && cpRes.checkpoint) {
          this.completionTracker.setCheckpointId(cpRes.checkpoint.id);
        }
      } catch {
        // ignore checkpoint creation errors
      }
    }

    this.state.messages.push({
      role: "user",
      content: input.message
    });

    const decision = this.executionStrategy.decide(input.message, {
      projectProfile: this.projectContext?.profile,
      activePlan: this.state.activePlan,
      verificationAttempts: this.state.verificationAttempts
    });

    let explorationResult: ExplorationResult | undefined;
    if (decision.shouldExplore && this.repositoryExplorer) {
      try {
        explorationResult = await this.repositoryExplorer.explore(input.message, {
          cwd: input.cwd,
          projectProfile: this.projectContext?.profile,
          signal: this.activeController.signal
        });
      } catch {
        // ignore exploration errors
      }
    }

    let codeContext: CodeContextResult | undefined;
    if (decision.shouldSelectContext && this.codeContextSelector && explorationResult) {
      try {
        codeContext = await this.codeContextSelector.selectContext(
          explorationResult,
          input.message,
          {
            cwd: input.cwd,
            signal: this.activeController.signal
          }
        );
      } catch {
        // ignore selection error
      }
    }

    const policies = this.policyRegistry.list();
    const shouldActivateSkills =
      Boolean(this.skillRegistry && this.activationPolicy) &&
      decision.taskKind !== "git_inspect" &&
      decision.taskKind !== "conceptual";

    let activeSkillsForRun: Skill[] = [];
    let availableSkillsForCatalog: Skill[] = [];
    let recommendedSkillsForCatalog: Skill[] = [];

    if (this.skillDisclosureMode === "progressive") {
      if (this.skillRegistry && !this.isForkedSkillRun) {
        availableSkillsForCatalog = this.skillRegistry
          .list()
          .filter((s) => !s.disableModelInvocation);
        if (shouldActivateSkills && this.activationPolicy) {
          const recommended = this.activationPolicy.activate(
            input.message,
            this.skillRegistry,
            this.projectContext
          );
          recommendedSkillsForCatalog = recommended.skills.filter(
            (s) => !s.disableModelInvocation
          );
        }
      }
      if (this.sessionActivatedSkills.size > 0) {
        this.diagnosticsManager.recordSkills(
          runId,
          Array.from(this.sessionActivatedSkills)
        );
      }
    } else if (shouldActivateSkills && this.skillRegistry && this.activationPolicy) {
      const activated = this.activationPolicy.activate(
        input.message,
        this.skillRegistry,
        this.projectContext
      );
      activeSkillsForRun = activated.skills;
      if (activeSkillsForRun.length > 0) {
        const names = activeSkillsForRun.map((s) => s.name);
        this.diagnosticsManager.recordSkills(runId, names);
        for (const s of activeSkillsForRun) {
          this.sessionActivatedSkills.add(s.name);
          for (const cap of s.capabilities ?? []) {
            this.activeSkillCapabilities.add(cap);
          }
        }
        yield { type: "skills_activated", skills: names };
      }
    }

    const activeExecutionMode = input.executionMode ?? this.defaultExecutionMode;

    const composedPrompt = composeSystemPromptParts({
      baseSystemPrompt: this.systemPrompt,
      policies,
      projectContext: this.projectContext,
      skillDisclosureMode: this.isForkedSkillRun ? "inline" : this.skillDisclosureMode,
      activeSkills: activeSkillsForRun,
      availableSkills: availableSkillsForCatalog,
      recommendedSkills: recommendedSkillsForCatalog,
      tokenOptimizer: activeSkillsForRun.length > 0 ? this.tokenOptimizer : undefined,
      explorationResult,
      codeContext,
      strategyGuidance: decision.guidance,
      taskKind: decision.taskKind,
      readOnlyTask: decision.readOnly || activeExecutionMode === "plan",
      executionMode: activeExecutionMode
    });
    const activeSystemPrompt = composedPrompt.system;
    const requestReasoningEffort = this.resolveReasoningEffort(decision);

    const effectiveMaxTurns = this.resolveTurnBudget(decision);
    let turnCount = 0;
    let emptyToolNudgeSent = false;
    let hasEmittedCompactedNotice = false;
    let forceFinalResponse = false;
    let finalSynthesisExecuted = false;
    try {
      while (turnCount < effectiveMaxTurns || (forceFinalResponse && !finalSynthesisExecuted)) {
        const isForcedFinalTurn = forceFinalResponse;
        if (isForcedFinalTurn) {
          finalSynthesisExecuted = true;
        } else {
          turnCount++;
        }
        if (this.activeController.signal.aborted) {
          throw new Error("Request aborted");
        }

        const registeredTools = this.registry.list();
        const modeFilteredTools =
          activeExecutionMode === "plan"
            ? registeredTools.filter(
                (t) =>
                  (t.permissionCategory || "read") === "read" ||
                  READ_ONLY_PLAYWRIGHT_MCP_TOOLS.has(t.name)
              )
            : registeredTools;
        const toolDefinitions = isForcedFinalTurn
          ? []
          : modeFilteredTools
              .slice()
              .sort((a, b) => {
                const aMcp = a.name.startsWith("mcp_") ? 1 : 0;
                const bMcp = b.name.startsWith("mcp_") ? 1 : 0;
                if (aMcp !== bMcp) return aMcp - bMcp;
                return a.name.localeCompare(b.name);
              })
              .map((t) => ({
                name: t.name,
                description: t.description,
                inputSchema: t.inputSchema
              }));

        const maxContext =
          this.modelProvider.capabilities.maxContextTokens || 32768;
        const systemTokens = estimateTokens(activeSystemPrompt);
        const outputReserve = 2048;
        const maxBudgetTokens = Math.max(
          2048,
          maxContext - outputReserve - systemTokens
        );
        const optimization = optimizeModelMessages(
          this.state.messages,
          maxBudgetTokens
        );
        const modelMessages = optimization.messages;
        this.lastModelUncompactedToolIds = new Set(
          modelMessages
            .filter(
              (m) =>
                m.role === "tool" &&
                Boolean(m.toolCallId) &&
                !m.content?.includes("omitted for context budget")
            )
            .map((m) => m.toolCallId!)
        );

        if (optimization.compacted && !hasEmittedCompactedNotice) {
          hasEmittedCompactedNotice = true;
          yield {
            type: "context_compacted",
            droppedTurnsCount: optimization.droppedTurnsCount,
            savedTokens: optimization.savedTokens,
            timestamp: Date.now()
          };
        } /*
        );

        */ const request: ModelRequest = {
          system: activeSystemPrompt,
          systemPrefixSplit: {
            staticPrefix: composedPrompt.staticPrefix,
            dynamicSuffix: composedPrompt.dynamicSuffix
          },
          ...(requestReasoningEffort ? { reasoningEffort: requestReasoningEffort } : {}),
          messages: modelMessages,
          tools: toolDefinitions.length ? toolDefinitions : undefined
        };

        let accumulatedText = "";
        const toolCallsForTurn: ToolCall[] = [];
        const executedToolCallIds = new Set<string>();
        let assistantMessageForTurn: ModelMessage | null = null;
        let turnError: Error | null = null;
        let hasDispatchedToolsInTurn = false;
        const reqStartedAt = Date.now();
        const reqPerfStart = performance.now();
        let firstTokenAt: number | undefined;
        let firstTokenPerf: number | undefined;
        let iterationFallbacks = 0;
        let iterationUsage: TokenUsage | undefined;

        const stream = this.modelProvider.generate(
          request,
          this.activeController.signal
        );

        try {
          for await (const event of stream) {
            if (event.type === "text_delta") {
              if (firstTokenPerf === undefined) {
                firstTokenPerf = performance.now();
                firstTokenAt = Date.now();
              }
              accumulatedText += event.content;
              yield { type: "text", content: event.content };
            } else if (event.type === "tool_call") {
              if (firstTokenPerf === undefined) {
                firstTokenPerf = performance.now();
                firstTokenAt = Date.now();
              }
              toolCallsForTurn.push(event.call);
            yield { type: "tool_call", call: event.call };
            if (this.eagerToolDispatch && !isForcedFinalTurn) {
              if (executedToolCallIds.has(event.call.id)) {
                continue;
              }
              if (!assistantMessageForTurn) {
                assistantMessageForTurn = {
                  role: "assistant",
                  content: accumulatedText
                    ? accumulatedText.replace(/<(?:think|thinking)>[\s\S]*?<\/(?:think|thinking)>/g, "").trim() || undefined
                    : undefined,
                  toolCalls: [event.call]
                };
                this.state.messages.push(assistantMessageForTurn);
              } else {
                if (!assistantMessageForTurn.toolCalls) {
                  assistantMessageForTurn.toolCalls = [event.call];
                } else if (!assistantMessageForTurn.toolCalls.some((c) => c.id === event.call.id)) {
                  assistantMessageForTurn.toolCalls.push(event.call);
                }
              }
              executedToolCallIds.add(event.call.id);
              if (this.haltToolExecutionForRun || this.currentRunStateMachine?.isTerminal()) {
                yield* this.emitHaltedToolResult(event.call);
              } else {
                hasDispatchedToolsInTurn = true;
                yield* this.dispatchToolCall(event.call, runId, input);
              }
            }
          } else if (event.type === "completed") {
            iterationUsage = event.usage;
            if (event.usage) {
              const currentUsage = this.state.tokenUsage || {};
              const nextUsage: TokenUsage = {
                inputTokens:
                  (currentUsage.inputTokens || 0) +
                  (event.usage.inputTokens || 0),
                outputTokens:
                  (currentUsage.outputTokens || 0) +
                  (event.usage.outputTokens || 0),
                totalTokens:
                  (currentUsage.totalTokens || 0) +
                  (event.usage.totalTokens || 0)
              };
              if (
                currentUsage.cachedTokens !== undefined ||
                event.usage.cachedTokens !== undefined
              ) {
                nextUsage.cachedTokens =
                  (currentUsage.cachedTokens || 0) +
                  (event.usage.cachedTokens || 0);
              }
              if (
                currentUsage.reasoningTokens !== undefined ||
                event.usage.reasoningTokens !== undefined
              ) {
                nextUsage.reasoningTokens =
                  (currentUsage.reasoningTokens || 0) +
                  (event.usage.reasoningTokens || 0);
              }
              this.state.tokenUsage = nextUsage;
              this.diagnosticsManager.recordTokenUsage(runId, nextUsage);
            }
          } else if (event.type === "fallback") {
            iterationFallbacks++;
            if (hasDispatchedToolsInTurn) {
              // Situation D: Failure after tool dispatch
              // Do not automatically replay the turn if doing so could duplicate a side effect.
              // Stop at a safe execution boundary.
              turnError = new Error(
                `Provider fallback blocked at safe execution boundary: tool calls were already dispatched in the current turn.`
              );
              yield { type: "error", error: turnError };
              break;
            }

            const tokensDiscarded = accumulatedText.length > 0 ? Math.ceil(accumulatedText.length / 4) : 0;
            const partialTextInterrupted = Boolean(event.partialTextInterrupted || accumulatedText.length > 0);

            // Situations B & C: Discard partial text and incomplete/uncommitted tool calls
            accumulatedText = "";
            toolCallsForTurn.length = 0;

            const fallbackRecord = {
              fromProvider: event.fromProvider,
              toProvider: event.toProvider,
              reason: event.reason,
              category: event.category || "quota_exhaustion",
              attempt: event.attempt,
              maxAttempts: event.maxAttempts,
              timestamp: event.timestamp || Date.now(),
              partialTextInterrupted,
              tokensDiscarded,
              attemptId: event.attemptId
            };
            this.diagnosticsManager.recordFallbackDecision(runId, fallbackRecord);

            // Sync provider attempt history if available
            if (hasAttemptHistory(this.modelProvider)) {
              const attempts = this.modelProvider.getAttemptHistory();
              for (const att of attempts) {
                this.diagnosticsManager.recordProviderAttempt(runId, att);
              }
            }

            yield {
              type: "provider_fallback_attempt",
              runId,
              fromProvider: event.fromProvider,
              toProvider: event.toProvider,
              reason: event.reason,
              category: event.category,
              attempt: event.attempt,
              maxAttempts: event.maxAttempts,
              timestamp: fallbackRecord.timestamp,
              partialTextInterrupted,
              attemptId: event.attemptId,
              tokensDiscarded
            };
          } else if (event.type === "error") {
            turnError = event.error;
            yield { type: "error", error: event.error };
            break;
          }
          }
        } catch (streamErr: unknown) {
          if (!turnError) {
            turnError = streamErr instanceof Error ? streamErr : new Error(String(streamErr));
          }
          throw streamErr;
        } finally {
          const reqDurationMs = Math.max(0, Math.round(performance.now() - reqPerfStart));
          const reqCompletedAt = reqStartedAt + reqDurationMs;
          const reqTtftMs =
            firstTokenPerf !== undefined
              ? Math.max(0, Math.round(firstTokenPerf - reqPerfStart))
              : undefined;
          const activeProviderId =
            (this.modelProvider as { activeProvider?: { id: string } }).activeProvider?.id ??
            this.modelProvider.id;
          const retryCount = this.modelProvider.getLastRetryCount?.() ?? 0;
          const isCancelledTurn =
            turnError !== null &&
            (this.activeController.signal.aborted ||
              turnError.message.toLowerCase().includes("abort") ||
              turnError.message.toLowerCase().includes("cancel"));
          this.diagnosticsManager.recordModelRequest(runId, {
            id: `${runId}-req-${turnCount}`,
            iteration: turnCount,
            providerId: activeProviderId,
            model: this.modelProvider.model,
            startedAt: reqStartedAt,
            firstTokenAt,
            completedAt: reqCompletedAt,
            ttftMs: reqTtftMs,
            durationMs: reqDurationMs,
            retryCount,
            fallbackCount: iterationFallbacks,
            status: turnError ? (isCancelledTurn ? "cancelled" : "failed") : "completed",
            usage: iterationUsage,
            error: turnError?.message
          });
        }

        // Sync final provider attempts if available
        if (hasAttemptHistory(this.modelProvider)) {
          const attempts = this.modelProvider.getAttemptHistory();
          for (const att of attempts) {
            this.diagnosticsManager.recordProviderAttempt(runId, att);
          }
        }

        if (turnError) {
          const isCancelled =
            this.activeController.signal.aborted ||
            turnError.message.toLowerCase().includes("abort") ||
            turnError.message.toLowerCase().includes("cancel");
          this.state.status = isCancelled ? "cancelled" : "failed";
          if (isCancelled) {
            this.completionTracker.recordCancelled();
            yield* this.transitionRunState("cancelled", "Run cancelled");
            const rollbackInfo = await this.handleCancellationRollback(input, runId);
            if (rollbackInfo) {
              if (rollbackInfo.reverted) {
                yield { type: "recovery_started", runId, checkpointId: rollbackInfo.checkpointId };
                yield { type: "recovery_completed", runId, checkpointId: rollbackInfo.checkpointId, success: true };
              }
              yield {
                type: "partial_mutation_cancelled",
                runId,
                checkpointId: rollbackInfo.checkpointId,
                modifiedFiles: rollbackInfo.modifiedFiles,
                reverted: rollbackInfo.reverted,
                message: rollbackInfo.message
              };
            }
          } else {
            this.completionTracker.recordBlocked(turnError.message);
            yield* this.transitionRunState("failed", turnError.message);
          }
          break;
        }

        const cleanAssistantContent = accumulatedText
          ? accumulatedText
              .replace(/<(?:think|thinking)>[\s\S]*?<\/(?:think|thinking)>/g, "")
              .trim()
          : "";

        const hasNoVisibleContent = cleanAssistantContent.length === 0;
        const effectiveToolCalls = isForcedFinalTurn ? [] : toolCallsForTurn;

        if (assistantMessageForTurn) {
          assistantMessageForTurn.content = cleanAssistantContent || undefined;
          assistantMessageForTurn.toolCalls =
            effectiveToolCalls.length > 0 ? effectiveToolCalls : assistantMessageForTurn.toolCalls;
        } else if (effectiveToolCalls.length > 0) {
          this.state.messages.push({
            role: "assistant",
            content: cleanAssistantContent || undefined,
            toolCalls: effectiveToolCalls
          });
        } else if (!hasNoVisibleContent) {
          this.state.messages.push({
            role: "assistant",
            content: cleanAssistantContent
          });
        } else if (!emptyToolNudgeSent && !isForcedFinalTurn) {
          this.state.messages.push({
            role: "assistant",
            content: "(acknowledged)"
          });
          emptyToolNudgeSent = true;
          const msgCount = this.state.messages.length;
          const priorMsg = msgCount >= 2 ? this.state.messages[msgCount - 2] : undefined;
          const isAfterToolResult = priorMsg?.role === "tool";
          const nudgePrompt = isAfterToolResult
            ? "Please provide your analysis and answer based on the tool results above, and proceed with any remaining steps."
            : "Please provide a clear and helpful response to the request.";
          this.state.messages.push({
            role: "user",
            content: nudgePrompt
          });
          continue;
        } else {
          const fallbackMessage = isForcedFinalTurn
            ? this.buildDeterministicStopSummary(
                this.haltToolExecutionReason || `Maximum turn limit (${effectiveMaxTurns}) reached`
              )
            : "I didn't receive a response from the model. Context limits may have been reached or the model returned an empty response. Please try rephrasing your request or narrowing the scope.";
          yield { type: "text", content: fallbackMessage };
          this.state.messages.push({
            role: "assistant",
            content: fallbackMessage
          });
        }

        if (effectiveToolCalls.length === 0) {
          if (
            this.currentRunStateMachine &&
            !this.currentRunStateMachine.isTerminal()
          ) {
            yield* this.transitionRunState(
              "completed",
              "Task execution finished"
            );
          }

          if (this.gitRepository) {
            try {
              const isRepo = await this.gitRepository.isRepository(input.cwd);
              if (isRepo) {
                const postTask = await this.gitRepository.getSnapshot(input.cwd);
                this.completionTracker.setPostTaskSnapshot(postTask);

                const baseline = this.completionTracker.getBaselineSnapshot() || null;
                const currentSum = this.completionTracker.getSummary();
                const fecodePaths = currentSum.changeSet
                  ? currentSum.changeSet.files.map((f) => f.path)
                  : currentSum.completedFiles;

                const attribution = computeChangeAttribution(
                  baseline,
                  postTask,
                  fecodePaths
                );
                this.completionTracker.setGitAttribution(attribution);
              }
            } catch {
              // ignore git errors
            }
          }

          const summary = this.completionTracker.evaluateCompletion({
            activePlan: this.state.activePlan
          });
          if (
            this.state.activePlan !== undefined ||
            summary.completedFiles.length > 0 ||
            summary.verifiedCommands.length > 0 ||
            summary.completedRequirements.length > 0 ||
            summary.status === "blocked"
          ) {
            yield { type: "task_summary", summary };
          }
          yield { type: "done" };
          break;
        }

        if (
          this.currentRunStateMachine &&
          this.currentRunStateMachine.getState() === "planning"
        ) {
          yield* this.transitionRunState(
            "executing",
            "Tool execution started"
          );
        }

        for (const call of effectiveToolCalls) {
          if (executedToolCallIds.has(call.id)) {
            continue;
          }
          executedToolCallIds.add(call.id);
          if (this.haltToolExecutionForRun || this.currentRunStateMachine?.isTerminal()) {
            yield* this.emitHaltedToolResult(call);
            continue;
          }
          hasDispatchedToolsInTurn = true;
          yield* this.dispatchToolCall(call, runId, input);
        }

        if (this.haltToolExecutionForRun) {
          forceFinalResponse = true;
        } else if (turnCount >= effectiveMaxTurns && !forceFinalResponse) {
          forceFinalResponse = true;
          this.haltToolExecutionForRun = true;
          this.haltToolExecutionReason = `Reached maximum turn limit (${effectiveMaxTurns})`;
          this.completionTracker.recordBlocked(this.haltToolExecutionReason);
          this.state.messages.push({
            role: "user",
            content: `[SYSTEM NOTICE] Maximum turn limit (${effectiveMaxTurns}) reached. Do not call any tools. Summarize your verified findings, modified files, and any unresolved issues clearly for the user.`
          });
        }
      }
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err));
      const isCancelled =
        this.activeController?.signal.aborted ||
        error.message.toLowerCase().includes("abort") ||
        error.message.toLowerCase().includes("cancel");

      if (isCancelled) {
        this.completionTracker.recordCancelled();
        yield* this.transitionRunState("cancelled", "Run cancelled");
        const rollbackInfo = await this.handleCancellationRollback(input, runId);
        if (rollbackInfo) {
          if (rollbackInfo.reverted) {
            yield { type: "recovery_started", runId, checkpointId: rollbackInfo.checkpointId };
            yield { type: "recovery_completed", runId, checkpointId: rollbackInfo.checkpointId, success: true };
          }
          yield {
            type: "partial_mutation_cancelled",
            runId,
            checkpointId: rollbackInfo.checkpointId,
            modifiedFiles: rollbackInfo.modifiedFiles,
            reverted: rollbackInfo.reverted,
            message: rollbackInfo.message
          };
        }
      } else {
        this.completionTracker.recordBlocked(error.message);
        yield* this.transitionRunState("failed", error.message);
      }
      yield { type: "error", error };
    } finally {
      this.activeController = null;
      if (this.currentPlan) {
        const smState = this.currentRunStateMachine?.getState();
        if (
          smState === "completed" &&
          this.currentPlan.status !== "completed"
        ) {
          try {
            this.currentPlan = transitionPlanStatus(
              this.currentPlan,
              "completed"
            );
          } catch {
            // ignore
          }
        } else if (
          (smState === "cancelled" || this.state.status === "cancelled") &&
          this.currentPlan.status !== "cancelled"
        ) {
          try {
            this.currentPlan = transitionPlanStatus(
              this.currentPlan,
              "cancelled"
            );
          } catch {
            // ignore
          }
        } else if (
          smState === "failed" &&
          this.currentPlan.status !== "failed"
        ) {
          try {
            this.currentPlan = transitionPlanStatus(
              this.currentPlan,
              "failed"
            );
          } catch {
            // ignore
          }
        }
        this.diagnosticsManager.recordPlan(runId, this.currentPlan);
      }

      const finalSummary = this.diagnosticsManager.getRunSummary(runId);
      if (finalSummary) {
        try {
          await this.historyStore.saveRun(
            finalSummary,
            this.currentProjectId,
            this.currentWorkspaceFingerprint,
            this.currentParentRunId,
            this.currentResumeDepth
          );
        } catch {
          // Non-fatal persistence error
        }
      }
    }
  }


  private resolveReasoningEffort(
    decision: import("./strategy/types.js").AgentExecutionDecision
  ): ReasoningEffortLevel | undefined {
    switch (decision.taskKind) {
      case "conceptual":
      case "git_inspect":
      case "code_inspect":
      case "explore":
      case "verify":
        return "low";
      default:
        return undefined;
    }
  }

  private resolveTurnBudget(
    decision: import("./strategy/types.js").AgentExecutionDecision
  ): number {
    if (this.hasExplicitMaxTurns) {
      return this.maxTurns;
    }
    switch (decision.taskKind) {
      case "conceptual":
        return Math.min(this.maxTurns, 4);
      case "git_inspect":
        return Math.min(this.maxTurns, 12);
      case "code_inspect":
      case "explore":
        return Math.min(this.maxTurns, 24);
      case "verify":
        return Math.min(this.maxTurns, 40);
      case "implement":
        return decision.requiresPlanning ? this.maxTurns : Math.min(this.maxTurns, 50);
      default:
        return this.maxTurns;
    }
  }

  private async *emitHaltedToolResult(call: ToolCall): AsyncGenerator<AgentEvent> {
    const reason =
      this.haltToolExecutionReason ||
      "Run reached a stopping condition; skipping further tool calls.";
    const haltedResult: ToolResult = {
      success: false,
      error: {
        code: "EXECUTION_HALTED",
        message: `${reason} Provide a concise final answer based on gathered evidence.`
      }
    };
    yield { type: "tool_result", result: haltedResult, callId: call.id };
    this.state.messages.push({
      role: "tool",
      toolCallId: call.id,
      name: call.name,
      content: sanitizeToolResultForContext(haltedResult, { source: call.name })
    });
  }

  private buildDeterministicStopSummary(reason: string): string {
    const summary = this.completionTracker.getSummary();
    const parts: string[] = [`Stopped: ${reason}.`];
    if (summary.completedFiles.length > 0) {
      parts.push(`Modified files: ${summary.completedFiles.join(", ")}.`);
    }
    if (summary.verifiedCommands.length > 0) {
      parts.push(`Passed commands: ${summary.verifiedCommands.join(", ")}.`);
    }
    if (summary.failedCommands && summary.failedCommands.length > 0) {
      parts.push(`Failed commands: ${summary.failedCommands.join(", ")}.`);
    }
    return parts.join(" ");
  }

  private async *dispatchToolCall(
    call: ToolCall,
    runId: string,
    input: AgentInput
  ): AsyncGenerator<AgentEvent> {
    if (
      this.currentRunStateMachine &&
      this.currentRunStateMachine.getState() === "planning"
    ) {
      yield* this.transitionRunState(
        "executing",
        "Tool execution started"
      );
    }
    if (
      this.activeController?.signal.aborted ||
      this.currentRunStateMachine?.getState() === "cancelled"
    ) {
      throw new Error("Request aborted");
    }
    if (this.haltToolExecutionForRun || this.currentRunStateMachine?.isTerminal()) {
      yield* this.emitHaltedToolResult(call);
      return;
    }

    // Normalize string tool arguments once upfront so policy assessment, checkpoints,
    // SafeEditValidator, approval prompts, and ToolExecutor all inspect the exact same object.
    let normalizedCall: ToolCall = call;
    let argumentParseError: string | undefined;
    if (typeof call.arguments === "string") {
      try {
        const parsed = JSON.parse(call.arguments) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          argumentParseError = "Tool arguments JSON must decode to an object.";
        } else {
          normalizedCall = { ...call, arguments: parsed };
        }
      } catch (err: unknown) {
        argumentParseError = err instanceof Error ? err.message : "Invalid JSON tool arguments.";
      }
    }

    let targetFilePath: string | undefined;
    if (normalizedCall.name === "write_file" || normalizedCall.name === "edit_file") {
      const args = (normalizedCall.arguments || {}) as { path?: string };
      targetFilePath = args.path;
    }

    this.diagnosticsManager.recordToolStart(
      runId,
      normalizedCall.name,
      normalizedCall.id,
      targetFilePath
    );

    const toolStartEv: AgentEvent = {
      type: "tool_started",
      runId,
      toolName: normalizedCall.name,
      callId: normalizedCall.id
    };
    this.diagnosticsManager.recordEvent(runId, toolStartEv);
    if (this.emitRunEvents) {
      yield toolStartEv;
    }

    const activeExecutionMode = input.executionMode ?? this.defaultExecutionMode;
    const toolContext = {
      cwd: input.cwd,
      executionMode: activeExecutionMode,
      signal: this.activeController?.signal || new AbortController().signal
    };

    const tool = this.registry.get(normalizedCall.name);
    let result: ToolResult = {
      success: false,
      error: {
        message: "Tool execution failed",
        code: "UNEXPECTED_ERROR"
      }
    };

    const callKey = canonicalizeToolCallKey(normalizedCall.name, normalizedCall.arguments);
    const manageTaskAction =
      normalizedCall.name === "manage_task"
        ? ((normalizedCall.arguments || {}) as { action?: string }).action
        : undefined;
    const isTaskPollingTool =
      normalizedCall.name === "manage_task" &&
      (manageTaskAction === "status" ||
        manageTaskAction === "wait" ||
        manageTaskAction === "list");
    const maxIdenticalCallsForTool = isTaskPollingTool
      ? Math.max(this.maxIdenticalToolCalls, 20)
      : this.maxIdenticalToolCalls;

    if (this.lastToolCallKey === callKey) {
      this.consecutiveToolCallCount++;
    } else {
      this.lastToolCallKey = callKey;
      this.consecutiveToolCallCount = 1;
    }

    const cmdArg =
      normalizedCall.name === "execute_command"
        ? ((normalizedCall.arguments || {}) as { command?: string }).command || ""
        : "";
    const isReadOnlyMemoizable =
      READ_ONLY_MEMOIZABLE_TOOLS.has(normalizedCall.name) ||
      (normalizedCall.name === "execute_command" &&
        isReadOnlyGitInspectCommand(cmdArg));

    const priorReadCallId = isReadOnlyMemoizable
      ? this.readToolCallRecordIds.get(callKey)
      : undefined;
    const hasInContextReadCache = Boolean(
      priorReadCallId && this.lastModelUncompactedToolIds.has(priorReadCallId)
    );

    const nextRunCallCount = (this.runToolCallCounts.get(callKey) ?? 0) + 1;
    this.runToolCallCounts.set(callKey, nextRunCallCount);

    let executedReadCacheHit = false;
    if (argumentParseError) {
      result = {
        success: false,
        error: {
          message: `Invalid arguments for ${normalizedCall.name}: ${argumentParseError}`,
          code: "INVALID_ARGUMENT"
        }
      };
    } else if (
      this.consecutiveToolCallCount > maxIdenticalCallsForTool ||
      nextRunCallCount > maxIdenticalCallsForTool
    ) {
      result = {
        success: false,
        error: {
          message: `Repeated identical tool call loop detected (${normalizedCall.name} called ${Math.max(this.consecutiveToolCallCount, nextRunCallCount)} times with identical arguments). Modify parameters, broaden search, or proceed with an alternative approach.`,
          code: "REPEATED_CALL_LOOP"
        }
      };
    } else if (hasInContextReadCache) {
      executedReadCacheHit = true;
      result = {
        success: true,
        output: {
          cached: true,
          priorCallId: priorReadCallId,
          message: `Identical ${normalizedCall.name} result from call '${priorReadCallId}' is already present in active context with no intervening workspace edits. Reuse that output or query a different target/range.`
        }
      };
    } else if (!tool) {
      result = {
        success: false,
        error: {
          message: `Tool not found: ${normalizedCall.name}`,
          code: "NOT_FOUND"
        }
      };
    } else {
      let affectedFilePath: string | undefined;
      if (normalizedCall.name === "write_file" || normalizedCall.name === "edit_file") {
        const args = (normalizedCall.arguments || {}) as { path?: string };
        affectedFilePath = args.path;
      }

      const normalizedArgs =
        normalizedCall.arguments && typeof normalizedCall.arguments === "object"
          ? (normalizedCall.arguments as Record<string, unknown>)
          : {};
      const skillCapsForRisk =
        normalizedCall.name !== "activate_skill" && this.activeSkillCapabilities.size > 0
          ? Array.from(this.activeSkillCapabilities)
          : undefined;
      const skillScriptCommand = detectSkillScriptCommand(
        normalizedCall.name,
        normalizedArgs,
        this.sessionActivatedSkills,
        this.skillRegistry
      );

      const toolRisk = this.executionPolicy.assess({
        userMessage: input.message,
        cwd: input.cwd,
        affectedFiles: affectedFilePath ? [affectedFilePath] : [],
        operations: [normalizedCall.name],
        skillCapabilities: skillCapsForRisk,
        skillScriptCommand
      });

      let checkpointError: ToolResult | null = null;
      if (
        toolRisk.requiresCheckpoint &&
        this.checkpointManager &&
        !this.completionTracker.getSummary().checkpointId
      ) {
        try {
          const cpRes = await this.checkpointManager.create({
            cwd: input.cwd,
            taskId: this.state.sessionId,
            reason:
              toolRisk.reasons.join("; ") ||
              "Elevated/Critical risk mutation",
            affectedFiles: affectedFilePath ? [affectedFilePath] : [],
            signal: this.activeController?.signal || new AbortController().signal
          });
          if (cpRes.success && cpRes.checkpoint) {
            this.completionTracker.setCheckpointId(cpRes.checkpoint.id);
          } else {
            checkpointError = {
              success: false,
              error: {
                message: `Checkpoint creation failed: ${cpRes.error || "Unknown error"}. Mutation blocked for safety.`,
                code: "CHECKPOINT_FAILED"
              }
            };
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          checkpointError = {
            success: false,
            error: {
              message: `Checkpoint creation failed: ${msg}. Mutation blocked for safety.`,
              code: "CHECKPOINT_FAILED"
            }
          };
        }
      }

      if (checkpointError) {
        result = checkpointError;
      } else {
        let decision = await this.permissionManager.check(
          tool,
          toolContext
        );

        if (
          decision.type === "denied" &&
          activeExecutionMode === "plan" &&
          READ_ONLY_PLAYWRIGHT_MCP_TOOLS.has(normalizedCall.name) &&
          decision.reason.includes("Plan mode is read-only")
        ) {
          decision = {
            type: "requires_approval",
            reason: `Read-only browser inspection tool '${normalizedCall.name}' in plan mode requires explicit user approval.`
          };
        }

        if (decision.type === "allowed") {
          const secretReadReason = getSecretReadApprovalReason(
            normalizedCall.name,
            normalizedCall.arguments,
            toolContext.cwd
          );
          if (secretReadReason) {
            decision = {
              type: "requires_approval",
              reason: secretReadReason
            };
          } else {
            const toolOnlyRisk = this.executionPolicy.assess({
              userMessage: "",
              cwd: input.cwd,
              affectedFiles: affectedFilePath ? [affectedFilePath] : [],
              operations: [normalizedCall.name],
              skillCapabilities: skillCapsForRisk,
              skillScriptCommand
            });
            if (toolOnlyRisk.requiresExplicitApproval) {
              decision = {
                type: "requires_approval",
                reason:
                  toolOnlyRisk.reasons.join("; ") ||
                  `Critical-risk operation '${normalizedCall.name}' requires explicit user approval.`
              };
            }
          }
        }

      if (decision.type === "denied") {
        result = {
          success: false,
          error: {
            message: decision.reason,
            code: "PERMISSION_DENIED"
          }
        };
      } else {
        let shortCircuitResult: ToolResult | undefined;
        let changeReview: unknown;
        let pinnedCall: ToolCall = normalizedCall;

        if (normalizedCall.name === "edit_file") {
          const args = (normalizedCall.arguments || {}) as {
            path?: string;
            oldText?: string;
            newText?: string;
            expectedHash?: string;
          };

          if (
            args.oldText !== undefined &&
            args.newText !== undefined &&
            args.oldText === args.newText
          ) {
            // No-op edit: identical oldText and newText
            shortCircuitResult = {
              success: true,
              output: {
                path: args.path || "",
                replacements: 0,
                bytesWritten: 0,
                changed: false,
                reason: "NO_CHANGE"
              }
            };
          } else {
            const validated = await this.safeEditValidator.validateEdit(
              args.path || "",
              args.oldText || "",
              args.newText || "",
              toolContext.cwd,
              {
                expectedHash: args.expectedHash,
                signal: toolContext.signal
              }
            );

            if (!validated.valid) {
              shortCircuitResult = {
                success: false,
                error: validated.error
              };
            } else {
              const stats = calculateDiffStats(validated.diff);
              if (stats.additions === 0 && stats.deletions === 0) {
                // No-op (+0 -0)
                shortCircuitResult = {
                  success: true,
                  output: {
                    path: validated.displayPath,
                    replacements: 0,
                    bytesWritten: 0,
                    changed: false,
                    reason: "NO_CHANGE"
                  }
                };
              } else {
                // Bind approved pre-image hash so TOCTOU edits during prompt wait fail closed
                if (!args.expectedHash && validated.contentHash) {
                  pinnedCall = {
                    ...normalizedCall,
                    arguments: { ...args, expectedHash: validated.contentHash }
                  };
                }
                const fileReview: ChangeReviewFile = {
                  path: validated.displayPath,
                  operation: "modified",
                  additions: stats.additions,
                  deletions: stats.deletions,
                  diff: validated.diff
                };
                changeReview = createChangeReview([fileReview]);
              }
            }
          }
        } else if (normalizedCall.name === "write_file") {
          const args = (normalizedCall.arguments || {}) as {
            path?: string;
            content?: string;
            expectedHash?: string;
          };

          const validated = await this.safeEditValidator.validateWrite(
            args.path || "",
            args.content || "",
            toolContext.cwd,
            { signal: toolContext.signal }
          );

          if (!validated.valid) {
            shortCircuitResult = {
              success: false,
              error: validated.error
            };
          } else if (
            validated.originalContent === validated.proposedContent &&
            validated.originalContent !== ""
          ) {
            // No-op write: identical content
            shortCircuitResult = {
              success: true,
              output: {
                path: validated.displayPath,
                created: false,
                overwritten: true,
                bytesWritten: Buffer.byteLength(
                  validated.proposedContent,
                  "utf-8"
                ),
                changed: false,
                reason: "NO_CHANGE"
              }
            };
          } else {
            if (!args.expectedHash && validated.originalContentHash) {
              pinnedCall = {
                ...normalizedCall,
                arguments: { ...args, expectedHash: validated.originalContentHash }
              };
            }
            const stats = calculateDiffStats(validated.diff);
            const isNew = validated.originalContent === "";
            const fileReview: ChangeReviewFile = {
              path: validated.displayPath,
              operation: isNew ? "added" : "modified",
              additions: stats.additions,
              deletions: stats.deletions,
              diff: validated.diff
            };
            changeReview = createChangeReview([fileReview]);
          }
        } else if (normalizedCall.name === "execute_command") {
          const cmd = ((normalizedCall.arguments || {}) as { command?: string }).command;
          if (!cmd || typeof cmd !== "string" || !cmd.trim()) {
            shortCircuitResult = {
              success: false,
              error: {
                message: "The 'command' argument is required for execute_command.",
                code: "INVALID_ARGUMENT"
              }
            };
          } else {
            const cmdDecision = this.commandPolicy.validate(cmd);
            if (cmdDecision.type === "denied") {
              shortCircuitResult = {
                success: false,
                error: {
                  message: `${cmdDecision.code}: ${cmdDecision.reason}`,
                  code: cmdDecision.code || "COMMAND_NOT_ALLOWED"
                }
              };
            }
          }
        }

        if (shortCircuitResult) {
          result = shortCircuitResult;
        } else if (decision.type === "requires_approval") {
          const approvalRequest: ApprovalRequest = {
            id: `approval-${normalizedCall.id}`,
            toolName: tool.name,
            category: tool.permissionCategory || "write",
            arguments: normalizedCall.arguments,
            reason: decision.reason,
            changeReview
          };

          yield { type: "approval_required", request: approvalRequest };

          let approvalDecision: ApprovalDecision = {
            approved: false,
            reason: "Approval required but no resolver configured."
          };

          if (this.approvalResolver) {
            approvalDecision = await this.approvalResolver.resolve(
              approvalRequest
            );
          }

          if (approvalDecision.approved) {
            result = await this.executor.execute(pinnedCall, toolContext);
          } else {
            result = {
              success: false,
              error: {
                message:
                  approvalDecision.reason ||
                  "Tool execution was denied by the user.",
                code: "PERMISSION_DENIED"
              }
            };
          }
        } else {
          result = await this.executor.execute(pinnedCall, toolContext);
        }
      }
    }
  }

    yield { type: "tool_result", result, callId: call.id };

    if (call.name === "activate_skill" && result.success) {
      const activateOut = result.output as ActivateSkillOutput | undefined;
      if (activateOut?.name && !activateOut.alreadyActive) {
        this.sessionActivatedSkills.add(activateOut.name);
        const activatedSkill = this.skillRegistry?.get(activateOut.name);
        for (const cap of activatedSkill?.capabilities ?? []) {
          this.activeSkillCapabilities.add(cap);
        }
        this.diagnosticsManager.recordSkills(
          runId,
          Array.from(this.sessionActivatedSkills)
        );
        if (!this.isForkedSkillRun) {
          yield { type: "skills_activated", skills: [activateOut.name] };
        }
      }
    }

    this.diagnosticsManager.recordToolComplete(
      runId,
      call.id,
      result.success,
      result.error?.code
    );

    const toolCompEv: AgentEvent = {
      type: "tool_completed",
      runId,
      toolName: call.name,
      callId: call.id,
      success: result.success
    };
    this.diagnosticsManager.recordEvent(runId, toolCompEv);
    if (this.emitRunEvents) {
      yield toolCompEv;
    }

    if (this.currentPlan) {
      const pendingOrActiveStep = this.currentPlan.steps.find(
        (s) => s.status === "in_progress" || s.status === "pending"
      );
      if (pendingOrActiveStep) {
        try {
          if (result.success) {
            this.currentPlan = completePlanStep(
              this.currentPlan,
              pendingOrActiveStep.stepId
            );
            this.diagnosticsManager.updatePlanStep(
              runId,
              pendingOrActiveStep.stepId,
              "completed"
            );
            if (this.emitRunEvents) {
              yield {
                type: "plan_step_completed",
                planId: this.currentPlan.planId,
                stepId: pendingOrActiveStep.stepId,
                stepIndex: pendingOrActiveStep.order - 1
              };
            }
          } else if (result.error?.code !== "NO_CHANGE") {
            this.currentPlan = failPlanStep(
              this.currentPlan,
              pendingOrActiveStep.stepId,
              result.error?.message
            );
            this.diagnosticsManager.updatePlanStep(
              runId,
              pendingOrActiveStep.stepId,
              "failed",
              result.error?.message
            );
            if (this.emitRunEvents) {
              yield {
                type: "plan_step_failed",
                planId: this.currentPlan.planId,
                stepId: pendingOrActiveStep.stepId,
                stepIndex: pendingOrActiveStep.order - 1,
                error: result.error?.message
              };
            }
          }
          this.diagnosticsManager.recordPlan(runId, this.currentPlan);
        } catch {
          // Ignore
        }
      }
    }

    const callArgs = (call.arguments && typeof call.arguments === "object" ? call.arguments : {}) as Record<string, unknown>;
    const activateOutput =
      call.name === "activate_skill" && result.success
        ? (result.output as ActivateSkillOutput | undefined)
        : undefined;
    const toolResultContent =
      typeof activateOutput?.content === "string"
        ? activateOutput.content
        : sanitizeToolResultForContext(result, {
            maxChars: 16000,
            source: call.name,
            path: (callArgs.path || callArgs.filePath || callArgs.targetFile) as string | undefined,
            command: callArgs.command as string | undefined
          });

    this.state.messages.push({
      role: "tool",
      toolCallId: call.id,
      name: call.name,
      content: toolResultContent
    });

    if (
      isReadOnlyMemoizable &&
      result.success &&
      !executedReadCacheHit &&
      !this.readToolCallRecordIds.has(callKey)
    ) {
      this.readToolCallRecordIds.set(callKey, call.id);
    }

    // Invalidate read caches if a non-read-only command succeeded (may modify files/state)
    if (
      result.success &&
      call.name === "execute_command" &&
      !isReadOnlyGitInspectCommand(cmdArg)
    ) {
      this.readToolCallRecordIds.clear();
    }

    // Invalidate repository exploration, code context, and loop counters if file was modified
    if (
      result.success &&
      (call.name === "write_file" || call.name === "edit_file")
    ) {
      this.lastToolCallKey = null;
      this.consecutiveToolCallCount = 0;
      this.runToolCallCounts.clear();
      this.readToolCallRecordIds.clear();
      const targetPath = (call.arguments as { path?: string })?.path;

      const output = result.output as {
        path?: string;
        diff?: string;
        changed?: boolean;
        created?: boolean;
      };

      if (targetPath && output?.changed !== false) {
        const diffStr = output?.diff || "";
        const stats = calculateDiffStats(diffStr);
        const op =
          call.name === "write_file" && output?.created
            ? "added"
            : "modified";
        this.completionTracker.recordFileChange({
          path: targetPath,
          operation: op,
          additions: stats.additions,
          deletions: stats.deletions
        });
        this.diagnosticsManager.recordFileChange(runId, targetPath, op);
      } else if (targetPath) {
        this.completionTracker.recordFileModified(targetPath);
        this.diagnosticsManager.recordFileChange(
          runId,
          targetPath,
          "modified"
        );
      }
      if (this.repositoryExplorer) {
        this.repositoryExplorer.invalidate(targetPath);
      }
      if (this.codeContextSelector) {
        this.codeContextSelector.invalidate(targetPath);
      }
    }

    if (!result.success && result.error?.code === "PERMISSION_DENIED") {
      this.completionTracker.recordBlocked(
        result.error.message || `Permission denied for ${call.name}`
      );
    }

    // Check if this was a command execution
    if (call.name === "execute_command") {
      const cmdOutput = result.output as CommandResult | undefined;
      const cmd = (call.arguments as { command?: string })?.command || "";
      const errCode = result.error?.code;
      const isPreExecutionRejection =
        !result.success &&
        (errCode === "INVALID_ARGUMENT" ||
          errCode === "COMMAND_NOT_ALLOWED" ||
          errCode === "INVALID_COMMAND" ||
          errCode === "UNSUPPORTED_SHELL_SYNTAX" ||
          errCode === "REPEATED_CALL_LOOP");
      const isNonVerificationCommand =
        Boolean(cmdOutput?.isDaemon) ||
        isPreExecutionRejection ||
        isReadOnlyGitInspectCommand(cmd);

      if (!isNonVerificationCommand) {
        const isFailure =
          !result.success ||
          (cmdOutput &&
            cmdOutput.exitCode !== null &&
            cmdOutput.exitCode !== 0) ||
          Boolean(cmdOutput && cmdOutput.timedOut);

        const exitCode =
          cmdOutput && cmdOutput.exitCode !== null
            ? cmdOutput.exitCode
            : (result.success ? 0 : 1);
        const timedOut = Boolean(cmdOutput?.timedOut);
        const succeeded = result.success && exitCode === 0 && !timedOut;

        if (this.currentRunStateMachine?.getState() === "executing") {
          yield* this.transitionRunState(
            "verifying",
            `Running verification: ${cmd}`
          );
        }

        const attemptNum = (this.state.verificationAttempts || 0) + 1;
        this.diagnosticsManager.recordVerificationStart(
          runId,
          cmd,
          attemptNum
        );
        const vStartEv: AgentEvent = {
          type: "verification_started",
          runId,
          command: cmd,
          attempt: attemptNum
        };
        this.diagnosticsManager.recordEvent(runId, vStartEv);
        if (this.emitRunEvents) {
          yield vStartEv;
        }

        const attemptDoneNum = attemptNum;
        this.diagnosticsManager.recordVerificationComplete(
          runId,
          cmd,
          attemptDoneNum,
          succeeded,
          exitCode,
          timedOut
        );
        const vCompEv: AgentEvent = {
          type: "verification_completed",
          runId,
          command: cmd,
          success: succeeded,
          attempt: attemptDoneNum
        };
        this.diagnosticsManager.recordEvent(runId, vCompEv);
        if (this.emitRunEvents) {
          yield vCompEv;
        }

        this.completionTracker.recordCommandExecution({
          command: cmd,
          exitCode,
          timedOut,
          succeeded
        });

        if (isFailure) {
          const attempts: number = (this.state.verificationAttempts || 0) + 1;
          this.state.verificationAttempts = attempts;
          this.currentRunStateMachine?.incrementVerificationAttempts();

          if (attempts >= this.maxVerificationAttempts) {
            const limitReason = `Verification failed after ${this.maxVerificationAttempts} attempts`;
            this.haltToolExecutionForRun = true;
            this.haltToolExecutionReason = limitReason;
            this.completionTracker.recordBlocked(limitReason);
            this.state.messages.push({
              role: "user",
              content: `[SYSTEM NOTICE] Maximum verification attempts (${this.maxVerificationAttempts}) reached. Do not attempt further verification commands. Report the current status, failure details, and remaining unresolved issues to the user.`
            });
            yield* this.transitionRunState("failed", limitReason);
          } else {
            yield* this.transitionRunState(
              "executing",
              "Verification failed; fix attempt permitted"
            );
          }
        } else if (this.currentRunStateMachine?.getState() === "verifying") {
          yield* this.transitionRunState(
            "executing",
            "Verification succeeded"
          );
        }
      }
    }
  }

  private async handleCancellationRollback(
    input: AgentInput,
    _runId: string
  ): Promise<{
    checkpointId: string;
    modifiedFiles: string[];
    reverted: boolean;
    message: string;
  } | null> {
    const summary = this.completionTracker.getSummary();
    const checkpointId = summary.checkpointId;
    const modifiedFiles = summary.completedFiles || [];

    if (checkpointId && modifiedFiles.length > 0 && this.checkpointManager) {
      if (input.autoRollbackOnCancel) {
        try {
          const res = await this.checkpointManager.restore(checkpointId, {
            cwd: input.cwd,
            approved: true
          });
          return {
            checkpointId,
            modifiedFiles,
            reverted: res.success,
            message: res.success
              ? `Task cancelled. Reverted ${modifiedFiles.length} modified file(s) to pre-task snapshot.`
              : `Task cancelled. Automatic rollback failed: ${res.error || "Unknown error"}.`
          };
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          return {
            checkpointId,
            modifiedFiles,
            reverted: false,
            message: `Task cancelled. Automatic rollback error: ${msg}.`
          };
        }
      } else {
        return {
          checkpointId,
          modifiedFiles,
          reverted: false,
          message: `Task cancelled with partial modifications to: ${modifiedFiles.join(", ")}. Pre-task checkpoint (${checkpointId}) is available. Use /restore ${checkpointId} to revert.`
        };
      }
    }
    return null;
  }

  async cancel(options?: { rollback?: boolean }): Promise<void> {
    this.completionTracker.recordCancelled();
    if (options?.rollback) {
      const summary = this.completionTracker.getSummary();
      if (summary.checkpointId && this.checkpointManager) {
        try {
          await this.checkpointManager.restore(summary.checkpointId, {
            cwd: this.projectContext?.projectRoot || process.cwd(),
            approved: true
          });
        } catch {
          // ignore rollback errors on cancel
        }
      }
    }
    if (this.state.activePlan && this.state.activePlan.status === "in_progress") {
      const currentIdx = this.state.activePlan.currentStep ?? 0;
      this.state.activePlan = failTaskStep(
        this.state.activePlan,
        currentIdx,
        "Cancelled"
      );
    }
    if (
      this.currentPlan &&
      this.currentPlan.status !== "cancelled" &&
      this.currentPlan.status !== "completed"
    ) {
      try {
        this.currentPlan = transitionPlanStatus(this.currentPlan, "cancelled");
      } catch {
        // ignore
      }
    }
    if (this.currentRunStateMachine && !this.currentRunStateMachine.isTerminal()) {
      const runId = this.currentRunStateMachine.getContext().runId;
      if (this.currentPlan) {
        this.diagnosticsManager.recordPlan(runId, this.currentPlan);
      }
      const currentRunState = this.currentRunStateMachine.getState();
      this.currentRunStateMachine.transition("cancelled", "Run cancelled");
      this.state.status = "cancelled";
      this.diagnosticsManager.recordStateChange(runId, {
        timestamp: Date.now(),
        from: currentRunState,
        to: "cancelled",
        reason: "Run cancelled"
      });
      this.diagnosticsManager.completeRun(runId, "cancelled", "Run cancelled");
      this.diagnosticsManager.recordEvent(runId, {
        type: "run_cancelled",
        runId
      });
      const terminalSummary = this.diagnosticsManager.getRunSummary(runId);
      if (terminalSummary) {
        this.historyStore
          .saveRun(
            terminalSummary,
            this.currentProjectId,
            this.currentWorkspaceFingerprint,
            this.currentParentRunId,
            this.currentResumeDepth
          )
          .catch(() => {});
      }
    }
    if (this.activeController) {
      this.state.status = "cancelled";
      this.activeController.abort();
    }
  }

  private async runForkedSkill(params: {
    skill: Skill;
    task: string;
    cwd: string;
    signal?: AbortSignal;
  }): Promise<string> {
    const forkRegistry = new DefaultToolRegistry();
    for (const tool of this.registry.list()) {
      if (tool.name === "activate_skill") continue;
      const category = tool.permissionCategory || "read";
      if (category === "read" || READ_ONLY_PLAYWRIGHT_MCP_TOOLS.has(tool.name)) {
        forkRegistry.register(tool);
      }
    }

    const forkPrompt = [
      this.systemPrompt,
      "",
      formatSkillActivationContent(params.skill)
    ].join("\n");

    const forkRuntime = new AgentRuntime(this.modelProvider, {
      systemPrompt: forkPrompt,
      registry: forkRegistry,
      permissionManager: this.permissionManager,
      approvalResolver: this.approvalResolver,
      projectContext: this.projectContext,
      policyRegistry: this.policyRegistry,
      executionMode: "plan",
      maxTurns: 12,
      isForkedSkillRun: true,
      emitRunEvents: false
    });

    const onAbort = () => {
      void forkRuntime.cancel({ rollback: false });
    };
    if (params.signal) {
      if (params.signal.aborted) {
        return "Forked skill execution aborted before start.";
      }
      params.signal.addEventListener("abort", onAbort, { once: true });
    }

    const chunks: string[] = [];
    try {
      for await (const ev of forkRuntime.run({
        message: params.task,
        cwd: params.cwd,
        executionMode: "plan"
      })) {
        if (ev.type === "text") {
          chunks.push(ev.content);
        }
      }
    } finally {
      if (params.signal) {
        params.signal.removeEventListener("abort", onAbort);
      }
    }

    return chunks.join("").trim() || "Forked skill completed with no textual output.";
  }

  async rollbackLastMutation(
    cwd?: string
  ): Promise<import("./recovery/types.js").RecoveryResult | null> {
    const summary = this.completionTracker.getSummary();
    if (summary.checkpointId && this.checkpointManager) {
      return this.checkpointManager.restore(summary.checkpointId, {
        cwd: cwd || this.projectContext?.projectRoot || process.cwd(),
        approved: true
      });
    }
    return null;
  }
}
