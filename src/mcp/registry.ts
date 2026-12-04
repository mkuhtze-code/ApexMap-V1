import { PHASE1_READ_TOOLS } from './handlers/readTools';
import { PHASE2_WRITE_TOOLS } from './handlers/writeTools';
import { PHASE3_POWER_TOOLS } from './handlers/powerTools';
import type { McpToolDefinition } from './types';

export const MCP_PROTOCOL_VERSION = '2025-03-26';
export const MCP_SERVER_NAME = 'apexmap-archtech-mcp';
export const MCP_SERVER_VERSION = '1.0.0';

export const MCP_TOOLS: McpToolDefinition<any, any>[] = [
  ...PHASE1_READ_TOOLS,
  ...PHASE2_WRITE_TOOLS,
  ...PHASE3_POWER_TOOLS
];

export const MCP_TOOL_MAP = new Map<string, McpToolDefinition<any, any>>(
  MCP_TOOLS.map((t) => [t.name, t])
);

export function getMcpTool(name: string): McpToolDefinition<any, any> | undefined {
  return MCP_TOOL_MAP.get(name);
}

export function getMcpDiscoveryPayload() {
  return {
    ok: true,
    server: {
      name: MCP_SERVER_NAME,
      version: MCP_SERVER_VERSION,
      protocolVersion: MCP_PROTOCOL_VERSION
    },
    tools: MCP_TOOLS.map((tool) => ({
      name: tool.name,
      description: tool.description,
      phase: tool.phase,
      mode: tool.mode,
      requiredScope: tool.requiredScope,
      allowedRoles: tool.allowedRoles,
      requiresConfirmation: tool.mode === 'write',
      requiresRequestId: tool.mode === 'write',
      inputSchema: tool.inputSchema
    }))
  };
}
