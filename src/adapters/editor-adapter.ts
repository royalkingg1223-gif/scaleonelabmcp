import { randomUUID } from "node:crypto";
import { UNSAFE_TOOL_NAMES } from "../security/capabilities.js";
import { WORKFLOW_TOOL_PACKS } from "../workflows/tool-packs.js";
import { appendAuditLog, type RemoteAuditOutcome } from "../remote/audit-log.js";

export type EditorAdapterId = "premiere" | "resolve" | "capcut";
export type EditorVerificationStatus =
  | "verified"
  | "committed_unverified"
  | "failed"
  | "dry_run_preview"
  | "blocked";

export interface EditorToolReceipt {
  ok: boolean;
  editor: EditorAdapterId;
  tool: string;
  dryRun?: boolean;
  verificationStatus: EditorVerificationStatus;
  data?: unknown;
  error?: string;
}

const VOM_PACK = WORKFLOW_TOOL_PACKS.find((pack) => pack.name === "vom");
export const VOM_ADAPTER_ALLOWLIST: ReadonlySet<string> = new Set(VOM_PACK?.tools ?? []);

export function isAdapterToolPermitted(tool: string): boolean {
  return !UNSAFE_TOOL_NAMES.has(tool) && VOM_ADAPTER_ALLOWLIST.has(tool);
}

export function auditAdapterInvocation(
  params: {
    editor: EditorAdapterId;
    tool: string;
    durationMs: number;
    outcome: RemoteAuditOutcome;
    requestId?: string;
  },
  auditLogPath?: string,
): void {
  appendAuditLog(
    {
      requestId: params.requestId ?? randomUUID(),
      tool: params.tool,
      deviceId: `local-${params.editor}`,
      transport: "cli-call",
      durationMs: params.durationMs,
      outcome: params.outcome,
    },
    { logPath: auditLogPath },
  );
}
