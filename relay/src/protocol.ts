import { UNSAFE_SCRIPT_TOOLS, VOM_RELAY_ALLOWLIST, VOM_TOOL_NAMES } from "./security.js";

export interface JsonRpcRequest {
  jsonrpc: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const TOOL_DESCRIPTIONS: Record<string, { description: string; readOnly?: boolean }> = {
  add_markers_batch: { description: "Add one or more timeline markers to a sequence." },
  adjust_audio_levels: { description: "Adjust audio clip volume levels on the sequence." },
  analyze_loudness: { description: "Analyze sequence loudness levels (LUFS / true peak).", readOnly: true },
  create_caption_track: { description: "Create a caption track from an approved caption plan or SRT/VTT." },
  create_project_backup: { description: "Create a safety project backup before compound edits." },
  detect_silence: { description: "Detect silent regions in media or the active sequence.", readOnly: true },
  export_sequence: { description: "Export the active or named sequence to a destination path." },
  get_premiere_state: { description: "Read active Premiere project, sequences, tracks, and clip state.", readOnly: true },
  get_sequence_structure: { description: "Read timeline structure, tracks, and clips of a sequence.", readOnly: true },
  manage_track_state_uxp: { description: "Inspect or mute/unmute tracks through documented UXP APIs." },
  multiple_undo: { description: "Step back verified undo levels safely." },
  plan_captions: { description: "Plan captions to safety standards before creating caption tracks.", readOnly: true },
  plan_filler_word_removal: { description: "Plan filler-word removals from verbatim transcript timestamps.", readOnly: true },
  ripple_remove_timeline_ranges: { description: "Ripple-remove validated timeline time ranges." },
  save_project: { description: "Save the active Premiere project." },
  transcribe_audio: { description: "Transcribe media or sequence audio with confirmation gates." },
  verify_premiere_connection: { description: "Verify desktop Premiere Pro bridge responsiveness.", readOnly: true },
};

const DETERMINISTIC_VOM_TOOLS = [...VOM_TOOL_NAMES].sort().map((name) => ({
  name,
  description: TOOL_DESCRIPTIONS[name]?.description ?? name,
  inputSchema: {
    $schema: "https://json-schema.org/draft-2020-12/schema",
    type: "object",
    additionalProperties: true,
    properties: {
      idempotency_key: { type: "string", description: "Optional idempotency key for safe retries." },
    },
  },
  annotations: {
    title: name,
    readOnlyHint: Boolean(TOOL_DESCRIPTIONS[name]?.readOnly),
  },
}));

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

export function handleStaticRelayRpc(req: JsonRpcRequest): Response | null {
  if (req.method === "server/discover") {
    return jsonRpcOk(req.id, {
      resultType: "complete",
      protocolRevision: "2026-07-28",
      serverInfo: {
        name: "scale-one-lab-pairing-relay",
        version: "0.1.0",
      },
      capabilities: {
        tools: { listChanged: false },
        extensions: {
          "com.scaleonelab/premiere-pro": {
            protocolRevision: "2026-07-28",
            transport: "pairing-relay",
            allowlist: "vom",
          },
        },
      },
    });
  }

  if (req.method === "initialize") {
    return jsonRpcOk(req.id, {
      protocolVersion: "2025-11-25",
      serverInfo: {
        name: "scale-one-lab-pairing-relay",
        version: "0.1.0",
      },
      capabilities: {
        tools: { listChanged: false },
      },
    });
  }

  if (req.method === "notifications/initialized") {
    return jsonRpcOk(req.id, { ok: true });
  }

  if (req.method === "tools/list") {
    return jsonRpcOk(req.id, {
      resultType: "complete",
      cacheScope: "private",
      ttlMs: 30_000,
      tools: DETERMINISTIC_VOM_TOOLS,
    });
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
