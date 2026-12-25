import type { Tool, ToolContext } from "../tools/types.js";
import type {
  ApprovalDecision,
  ApprovalRequest,
  ApprovalResolver,
  PermissionDecision,
  PermissionManager,
  PermissionPolicy
} from "./types.js";

export class DefaultPermissionPolicy implements PermissionPolicy {
  checkPermission(tool: Tool, context: ToolContext): PermissionDecision {
    const category = tool.permissionCategory || "read";
    const mode = context.executionMode;

    if (mode === "plan") {
      if (category === "read") {
        return { type: "allowed" };
      }
      return {
        type: "denied",
        reason: `Plan mode is read-only: tool '${tool.name}' (${category}) is disabled. Switch to Accept Edits or Auto mode (Shift+Tab) to make changes.`
      };
    }

    if (mode === "accept_edits") {
      if (category === "read" || category === "write") {
        return { type: "allowed" };
      }
      return {
        type: "requires_approval",
        reason: `Tool '${tool.name}' requires approval for ${category} permission.`
      };
    }

    if (mode === "auto") {
      return { type: "allowed" };
    }

    if (category === "read") {
      return { type: "allowed" };
    }

    return {
      type: "requires_approval",
      reason: `Tool '${tool.name}' requires approval for ${category} permission.`
    };
  }
}

export class DefaultPermissionManager implements PermissionManager {
  private readonly policy: PermissionPolicy;

  constructor(policy: PermissionPolicy = new DefaultPermissionPolicy()) {
    this.policy = policy;
  }

  async check(tool: Tool, context: ToolContext): Promise<PermissionDecision> {
    return this.policy.checkPermission(tool, context);
  }
}

export class AutoApproveResolver implements ApprovalResolver {
  async resolve(_request: ApprovalRequest): Promise<ApprovalDecision> {
    return { approved: true };
  }
}

export class AutoDenyResolver implements ApprovalResolver {
  async resolve(_request: ApprovalRequest): Promise<ApprovalDecision> {
    return { approved: false, reason: "Tool execution was denied by policy." };
  }
}
