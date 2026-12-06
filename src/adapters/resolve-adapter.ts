import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  auditAdapterInvocation,
  isAdapterToolPermitted,
  type EditorToolReceipt,
} from "./editor-adapter.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_RESOLVE_BRIDGE_SCRIPT = path.resolve(__dirname, "..", "..", "scripts", "resolve-bridge.py");

export interface ResolveEnvironmentStatus {
  installed: boolean;
  edition: "studio" | "free" | "unknown";
  version: string | null;
  requiresStudio21PlusGate: boolean;
  pythonCommand: string | null;
  scriptingApiAvailable: boolean;
  ready: boolean;
  nextSteps: string[];
  blocker?: string;
}

export interface ResolveAdapterOptions {
  platform?: NodeJS.Platform;
  environment?: NodeJS.ProcessEnv;
  exists?: (file: string) => boolean;
  findPython?: () => string | null;
  scriptPath?: string;
  auditLogPath?: string;
  requestId?: string;
  spawnRunner?: (command: string, args: string[], inputJson: string) => string;
}

function defaultFindPython(platform: NodeJS.Platform): string | null {
  for (const candidate of platform === "win32" ? ["python", "python3"] : ["python3", "python"]) {
    const res = spawnSync(candidate, ["--version"], { encoding: "utf8", windowsHide: true, timeout: 5000 });
    if (res.status === 0) return candidate;
  }
  return null;
}

function defaultSpawnPython(command: string, args: string[], inputJson: string): string {
  return execFileSync(command, args, {
    input: inputJson,
    encoding: "utf8",
    windowsHide: true,
    timeout: 30_000,
    maxBuffer: 2 * 1024 * 1024,
  });
}

function isResolve211OrNewer(version: string | null): boolean {
  if (!version) return false;
  const parts = /^(\d+)\.(\d+)/.exec(version.trim());
  if (!parts) return false;
  const major = Number(parts[1]);
  const minor = Number(parts[2]);
  return major > 21 || (major === 21 && minor >= 1);
}

function resolveScriptingPaths(platform: NodeJS.Platform, environment: NodeJS.ProcessEnv): {
  appExecutable: string | null;
  modulesDir: string | null;
  fusionLib: string | null;
} {
  if (platform === "win32") {
    const pf = environment.ProgramFiles ?? "";
    const programData = environment.PROGRAMDATA ?? "";
    return {
      appExecutable: pf ? path.win32.join(pf, "Blackmagic Design", "DaVinci Resolve", "Resolve.exe") : null,
      modulesDir: environment.RESOLVE_SCRIPT_API
        ? path.win32.join(environment.RESOLVE_SCRIPT_API, "Modules")
        : programData
          ? path.win32.join(programData, "Blackmagic Design", "DaVinci Resolve", "Support", "Developer", "Scripting", "Modules")
          : null,
      fusionLib: environment.RESOLVE_SCRIPT_LIB
        ?? (pf ? path.win32.join(pf, "Blackmagic Design", "DaVinci Resolve", "fusionscript.dll") : null),
    };
  }
  if (platform === "darwin") {
    return {
      appExecutable: "/Applications/DaVinci Resolve/DaVinci Resolve.app",
      modulesDir: environment.RESOLVE_SCRIPT_API
        ? path.posix.join(environment.RESOLVE_SCRIPT_API, "Modules")
        : "/Library/Application Support/Blackmagic Design/DaVinci Resolve/Developer/Scripting/Modules",
      fusionLib: environment.RESOLVE_SCRIPT_LIB
        ?? "/Applications/DaVinci Resolve/DaVinci Resolve.app/Contents/Libraries/Fusion/fusionscript.so",
    };
  }
  return { appExecutable: null, modulesDir: null, fusionLib: null };
}

export function inspectResolveEnvironment(options: ResolveAdapterOptions = {}): ResolveEnvironmentStatus {
  const platform = options.platform ?? process.platform;
  const environment = options.environment ?? process.env;
  const exists = options.exists ?? fs.existsSync;
  const findPython = options.findPython ?? (() => defaultFindPython(platform));

  const paths = resolveScriptingPaths(platform, environment);
  const installed = Boolean(paths.appExecutable && exists(paths.appExecutable));
  const scriptingApiAvailable = Boolean(
    paths.modulesDir && exists(paths.modulesDir) && paths.fusionLib && exists(paths.fusionLib),
  );
  const pythonCommand = findPython();

  const rawEdition = (environment.RESOLVE_EDITION ?? "").trim().toLowerCase();
  const edition: ResolveEnvironmentStatus["edition"] = rawEdition === "studio"
    ? "studio"
    : rawEdition === "free"
      ? "free"
      : "unknown";
  const version = environment.RESOLVE_VERSION?.trim() || null;
  const requiresStudio21PlusGate = isResolve211OrNewer(version);

  let blocker: string | undefined;
  if (!installed) {
    blocker = "DaVinci Resolve installation was not found on this computer.";
  } else if (edition === "free" && requiresStudio21PlusGate) {
    blocker = "DaVinci Resolve 21.1+ removed Python external scripting from the Free edition. DaVinci Resolve Studio (with Preferences > General > External scripting using: Local) is required.";
  } else if (edition === "free") {
    blocker = "DaVinci Resolve Studio is required for full external Python scripting automation.";
  } else if (!pythonCommand) {
    blocker = "Python 3 runtime was not found. Install Python 3 or run setup once Python is available.";
  } else if (!scriptingApiAvailable) {
    blocker = "DaVinci Resolve Developer Scripting modules or fusionscript library not found.";
  }

  const nextSteps = blocker
    ? [
        blocker,
        "In DaVinci Resolve Studio, open Preferences > System > General and set External scripting using to Local.",
      ]
    : [
        "Ensure DaVinci Resolve Studio is running with a project open.",
        "Confirm Preferences > System > General > External scripting using is set to Local.",
      ];

  return {
    installed,
    edition,
    version,
    requiresStudio21PlusGate,
    pythonCommand,
    scriptingApiAvailable,
    ready: !blocker,
    nextSteps,
    ...(blocker ? { blocker } : {}),
  };
}

export async function runResolveTool(
  tool: string,
  args: unknown,
  options: ResolveAdapterOptions = {},
): Promise<EditorToolReceipt> {
  const startedAt = Date.now();
  if (!isAdapterToolPermitted(tool)) {
    const error = `Tool '${tool}' is not permitted on the VOM DaVinci Resolve adapter.`;
    auditAdapterInvocation(
      { editor: "resolve", tool, durationMs: Date.now() - startedAt, outcome: "denied", requestId: options.requestId },
      options.auditLogPath,
    );
    return { ok: false, editor: "resolve", tool, verificationStatus: "blocked", error };
  }

  const envStatus = inspectResolveEnvironment(options);
  if (!envStatus.ready || !envStatus.pythonCommand) {
    auditAdapterInvocation(
      { editor: "resolve", tool, durationMs: Date.now() - startedAt, outcome: "failed", requestId: options.requestId },
      options.auditLogPath,
    );
    return {
      ok: false,
      editor: "resolve",
      tool,
      verificationStatus: "blocked",
      error: envStatus.blocker ?? "DaVinci Resolve Studio scripting environment is not ready.",
    };
  }

  const scriptPath = options.scriptPath ?? DEFAULT_RESOLVE_BRIDGE_SCRIPT;
  const runner = options.spawnRunner ?? defaultSpawnPython;
  try {
    const stdout = runner(
      envStatus.pythonCommand,
      [scriptPath],
      JSON.stringify({ tool, arguments: args ?? {} }),
    );
    const parsed = JSON.parse(stdout) as {
      ok?: boolean;
      verificationStatus?: EditorToolReceipt["verificationStatus"];
      data?: unknown;
      error?: string;
    };
    const ok = Boolean(parsed.ok);
    const verificationStatus = parsed.verificationStatus ?? (ok ? "verified" : "failed");
    auditAdapterInvocation(
      {
        editor: "resolve",
        tool,
        durationMs: Date.now() - startedAt,
        outcome: ok ? "succeeded" : "failed",
        requestId: options.requestId,
      },
      options.auditLogPath,
    );
    return {
      ok,
      editor: "resolve",
      tool,
      verificationStatus,
      ...(parsed.data !== undefined ? { data: parsed.data } : {}),
      ...(parsed.error ? { error: parsed.error } : {}),
    };
  } catch (error) {
    auditAdapterInvocation(
      { editor: "resolve", tool, durationMs: Date.now() - startedAt, outcome: "failed", requestId: options.requestId },
      options.auditLogPath,
    );
    return {
      ok: false,
      editor: "resolve",
      tool,
      verificationStatus: "failed",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
