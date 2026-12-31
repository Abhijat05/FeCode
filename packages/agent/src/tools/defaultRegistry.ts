import { DefaultToolRegistry, type ToolRegistry } from "@fecode/models";
import { ListDirectoryTool } from "./listDirectory.js";
import { ReadFileTool } from "./readFile.js";
import { SearchFilesTool } from "./searchFiles.js";
import { WriteFileTool } from "./writeFile.js";
import { EditFileTool } from "./editFile.js";
import { ExecuteCommandTool } from "../commands/executeCommandTool.js";
import { ManageTaskTool } from "../tasks/manageTaskTool.js";
import { getGlobalTaskManager } from "../tasks/taskManager.js";

export interface DefaultToolRegistryOptions {
  allowedExternalReadDirs?: string[] | (() => string[]);
}

function resolveAllowedExternalReadDirs(
  configured?: string[] | (() => string[])
): () => string[] {
  return () => {
    const taskLogDir = getGlobalTaskManager().getLogDir();
    const extraDirs =
      typeof configured === "function" ? configured() : (configured ?? []);
    return Array.from(new Set([...extraDirs, taskLogDir]));
  };
}

export function createDefaultToolRegistry(
  options: DefaultToolRegistryOptions = {}
): ToolRegistry {
  const registry = new DefaultToolRegistry();
  registry.register(new ListDirectoryTool());
  registry.register(
    new ReadFileTool({
      allowedExternalReadDirs: resolveAllowedExternalReadDirs(
        options.allowedExternalReadDirs
      )
    })
  );
  registry.register(new SearchFilesTool());
  registry.register(new WriteFileTool());
  registry.register(new EditFileTool());
  registry.register(new ExecuteCommandTool());
  registry.register(new ManageTaskTool());
  return registry;
}
