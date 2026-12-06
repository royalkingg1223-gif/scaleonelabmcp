import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type RemoteTransportKind = "relay" | "cli-call" | "http";
export type RemoteAuditOutcome = "succeeded" | "failed" | "denied" | "timeout";

export interface RemoteAuditEntry {
  timestamp: string;
  requestId: string;
  tool: string;
  deviceId: string;
  transport: RemoteTransportKind;
  durationMs: number;
  outcome: RemoteAuditOutcome;
}

export interface AuditLogOptions {
  logPath?: string;
  environment?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  homeDir?: string;
}

export function resolveAuditLogPath(
  environment: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  homeDir: string = os.homedir(),
): string {
  if (environment.SCALEONELAB_AUDIT_LOG_PATH) {
    return path.resolve(environment.SCALEONELAB_AUDIT_LOG_PATH);
  }
  if (platform === "win32" && environment.LOCALAPPDATA) {
    return path.win32.join(environment.LOCALAPPDATA, "ScaleOneLab", "audit.ndjson");
  }
  return path.join(homeDir, ".scaleonelab", "audit.ndjson");
}

function sanitizeAuditEntry(entry: Omit<RemoteAuditEntry, "timestamp"> & { timestamp?: string }): RemoteAuditEntry {
  return {
    timestamp: entry.timestamp ?? new Date().toISOString(),
    requestId: String(entry.requestId).slice(0, 128),
    tool: String(entry.tool).slice(0, 128),
    deviceId: String(entry.deviceId).slice(0, 128),
    transport: entry.transport,
    durationMs: Math.max(0, Math.round(Number.isFinite(entry.durationMs) ? entry.durationMs : 0)),
    outcome: entry.outcome,
  };
}

export function appendAuditLog(
  entry: Omit<RemoteAuditEntry, "timestamp"> & { timestamp?: string },
  options: AuditLogOptions = {},
): string {
  const filePath = options.logPath ?? resolveAuditLogPath(options.environment, options.platform, options.homeDir);
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const record = sanitizeAuditEntry(entry);
  fs.appendFileSync(filePath, `${JSON.stringify(record)}\n`, { encoding: "utf8", mode: 0o600 });
  if (process.platform !== "win32") {
    try {
      fs.chmodSync(dir, 0o700);
      fs.chmodSync(filePath, 0o600);
    } catch {
      // Best-effort POSIX permission hardening
    }
  }
  return filePath;
}

export function readAuditLogTail(limit = 50, options: AuditLogOptions = {}): RemoteAuditEntry[] {
  const filePath = options.logPath ?? resolveAuditLogPath(options.environment, options.platform, options.homeDir);
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, "utf8");
  const lines = raw.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const tail = lines.slice(-Math.max(0, limit));
  const out: RemoteAuditEntry[] = [];
  for (const line of tail) {
    try {
      out.push(JSON.parse(line) as RemoteAuditEntry);
    } catch {
      // Skip malformed partial lines without crashing
    }
  }
  return out;
}
