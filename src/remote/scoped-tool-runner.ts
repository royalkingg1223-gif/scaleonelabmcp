import { randomUUID } from "node:crypto";
import type { BridgeOptions } from "../bridge/file-bridge.js";
import {
  createToolExecutionPipeline,
  listPipelineTools,
  type ListedPipelineTool,
  type ServerOptions,
} from "../server.js";
import { UNSAFE_TOOL_NAMES } from "../security/capabilities.js";
import { WORKFLOW_TOOL_PACKS } from "../workflows/tool-packs.js";
import { appendAuditLog, type RemoteTransportKind } from "./audit-log.js";

const VOM_PACK = WORKFLOW_TOOL_PACKS.find((pack) => pack.name === "vom");
export const VOM_REMOTE_TOOLS: ReadonlySet<string> = new Set(VOM_PACK?.tools ?? []);

export interface ScopedVomRunnerOptions {
  auditLogPath?: string;
  serverOptions?: ServerOptions;
}

export interface ScopedToolCallContext {
  requestId?: string;
  deviceId: string;
  transport: RemoteTransportKind;
}

export interface ScopedToolCallResponse {
  ok: boolean;
  tool: string;
  structuredContent: Record<string, unknown>;
  content: unknown[];
  error?: string;
}

export interface ScopedVomRunner {
  readonly allowedTools: ReadonlySet<string>;
  /** Real MCP schemas for the VOM tools this PC will run. Sent to Grok via the relay. */
  listTools(): ListedPipelineTool[];
  call(tool: string, args: unknown, context: ScopedToolCallContext): Promise<ScopedToolCallResponse>;
}

export function createScopedVomRunner(
  bridgeOptions: BridgeOptions,
  options: ScopedVomRunnerOptions = {},
): ScopedVomRunner {
  let pipeline: ReturnType<typeof createToolExecutionPipeline> | null = null;
  const getPipeline = () => {
    if (!pipeline) {
      pipeline = createToolExecutionPipeline(bridgeOptions, {
        ...options.serverOptions,
        toolPacks: "vom",
        statelessHttp: true,
        forceStripUnsafeScript: true,
      });
    }
    return pipeline;
  };

  return {
    allowedTools: VOM_REMOTE_TOOLS,
    listTools() {
      return listPipelineTools(getPipeline()).filter((tool) =>
        VOM_REMOTE_TOOLS.has(tool.name) && !UNSAFE_TOOL_NAMES.has(tool.name));
    },
    async call(tool: string, args: unknown, context: ScopedToolCallContext): Promise<ScopedToolCallResponse> {
      const startedAt = Date.now();
      const requestId = context.requestId ?? randomUUID();

      if (UNSAFE_TOOL_NAMES.has(tool) || !VOM_REMOTE_TOOLS.has(tool)) {
        const message = `Tool '${tool}' is not permitted in the scoped VOM execution profile.`;
        appendAuditLog(
          {
            requestId,
            tool,
            deviceId: context.deviceId,
            transport: context.transport,
            durationMs: Date.now() - startedAt,
            outcome: "denied",
          },
          { logPath: options.auditLogPath },
        );
        return {
          ok: false,
          tool,
          structuredContent: { ok: false, tool, error: message },
          content: [{ type: "text", text: `Error: ${message}` }],
          error: message,
        };
      }

      const result = await getPipeline().invokeTool(tool, args ?? {});
      const isError = Boolean((result as { isError?: boolean }).isError);
      const outcome = isError ? "failed" : "succeeded";
      appendAuditLog(
        {
          requestId,
          tool,
          deviceId: context.deviceId,
          transport: context.transport,
          durationMs: Date.now() - startedAt,
          outcome,
        },
        { logPath: options.auditLogPath },
      );

      const structuredContent = (result.structuredContent ?? {}) as Record<string, unknown>;
      const content = Array.isArray(result.content) ? result.content : [];
      if (isError) {
        const firstText = content.find((item) => item && typeof item === "object" && "text" in item) as { text?: string } | undefined;
        return {
          ok: false,
          tool,
          structuredContent,
          content,
          error: firstText?.text ?? "Tool invocation failed.",
        };
      }
      return {
        ok: true,
        tool,
        structuredContent,
        content,
      };
    },
  };
}
