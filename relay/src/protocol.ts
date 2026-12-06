import { UNSAFE_SCRIPT_TOOLS, VOM_RELAY_ALLOWLIST } from "./security.js";

export interface JsonRpcRequest {
  jsonrpc: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export const RELAY_SERVER_INFO = { name: "scale-one-lab-premiere-relay", version: "0.2.0" } as const;

/** MCP protocol revisions this relay can answer. The newest is the default. */
export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;

/**
 * Sent in the MCP initialize result. Clients such as Grok may add it to the
 * model's context, so it carries the few rules that keep remote edits safe.
 */
export const RELAY_INSTRUCTIONS = [
  "You control Adobe Premiere Pro on the user's own editing PC through Scale One Lab MCP.",
  "Always start with verify_premiere_connection, then get_premiere_state.",
  "Preview first: read state and show the user the planned cuts, captions or levels before any change.",
  "Before a multi-step edit, call create_project_backup. Wait for the user's OK before applying.",
  "After every edit, read the timeline back and report the result as verified, committed_unverified or failed.",
  "If a tool says the PC is offline, ask the user to open Premiere and run 'scale-one-lab-mcp connect'.",
].join(" ");

export function jsonRpcOk(id: string | number | null | undefined, result: unknown): Response {
  return new Response(
    JSON.stringify({ jsonrpc: "2.0", id: id ?? null, result }),
    { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
  );
}

export function jsonRpcError(
  id: string | number | null | undefined,
  code: number,
  message: string,
  status = 200,
): Response {
  return new Response(
    JSON.stringify({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }),
    { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
  );
}

function negotiateProtocolVersion(requested: unknown): string {
  return typeof requested === "string"
    && (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
    ? requested
    : SUPPORTED_PROTOCOL_VERSIONS[0];
}

/** Answers the MCP methods that never need the desktop. Returns null for the rest. */
export function handleStaticRelayRpc(req: JsonRpcRequest): Response | null {
  // JSON-RPC notifications (no id) get 202 Accepted with no body, per Streamable HTTP.
  if (typeof req.method === "string" && req.method.startsWith("notifications/")) {
    return new Response(null, { status: 202 });
  }

  if (req.method === "initialize") {
    return jsonRpcOk(req.id, {
      protocolVersion: negotiateProtocolVersion(req.params?.protocolVersion),
      serverInfo: RELAY_SERVER_INFO,
      capabilities: { tools: { listChanged: false } },
      instructions: RELAY_INSTRUCTIONS,
    });
  }

  if (req.method === "ping") {
    return jsonRpcOk(req.id, {});
  }

  return null;
}

export function validateRemoteToolCall(req: JsonRpcRequest): { ok: true; name: string; args: Record<string, unknown> } | { ok: false; response: Response } {
  const toolName = typeof req.params?.name === "string" ? req.params.name : "";
  if (!toolName) {
    return { ok: false, response: jsonRpcError(req.id, -32602, "tools/call requires a tool name.") };
  }
  if (UNSAFE_SCRIPT_TOOLS.has(toolName) || !VOM_RELAY_ALLOWLIST.has(toolName)) {
    return {
      ok: false,
      response: jsonRpcError(req.id, -32601, `Tool '${toolName}' is not permitted on the remote VOM relay.`),
    };
  }
  const args = req.params?.arguments;
  if (args !== undefined && (typeof args !== "object" || args === null || Array.isArray(args))) {
    return { ok: false, response: jsonRpcError(req.id, -32602, "tools/call arguments must be a JSON object.") };
  }
  return {
    ok: true,
    name: toolName,
    args: (args as Record<string, unknown> | undefined) ?? {},
  };
}
