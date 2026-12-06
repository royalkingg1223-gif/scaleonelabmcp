import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  auditAdapterInvocation,
  isAdapterToolPermitted,
  type EditorToolReceipt,
} from "./editor-adapter.js";

export interface CapCutEnvironmentStatus {
  installed: boolean;
  draftRootAvailable: boolean;
  dryRunDefault: true;
  ready: boolean;
  nextSteps: string[];
  blocker?: string;
}

export interface CapCutAdapterOptions {
  platform?: NodeJS.Platform;
  environment?: NodeJS.ProcessEnv;
  exists?: (file: string) => boolean;
  readDir?: (dir: string) => string[];
  draftRootOverride?: string;
  isCapCutRunning?: () => boolean;
  auditLogPath?: string;
  requestId?: string;
}

function defaultReadDir(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

export function resolveCapCutDraftRoot(
  platform: NodeJS.Platform = process.platform,
  environment: NodeJS.ProcessEnv = process.env,
  override?: string,
): string | null {
  if (override) return path.resolve(override);
  if (platform === "win32" && environment.LOCALAPPDATA) {
    return path.win32.join(environment.LOCALAPPDATA, "CapCut", "User Data", "Projects", "com.lveditor.draft");
  }
  if (platform === "darwin" && environment.HOME) {
    return path.posix.join(environment.HOME, "Movies", "CapCut", "User Data", "Projects", "com.lveditor.draft");
  }
  return null;
}

function defaultIsCapCutRunning(platform: NodeJS.Platform): boolean {
  try {
    if (platform === "win32") {
      const res = spawnSync("tasklist", ["/FI", "IMAGENAME eq CapCut.exe", "/NH"], {
        encoding: "utf8",
        windowsHide: true,
        timeout: 4000,
      });
      return res.status === 0 && /CapCut\.exe/i.test(res.stdout ?? "");
    }
    if (platform === "darwin") {
      const res = spawnSync("pgrep", ["-x", "CapCut"], { encoding: "utf8", timeout: 4000 });
      return res.status === 0;
    }
  } catch {
    return false;
  }
  return false;
}

export function inspectCapCutEnvironment(options: CapCutAdapterOptions = {}): CapCutEnvironmentStatus {
  const platform = options.platform ?? process.platform;
  const environment = options.environment ?? process.env;
  const exists = options.exists ?? fs.existsSync;

  const draftRoot = resolveCapCutDraftRoot(platform, environment, options.draftRootOverride);
  const draftRootAvailable = Boolean(draftRoot && exists(draftRoot));
  const installed = draftRootAvailable || Boolean(
    platform === "win32" && environment.LOCALAPPDATA
    && exists(path.win32.join(environment.LOCALAPPDATA, "CapCut", "Apps", "CapCut.exe")),
  ) || Boolean(platform === "darwin" && exists("/Applications/CapCut.app"));

  const blocker = draftRootAvailable
    ? undefined
    : "CapCut draft projects directory was not found on this computer.";

  const nextSteps = draftRootAvailable
    ? [
        "Mutating CapCut draft commands default to dryRun preview.",
        "Before passing dryRun: false, close CapCut Desktop so .mcpbak backups and draft writes do not collide with autosave.",
      ]
    : [
        "Install CapCut Desktop and open at least one project so the local draft folder is created.",
      ];

  return {
    installed,
    draftRootAvailable,
    dryRunDefault: true,
    ready: draftRootAvailable,
    nextSteps,
    ...(blocker ? { blocker } : {}),
  };
}

function safeResolveDraftJson(draftRoot: string, draftName: string): { ok: true; filePath: string; resolvedRoot: string } | { ok: false; error: string } {
  if (!draftName || draftName.includes("\0") || draftName.includes("/") || draftName.includes("\\") || draftName.includes("..")) {
    return { ok: false, error: `Draft name is unsafe or outside draft root: ${draftName}` };
  }
  const resolvedRoot = path.resolve(draftRoot);
  const candidateDir = path.resolve(resolvedRoot, draftName);
  const rel = path.relative(resolvedRoot, candidateDir);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    return { ok: false, error: `Draft directory escapes root (outside allowed path): ${draftName}` };
  }
  const contentFile = path.join(candidateDir, "draft_content.json");
  const infoFile = path.join(candidateDir, "draft_info.json");
  const chosen = fs.existsSync(contentFile) ? contentFile : infoFile;
  if (!fs.existsSync(chosen)) {
    return { ok: false, error: `No draft_content.json or draft_info.json found for draft '${draftName}'.` };
  }
  try {
    if (fs.lstatSync(candidateDir).isSymbolicLink() || fs.lstatSync(chosen).isSymbolicLink()) {
      return { ok: false, error: "Refusing to access symlinked CapCut draft files." };
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  return { ok: true, filePath: chosen, resolvedRoot };
}

export async function runCapCutTool(
  tool: string,
  args: unknown,
  options: CapCutAdapterOptions = {},
): Promise<EditorToolReceipt> {
  const startedAt = Date.now();
  const platform = options.platform ?? process.platform;
  const environment = options.environment ?? process.env;
  const input = (args && typeof args === "object" && !Array.isArray(args) ? args : {}) as Record<string, unknown>;

  if (!isAdapterToolPermitted(tool)) {
    const error = `Tool '${tool}' is not permitted on the VOM CapCut adapter.`;
    auditAdapterInvocation(
      { editor: "capcut", tool, durationMs: Date.now() - startedAt, outcome: "denied", requestId: options.requestId },
      options.auditLogPath,
    );
    return { ok: false, editor: "capcut", tool, verificationStatus: "blocked", error };
  }

  const draftRoot = resolveCapCutDraftRoot(platform, environment, options.draftRootOverride);
  if (!draftRoot || !fs.existsSync(draftRoot)) {
    const error = "CapCut draft root does not exist locally.";
    auditAdapterInvocation(
      { editor: "capcut", tool, durationMs: Date.now() - startedAt, outcome: "failed", requestId: options.requestId },
      options.auditLogPath,
    );
    return { ok: false, editor: "capcut", tool, verificationStatus: "blocked", error };
  }

  const readDir = options.readDir ?? defaultReadDir;
  if (tool === "verify_premiere_connection" || tool === "get_premiere_state") {
    const drafts = readDir(draftRoot).filter((entry) => !entry.startsWith("."));
    auditAdapterInvocation(
      { editor: "capcut", tool, durationMs: Date.now() - startedAt, outcome: "succeeded", requestId: options.requestId },
      options.auditLogPath,
    );
    return {
      ok: true,
      editor: "capcut",
      tool,
      verificationStatus: "verified",
      data: {
        editor: "capcut",
        draftCount: drafts.length,
        dryRunDefault: true,
      },
    };
  }

  const draftName = typeof input.draftName === "string" ? input.draftName.trim() : "";
  if (!draftName) {
    const error = "CapCut draft operations require draftName.";
    auditAdapterInvocation(
      { editor: "capcut", tool, durationMs: Date.now() - startedAt, outcome: "failed", requestId: options.requestId },
      options.auditLogPath,
    );
    return { ok: false, editor: "capcut", tool, verificationStatus: "failed", error };
  }

  const resolved = safeResolveDraftJson(draftRoot, draftName);
  if (!resolved.ok) {
    auditAdapterInvocation(
      { editor: "capcut", tool, durationMs: Date.now() - startedAt, outcome: "denied", requestId: options.requestId },
      options.auditLogPath,
    );
    return { ok: false, editor: "capcut", tool, verificationStatus: "blocked", error: resolved.error };
  }

  let draftJson: Record<string, any>;
  try {
    draftJson = JSON.parse(fs.readFileSync(resolved.filePath, "utf8")) as Record<string, any>;
  } catch (err) {
    auditAdapterInvocation(
      { editor: "capcut", tool, durationMs: Date.now() - startedAt, outcome: "failed", requestId: options.requestId },
      options.auditLogPath,
    );
    return {
      ok: false,
      editor: "capcut",
      tool,
      verificationStatus: "failed",
      error: `Failed to parse CapCut draft JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (tool === "get_sequence_structure") {
    const durationUs = typeof draftJson.duration === "number" ? draftJson.duration : 0;
    const tracks = Array.isArray(draftJson.tracks) ? draftJson.tracks : [];
    auditAdapterInvocation(
      { editor: "capcut", tool, durationMs: Date.now() - startedAt, outcome: "succeeded", requestId: options.requestId },
      options.auditLogPath,
    );
    return {
      ok: true,
      editor: "capcut",
      tool,
      verificationStatus: "verified",
      data: {
        draftName,
        durationSeconds: durationUs / 1_000_000,
        trackCount: tracks.length,
      },
    };
  }

  if (tool === "add_markers_batch") {
    const markersInput = Array.isArray(input.markers) ? input.markers as Array<Record<string, unknown>> : [];
    const dryRun = input.dryRun !== false;
    if (dryRun) {
      auditAdapterInvocation(
        { editor: "capcut", tool, durationMs: Date.now() - startedAt, outcome: "succeeded", requestId: options.requestId },
        options.auditLogPath,
      );
      return {
        ok: true,
        editor: "capcut",
        tool,
        dryRun: true,
        verificationStatus: "dry_run_preview",
        data: {
          draftName,
          proposedMarkers: markersInput.length,
        },
      };
    }

    const runningCheck = options.isCapCutRunning ?? (() => defaultIsCapCutRunning(platform));
    if (runningCheck()) {
      const error = "Close CapCut Desktop before modifying draft files with dryRun: false.";
      auditAdapterInvocation(
        { editor: "capcut", tool, durationMs: Date.now() - startedAt, outcome: "denied", requestId: options.requestId },
        options.auditLogPath,
      );
      return { ok: false, editor: "capcut", tool, dryRun: false, verificationStatus: "blocked", error };
    }

    const backupPath = `${resolved.filePath}.mcpbak`;
    fs.copyFileSync(resolved.filePath, backupPath);

    const materials = (draftJson.materials && typeof draftJson.materials === "object" ? draftJson.materials : {}) as Record<string, unknown>;
    const existingMarkers = Array.isArray(materials.markers) ? [...materials.markers] : [];
    const addedEntries = markersInput.map((m, idx) => ({
      id: `slm-marker-${Date.now()}-${idx}`,
      time: Math.max(0, Math.round(Number(m.time ?? 0) * 1_000_000)),
      name: String(m.name ?? "Marker"),
      color: String(m.color ?? "green"),
    }));
    const nextMarkers = [...existingMarkers, ...addedEntries];
    materials.markers = nextMarkers;
    draftJson.materials = materials;

    const tempWritePath = `${resolved.filePath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tempWritePath, `${JSON.stringify(draftJson, null, 2)}\n`, "utf8");
    fs.renameSync(tempWritePath, resolved.filePath);

    const readback = JSON.parse(fs.readFileSync(resolved.filePath, "utf8")) as Record<string, any>;
    const readbackCount = Array.isArray(readback.materials?.markers) ? readback.materials.markers.length : 0;
    const verified = readbackCount === nextMarkers.length;

    auditAdapterInvocation(
      {
        editor: "capcut",
        tool,
        durationMs: Date.now() - startedAt,
        outcome: verified ? "succeeded" : "failed",
        requestId: options.requestId,
      },
      options.auditLogPath,
    );
    return {
      ok: verified,
      editor: "capcut",
      tool,
      dryRun: false,
      verificationStatus: verified ? "verified" : "committed_unverified",
      data: {
        draftName,
        addedMarkers: addedEntries.length,
        totalMarkersReadBack: readbackCount,
      },
    };
  }

  auditAdapterInvocation(
    { editor: "capcut", tool, durationMs: Date.now() - startedAt, outcome: "failed", requestId: options.requestId },
    options.auditLogPath,
  );
  return {
    ok: false,
    editor: "capcut",
    tool,
    verificationStatus: "blocked",
    error: `Tool '${tool}' is not implemented on the CapCut draft adapter yet.`,
  };
}
