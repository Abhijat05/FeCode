import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { Tool, ToolContext, ToolRegistry, ToolResult } from "@fecode/models";
import { isMcpHttpServerConfig, type McpServerConfig } from "./types.js";

const FECODE_CLIENT_VERSION = "1.2.3-rc.1";
const MCP_CONNECT_TIMEOUT_MS = 10_000;

function sanitizeNamePart(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

const BLOCKED_MCP_HOSTS = new Set([
  "169.254.169.254",
  "metadata.google.internal",
  "metadata.goog",
  "100.100.100.200",
]);

function buildTransport(config: McpServerConfig): Transport {
  if (isMcpHttpServerConfig(config)) {
    const parsedUrl = new URL(config.url);
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      throw new Error(
        `Unsupported MCP HTTP server URL protocol '${parsedUrl.protocol}'. Only http: and https: are allowed.`
      );
    }
    const normalizedHost = parsedUrl.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (BLOCKED_MCP_HOSTS.has(normalizedHost)) {
      throw new Error(
        `MCP HTTP server host '${parsedUrl.hostname}' is blocked by metadata SSRF policy.`
      );
    }
    return new StreamableHTTPClientTransport(parsedUrl, {
      requestInit: config.headers ? { headers: config.headers } : undefined
    });
  }

  if (typeof config.command !== "string" || config.command.trim().length === 0) {
    throw new Error("MCP stdio server config requires a non-empty command string.");
  }

  return new StdioClientTransport({
    command: config.command,
    args: config.args,
    env: config.env,
    cwd: config.cwd
  });
}

type McpCallToolResult = Awaited<ReturnType<Client["callTool"]>>;

function toToolResult(mcpResult: McpCallToolResult): ToolResult {
  const isError = "isError" in mcpResult && mcpResult.isError === true;
  const content = "content" in mcpResult ? mcpResult.content : undefined;

  const text = Array.isArray(content)
    ? content
        .map((block) => {
          if (block && typeof block === "object" && "type" in block) {
            if (block.type === "text") {
              return (block as { text: string }).text;
            }
            if (block.type === "resource" && "resource" in block) {
              const resource = (block as {
                resource: { text?: string; uri: string };
              }).resource;
              return resource.text ?? `[resource: ${resource.uri}]`;
            }
            return `[${block.type} content]`;
          }
          return String(block);
        })
        .join("\n")
    : JSON.stringify(mcpResult);

  if (isError) {
    return {
      success: false,
      error: { message: text || "MCP tool reported an error.", code: "MCP_TOOL_ERROR" }
    };
  }

  return { success: true, output: text };
}

export interface ConnectedMcpServer {
  client: Client;
  tools: Tool[];
}

export async function connectMcpServer(
  serverName: string,
  config: McpServerConfig
): Promise<ConnectedMcpServer> {
  const client = new Client({ name: "fecode", version: FECODE_CLIENT_VERSION });
  const transport = buildTransport(config);
  await withTimeout(
    client.connect(transport),
    MCP_CONNECT_TIMEOUT_MS,
    `Connection to MCP server '${serverName}' timed out after ${MCP_CONNECT_TIMEOUT_MS}ms`
  );

  const { tools: mcpTools } = await client.listTools();
  const safeServerName = sanitizeNamePart(serverName);

  const tools: Tool[] = mcpTools.map((mcpTool) => ({
    name: `mcp__${safeServerName}__${sanitizeNamePart(mcpTool.name)}`,
    description: `[MCP:${serverName}] ${mcpTool.description || mcpTool.name}`,
    inputSchema: mcpTool.inputSchema,
    permissionCategory: "network",
    async execute(input: unknown, context: ToolContext): Promise<ToolResult> {
      try {
        const result = await client.callTool(
          {
            name: mcpTool.name,
            arguments: (input as Record<string, unknown>) ?? {}
          },
          undefined,
          { signal: context.signal }
        );
        return toToolResult(result);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          success: false,
          error: {
            message: `MCP tool '${mcpTool.name}' on server '${serverName}' failed: ${message}`,
            code: "MCP_CALL_FAILED"
          }
        };
      }
    }
  }));

  return { client, tools };
}

export interface McpRegistrationResult {
  connected: string[];
  failed: { name: string; error: string }[];
  toolCounts: Record<string, number>;
}

export async function registerMcpServers(
  registry: ToolRegistry,
  servers: Record<string, McpServerConfig> | undefined
): Promise<McpRegistrationResult> {
  const result: McpRegistrationResult = { connected: [], failed: [], toolCounts: {} };
  if (!servers) {
    return result;
  }

  const entries = Object.entries(servers).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const settled = await Promise.all(
    entries.map(async ([name, config]) => {
      try {
        const connected = await connectMcpServer(name, config);
        return { name, ok: true as const, connected };
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return { name, ok: false as const, error: message };
      }
    })
  );

  // Register tools sequentially in deterministic server order and reject collisions
  for (const entry of settled) {
    if (!entry.ok) {
      result.failed.push({ name: entry.name, error: entry.error });
      continue;
    }

    const seenInServer = new Set<string>();
    const collision = entry.connected.tools.find((tool) => {
      if (seenInServer.has(tool.name) || registry.get(tool.name) !== undefined) {
        return true;
      }
      seenInServer.add(tool.name);
      return false;
    });

    if (collision) {
      try {
        await entry.connected.client.close?.();
      } catch {
        // Ignore close errors
      }
      result.failed.push({
        name: entry.name,
        error: `Tool identity collision on '${collision.name}'`
      });
      continue;
    }

    for (const tool of entry.connected.tools) {
      registry.register(tool, { allowOverwrite: false });
    }
    result.connected.push(entry.name);
    result.toolCounts[entry.name] = entry.connected.tools.length;
  }

  return result;
}
