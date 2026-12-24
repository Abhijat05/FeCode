import type {
  AgentExecutionDecision,
  AgentExecutionStrategy,
  DecisionContext,
  ExecutionIntent,
  ExecutionPhase
} from "./types.js";

const STRATEGY_MUTATION_VERBS = new RegExp(
  "\\b(?:" +
    [
      "create",
      "write",
      "modify",
      "edit",
      "update",
      "delete",
      "remove",
      "refactor",
      "fix",
      "implement",
      "build",
      "install",
      "add",
      "change",
      "replace",
      "rename",
      "move",
      "insert",
      "convert",
      "migrate",
      "upgrade",
      "downgrade",
      "optimize",
      "improve",
      "format",
      "rewrite",
      "configure",
      "generate",
      "scaffold",
      "patch",
      "bump",
      "adjust",
      "enable",
      "disable",
      "integrate",
      "apply",
      "make",
      "revert",
      "reset",
      "push",
      "merge",
      "rebase"
    ].join("|") +
    ")\\b|\\b(?:git\\s+commit|commit\\s+(?:changes?|this|these|the|files?|now|it))\\b",
  "i"
);

const READ_ONLY_DIAGNOSTIC_SIGNAL = new RegExp(
  "\\b(?:" +
    [
      "what",
      "why",
      "how",
      "which",
      "where",
      "who",
      "when",
      "explain",
      "show",
      "list",
      "find",
      "search",
      "summarize",
      "describe",
      "review",
      "check",
      "analyze",
      "audit",
      "understand",
      "tell",
      "inspect",
      "read",
      "is there",
      "are there"
    ].join("|") +
    ")\\b",
  "i"
);

export class DefaultAgentExecutionStrategy implements AgentExecutionStrategy {
  public decide(
    message: string,
    context: DecisionContext = {}
  ): AgentExecutionDecision {
    const trimmed = message.trim();
    const lower = trimmed.toLowerCase();

    // 1. Verification Intent
    if (this.isVerificationRequest(lower)) {
      const pm = context.projectProfile?.packageManager || "npm";
      const testTool = context.projectProfile?.testTools?.[0];
      const cmdHint = testTool ? `${pm} test` : `${pm} test`;

      return {
        intent: "verify",
        taskKind: "verify",
        readOnly: true,
        phase: "verifying",
        shouldExplore: false,
        shouldSelectContext: false,
        requiresPlanning: false,
        recommendedTools: ["execute_command"],
        guidance: `Verify the project using '${cmdHint}'. Observe output before making further changes.`
      };
    }

    // 2. Conceptual Question (Answer Intent)
    if (this.isConceptualQuestion(lower)) {
      return {
        intent: "answer",
        taskKind: "conceptual",
        readOnly: true,
        phase: "understanding",
        shouldExplore: false,
        shouldSelectContext: false,
        requiresPlanning: false,
        recommendedTools: [],
        guidance: "Provide a clear, direct answer to the user's conceptual question without running repository exploration or verification commands."
      };
    }

    // 3. Git History / Status Investigation (Read-only)
    if (this.isGitInspectionRequest(lower)) {
      return {
        intent: "inspect",
        taskKind: "git_inspect",
        readOnly: true,
        phase: "understanding",
        shouldExplore: false,
        shouldSelectContext: false,
        requiresPlanning: false,
        recommendedTools: ["execute_command", "read_file"],
        guidance:
          "Read-only Git investigation: inspect git history, diffs, or status directly with execute_command (e.g. 'git log', 'git show', 'git diff', 'git status') and targeted read_file only if needed. Stop as soon as you have verified evidence to answer the user. Do NOT edit files, and do NOT run test suites, builds, or linters unless explicitly requested."
      };
    }

    // 4. Repository Exploration Intent
    if (this.isExplorationQuestion(lower)) {
      return {
        intent: "explore",
        taskKind: "explore",
        readOnly: true,
        phase: "exploring",
        shouldExplore: true,
        shouldSelectContext: false,
        requiresPlanning: false,
        recommendedTools: ["search_files", "list_directory"],
        guidance:
          "Explore the repository structure to locate relevant definitions and architecture. Do NOT edit files or run tests, builds, or lint unless explicitly requested."
      };
    }

    // 5. Targeted Component Inspection Intent
    if (this.isInspectionQuestion(lower)) {
      return {
        intent: "inspect",
        taskKind: "code_inspect",
        readOnly: true,
        phase: "understanding",
        shouldExplore: true,
        shouldSelectContext: true,
        requiresPlanning: false,
        recommendedTools: ["read_file", "search_files"],
        guidance:
          "Inspect the specific component or implementation to understand its behavior before responding. Stop once you have verified evidence; do NOT edit files or run tests, builds, or lint unless explicitly requested."
      };
    }

    // 6. General Read-Only Diagnostic / Code Question
    if (this.isReadOnlyDiagnosticQuestion(lower)) {
      return {
        intent: "inspect",
        taskKind: "code_inspect",
        readOnly: true,
        phase: "understanding",
        shouldExplore: false,
        shouldSelectContext: false,
        requiresPlanning: false,
        recommendedTools: ["search_files", "read_file", "list_directory"],
        guidance:
          "Read-only diagnostic/question: inspect only the relevant files using search_files, read_file, or list_directory and stop as soon as you have verified evidence to answer. Do NOT edit files, and do NOT run tests, builds, or linters unless explicitly requested."
      };
    }

    // 7. Implementation Intent (Default for coding/mutation requests)
    const isComplex = this.isComplexImplementation(trimmed);
    const intent: ExecutionIntent = "implement";
    const phase: ExecutionPhase = isComplex ? "planning" : "implementing";

    const guidanceParts: string[] = [
      "Follow the read-first principle: inspect existing conventions and components before editing."
    ];

    if (context.projectProfile?.framework) {
      guidanceParts.push(`Adhere to project ${context.projectProfile.framework} conventions.`);
    }

    if (context.projectProfile?.packageManager && context.projectProfile.packageManager !== "npm") {
      guidanceParts.push(`Use ${context.projectProfile.packageManager} when running commands.`);
    }

    return {
      intent,
      taskKind: "implement",
      readOnly: false,
      phase,
      shouldExplore: true,
      shouldSelectContext: true,
      requiresPlanning: isComplex,
      recommendedTools: [
        "search_files",
        "read_file",
        "edit_file",
        "write_file",
        "execute_command"
      ],
      guidance: guidanceParts.join(" ")
    };
  }

  private hasMutationVerb(lower: string): boolean {
    return STRATEGY_MUTATION_VERBS.test(lower);
  }

  private isGitInspectionRequest(lower: string): boolean {
    if (this.hasMutationVerb(lower)) {
      return false;
    }
    return (
      /\bgit\s+(?:log|show|diff|status|blame|shortlog|reflog|branch|tag|rev-parse|describe|ls-files|history|commits?|changes?)\b/i.test(
        lower
      ) ||
      /\b(?:which|what|find|check|inspect|show)\s+(?:the\s+)?commits?\b/i.test(
        lower
      ) ||
      /\b(?:commit\s+(?:history|log|diff|message)|recent\s+commits?)\b/i.test(
        lower
      )
    );
  }

  private isReadOnlyDiagnosticQuestion(lower: string): boolean {
    if (this.hasMutationVerb(lower)) {
      return false;
    }
    return READ_ONLY_DIAGNOSTIC_SIGNAL.test(lower);
  }

  private isVerificationRequest(lower: string): boolean {
    return (
      /^run (the )?(tests?|typecheck|tsc|lint|verification)/.test(lower) ||
      /^check (for )?(type )?errors/.test(lower) ||
      /^verify (the )?(project|build|tests?|code)/.test(lower) ||
      lower === "npm test" ||
      lower === "pnpm test" ||
      lower === "yarn test" ||
      lower === "bun test" ||
      lower === "vitest"
    );
  }

  private isConceptualQuestion(lower: string): boolean {
    const conceptualStarts = [
      "what is react",
      "what is vue",
      "what is svelte",
      "what is typescript",
      "what is javascript",
      "what is a hook",
      "what is a react hook",
      "what is a closure",
      "what is tailwind",
      "explain closures",
      "explain what is",
      "what is the difference between"
    ];

    if (conceptualStarts.some((prefix) => lower.startsWith(prefix))) {
      return true;
    }

    // Questions asking "what is X" without repository terms
    if (
      /^what is (a |an )?[a-z]+(\?)?$/.test(lower) &&
      !lower.includes("file") &&
      !lower.includes("component") &&
      !lower.includes("project")
    ) {
      return true;
    }

    return false;
  }

  private isExplorationQuestion(lower: string): boolean {
    return (
      lower.startsWith("where is") ||
      lower.startsWith("where are") ||
      lower.startsWith("locate ") ||
      lower.startsWith("find the ") ||
      lower.startsWith("which file") ||
      lower.includes("project structure") ||
      lower.includes("project architecture") ||
      lower.includes("overview of the codebase")
    );
  }

  private isInspectionQuestion(lower: string): boolean {
    return (
      lower.startsWith("what does ") ||
      lower.startsWith("how does ") ||
      lower.startsWith("inspect ") ||
      lower.startsWith("show implementation of ") ||
      lower.startsWith("explain how ")
    );
  }

  private isComplexImplementation(message: string): boolean {
    const lower = message.toLowerCase();

    // Check for explicit multi-feature or complex indicators
    const complexIndicators = [
      "with protected routes and tests",
      "and add tests",
      "and write tests",
      "and create tests",
      "full refactor",
      "migration",
      "authentication with",
      "multi-step",
      "end to end"
    ];

    if (complexIndicators.some((ind) => lower.includes(ind))) {
      return true;
    }

    // If long sentence with multiple action conjunctions
    const actionCount = (
      lower.match(/\b(add|create|implement|refactor|update|migrate|integrate)\b/g) || []
    ).length;

    return actionCount >= 2 && lower.length > 50;
  }
}
