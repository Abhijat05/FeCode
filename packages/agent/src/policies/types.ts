export type AgentPolicyActivation = "always" | "on-edit" | "path-scoped";

export interface AgentPolicy {
  name: string;
  description: string;
  instructions: string[];
  /** Optional loading scope to avoid prompt bloat across unrelated tasks. */
  activation?: AgentPolicyActivation;
  /** Glob patterns when activation === "path-scoped". */
  paths?: string[];
  /** Conflict-resolution priority (higher comes first). Defaults to 0. */
  priority?: number;
}

export interface AgentPolicyRegistry {
  register(policy: AgentPolicy): void;
  get(name: string): AgentPolicy | undefined;
  list(): AgentPolicy[];
  has(name: string): boolean;
}
