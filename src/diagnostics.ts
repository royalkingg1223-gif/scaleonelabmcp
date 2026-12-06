import fs from "node:fs";
import { readEnvValue } from "./env-config.js";
import path from "node:path";

/**
 * A readiness boundary says what was actually established. It deliberately
 * does not turn an installed connector into a claim that Premiere is live.
 */
export type ReadinessBoundary =
  | "installed"
  | "configured"
  | "connected"
  | "live_verified";

export type ReadinessState = "ready" | "needs_attention" | "not_checked";

export interface ReadinessComponent {
  id: "mcp_process" | "node_runtime" | "premiere_connector" | "premiere_host" | "active_project" | "active_sequence" | "uxp_bridge";
  /** Stable, privacy-safe category for support and repair routing. */
  code: string;
  label: string;
  boundary: ReadinessBoundary;
  state: ReadinessState;
  message: string;
  repair?: string;
}

export type EditorId = "premiere" | "resolve" | "capcut";

export interface DetectedEditorStatus {
  id: EditorId;
  name: string;
  installed: boolean;
  connectorSupport: "cep_and_uxp" | "python_studio_scripting" | "draft_json_adapter";
}

export interface SetupReport {
  schemaVersion: "scale-one-lab-mcp.setup.v1";
  ok: boolean;
  dryRun: boolean;
  platform: NodeJS.Platform;
  action: "already_installed" | "installed" | "reinstalled" | "would_install";
  verified: boolean;
  editors: DetectedEditorStatus[];
  doctor: LocalDoctorReport;
  nextSteps: string[];
}

export interface LocalDoctorReport {
  schemaVersion: "premiere-pro-mcp.doctor.v1";
  generatedAt: string;
  runtime: {
    platform: NodeJS.Platform;
    nodeMajor: number | null;
  };
  overall: "ready" | "needs_attention";
  editors: DetectedEditorStatus[];
  components: ReadinessComponent[];
  privacy: {
    includes: string[];
    excludes: string[];
  };
}

export interface DoctorRepairAction {
  id: "install_cep_connector" | "upgrade_node_runtime" | "configure_uxp_connection" | "verify_live_connection";
  diagnosticCode: string;
  title: string;
  canApplyLocally: boolean;
  requiresPremiereClosed: boolean;
  createsBackup: boolean;
  instruction: string;
  verification: string;
}

export interface DoctorRepairPlan {
  schemaVersion: "premiere-pro-mcp.doctor-repair-plan.v1";
  generatedAt: string;
  overall: "ready" | "needs_attention";
  actions: DoctorRepairAction[];
  privacy: { excludes: string[] };
  verificationBoundary: string;
}

export interface FirstRunReport {
  schemaVersion: "premiere-pro-mcp.first-run.v1";
  safeCheck: {
    readOnly: true;
    mutatesProject: false;
    verificationScope: "mcp_process_premiere_host_active_project_active_sequence";
  };
  backend: "cep" | "uxp";
  overall: "ready" | "needs_attention";
  components: ReadinessComponent[];
  nextStep: string;
  repair?: string;
}

export interface SupportBundle {
  schemaVersion: "premiere-pro-mcp.support-bundle.v1";
  generatedAt: string;
  application: {
    version: string;
    nodeMajor: number | null;
    platform: NodeJS.Platform;
    architecture: string;
  };
  doctor: LocalDoctorReport;
  privacy: {
    excludes: string[];
  };
}

export interface LocalDoctorOptions {
  platform?: NodeJS.Platform;
  architecture?: string;
  nodeVersion?: string;
  environment?: NodeJS.ProcessEnv;
  now?: () => Date;
  exists?: (file: string) => boolean;
  readDir?: (dir: string) => string[];
}

export interface SupportBundleOptions extends LocalDoctorOptions {
  version: string;
}

export interface FirstRunHostState {
  reachable: boolean;
  projectOpen?: boolean;
  sequenceOpen?: boolean;
}

const PRIVACY_EXCLUSIONS = [
  "prompts",
  "tool arguments or results",
  "project names",
  "media names",
  "project or media paths",
  "tokens or environment values",
  "IP addresses",
  "person profiles",
];

function installedComponent(installed: boolean): ReadinessComponent {
  return installed
    ? {
        id: "premiere_connector",
        code: "CEP_CONNECTOR_READY",
        label: "Premiere Connector",
        boundary: "installed",
        state: "ready",
        message: "The Premiere Connector is installed on this computer.",
      }
    : {
        id: "premiere_connector",
        code: "CEP_CONNECTOR_MISSING",
        label: "Premiere Connector",
        boundary: "installed",
        state: "needs_attention",
        message: "The Premiere Connector is not installed yet.",
        repair: "Install the Connector, then restart Premiere Pro.",
      };
}

function nodeMajor(nodeVersion: string): number | null {
  const match = /^v?(\d+)/.exec(nodeVersion);
  return match ? Number(match[1]) : null;
}

function nodeRuntimeReady(nodeVersion: string): boolean {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(nodeVersion);
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return major > 20 || (major === 20 && minor >= 19);
}

function defaultReadDir(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

export function detectInstalledEditors(
  options: Pick<LocalDoctorOptions, "platform" | "environment" | "exists" | "readDir"> = {},
): DetectedEditorStatus[] {
  const platform = options.platform ?? process.platform;
  const environment = options.environment ?? process.env;
  const exists = options.exists ?? fs.existsSync;
  const readDir = options.readDir ?? defaultReadDir;

  let premiereInstalled = false;
  let resolveInstalled = false;
  let capcutInstalled = false;

  if (platform === "win32") {
    const programFilesRoots = [environment.ProgramFiles, environment["ProgramFiles(x86)"]].filter(
      (value, index, all): value is string => Boolean(value) && all.indexOf(value) === index,
    );
    for (const root of programFilesRoots) {
      const adobeDir = path.win32.join(root, "Adobe");
      const premiereDirs = readDir(adobeDir).filter((entry) => /^Adobe Premiere Pro/i.test(entry));
      for (const dirName of premiereDirs) {
        if (exists(path.win32.join(adobeDir, dirName, "Adobe Premiere Pro.exe"))) {
          premiereInstalled = true;
          break;
        }
      }
      if (!premiereInstalled) {
        for (const year of ["2026", "2025", "2024", "2023", "2022"]) {
          if (exists(path.win32.join(adobeDir, `Adobe Premiere Pro ${year}`, "Adobe Premiere Pro.exe"))) {
            premiereInstalled = true;
            break;
          }
        }
      }
      if (!resolveInstalled && exists(path.win32.join(root, "Blackmagic Design", "DaVinci Resolve", "Resolve.exe"))) {
        resolveInstalled = true;
      }
      if (!capcutInstalled && exists(path.win32.join(root, "CapCut", "CapCut.exe"))) {
        capcutInstalled = true;
      }
    }
    if (!capcutInstalled && environment.LOCALAPPDATA) {
      capcutInstalled = exists(path.win32.join(environment.LOCALAPPDATA, "CapCut", "Apps", "CapCut.exe"))
        || exists(path.win32.join(environment.LOCALAPPDATA, "CapCut", "User Data", "Projects", "com.lveditor.draft"));
    }
  } else if (platform === "darwin") {
    const appRoots = [
      "/Applications",
      ...(environment.HOME ? [path.posix.join(environment.HOME, "Applications")] : []),
    ];
    for (const appsDir of appRoots) {
      for (const entry of readDir(appsDir)) {
        if (/^Adobe Premiere Pro.*\.app$/i.test(entry) && exists(path.posix.join(appsDir, entry))) {
          premiereInstalled = true;
          break;
        }
        if (/^Adobe Premiere Pro/i.test(entry) && exists(path.posix.join(appsDir, entry, `${entry}.app`))) {
          premiereInstalled = true;
          break;
        }
      }
      if (!premiereInstalled) {
        for (const year of ["2026", "2025", "2024", "2023", "2022"]) {
          if (exists(path.posix.join(appsDir, `Adobe Premiere Pro ${year}`, `Adobe Premiere Pro ${year}.app`))) {
            premiereInstalled = true;
            break;
          }
        }
      }
      if (
        !resolveInstalled
        && (exists(path.posix.join(appsDir, "DaVinci Resolve", "DaVinci Resolve.app"))
          || exists(path.posix.join(appsDir, "DaVinci Resolve.app")))
      ) {
        resolveInstalled = true;
      }
      if (!capcutInstalled && exists(path.posix.join(appsDir, "CapCut.app"))) {
        capcutInstalled = true;
      }
    }
  }

  return [
    { id: "premiere", name: "Adobe Premiere Pro", installed: premiereInstalled, connectorSupport: "cep_and_uxp" },
    { id: "resolve", name: "DaVinci Resolve", installed: resolveInstalled, connectorSupport: "python_studio_scripting" },
    { id: "capcut", name: "CapCut", installed: capcutInstalled, connectorSupport: "draft_json_adapter" },
  ];
}

export function buildSetupNextSteps(report: Pick<SetupReport, "dryRun" | "action" | "verified" | "editors">): string[] {
  const premiere = report.editors.find((editor) => editor.id === "premiere");
  const secondary = report.editors
    .filter((editor) => editor.id !== "premiere" && editor.installed)
    .map((editor) => editor.name);

  const steps: string[] = [];
  if (report.dryRun && report.action === "would_install") {
    steps.push("Dry run complete: no files modified. Re-run 'scale-one-lab-mcp setup' to install and verify the Premiere CEP connector.");
  }
  if (premiere?.installed === false) {
    steps.push("Install Adobe Premiere Pro on this computer before connecting to Premiere workflows.");
  } else {
    steps.push("Restart Adobe Premiere Pro if it is currently open.");
  }
  steps.push("Open a project and choose Window > Extensions > Scale One Lab MCP inside Premiere Pro.");
  steps.push("Connect your MCP client (or run 'scale-one-lab-mcp --print-client-config claude') and call verify_premiere_connection.");
  if (secondary.length > 0) {
    steps.push(`${secondary.join(" and ")} detected locally; run 'scale-one-lab-mcp setup --editor resolve' or '--editor capcut' to inspect those adapters.`);
  }
  return steps;
}

export function renderSetupHuman(report: SetupReport): string {
  const detected = report.editors.filter((editor) => editor.installed).map((editor) => editor.name);
  const actionLabel = report.action === "already_installed"
    ? "already installed"
    : report.action === "would_install"
      ? "install needed (dry run)"
      : report.action;
  const statusLabel = report.verified ? "ready" : report.dryRun ? "preview" : "needs attention";
  const lines = [
    `Scale One Lab MCP setup: ${statusLabel} (${actionLabel})`,
    `Editors detected: ${detected.length > 0 ? detected.join(", ") : "None detected"}`,
    `Doctor status: ${report.doctor.overall === "ready" ? "ready" : "needs attention"}`,
    "Next steps:",
    ...report.nextSteps.map((step, index) => `  ${index + 1}. ${step}`),
  ];
  return lines.join("\n");
}

function cepManifestPath(platform: NodeJS.Platform, environment: NodeJS.ProcessEnv): string | null {
  if (platform === "win32" && environment.APPDATA) {
    return path.win32.join(environment.APPDATA, "Adobe", "CEP", "extensions", "MCPBridgeCEP", "CSXS", "manifest.xml");
  }
  if (platform === "darwin" && environment.HOME) {
    return path.posix.join(environment.HOME, "Library", "Application Support", "Adobe", "CEP", "extensions", "MCPBridgeCEP", "CSXS", "manifest.xml");
  }
  return null;
}

/**
 * Inspect local install/configuration facts only. The report intentionally
 * cannot imply that Premiere is open or that an MCP client has connected.
 */
export function collectLocalDoctor(options: LocalDoctorOptions = {}): LocalDoctorReport {
  const platform = options.platform ?? process.platform;
  const environment = options.environment ?? process.env;
  const exists = options.exists ?? fs.existsSync;
  const editors = detectInstalledEditors({
    platform,
    environment,
    exists,
    readDir: options.readDir,
  });
  const manifest = cepManifestPath(platform, environment);
  const connectorInstalled = manifest ? exists(manifest) : false;
  const uxpConfigured = Boolean(readEnvValue(environment.PREMIERE_UXP_TOKEN));
  const nodeVersion = options.nodeVersion ?? process.version;
  const now = options.now ?? (() => new Date());

  const components: ReadinessComponent[] = [
    {
      id: "mcp_process",
      code: "MCP_SERVER_LOCAL",
      label: "MCP server",
      boundary: "installed",
      state: "ready",
      message: "This copy of Scale One Lab MCP can run on this computer.",
    },
    {
      id: "node_runtime",
      code: nodeRuntimeReady(nodeVersion) ? "NODE_RUNTIME_SUPPORTED" : "NODE_RUNTIME_UNSUPPORTED",
      label: "Node.js runtime",
      boundary: "installed",
      state: nodeRuntimeReady(nodeVersion) ? "ready" : "needs_attention",
      message: nodeRuntimeReady(nodeVersion)
        ? "The local Node.js runtime meets Scale One Lab MCP's supported minimum."
        : "The local Node.js runtime is below the supported Node.js 20.19 minimum or could not be identified.",
      ...(nodeRuntimeReady(nodeVersion) ? {} : { repair: "Install a supported Node.js runtime, then run the local check again." }),
    },
    installedComponent(connectorInstalled),
    {
      id: "uxp_bridge",
      code: uxpConfigured ? "UXP_CONNECTION_CONFIGURED" : "UXP_CONNECTION_NOT_CONFIGURED",
      label: "UXP connection",
      boundary: "configured",
      state: uxpConfigured ? "ready" : "not_checked",
      message: uxpConfigured
        ? "A UXP connection is configured. Its token is never included in this report."
        : "A UXP connection is not configured. This is only needed when you choose the UXP route.",
    },
    {
      id: "premiere_host",
      code: "PREMIERE_HOST_NOT_CHECKED",
      label: "Live Premiere check",
      boundary: "live_verified",
      state: "not_checked",
      message: "A local install check cannot prove that Premiere Pro is open and connected.",
      repair: "Open Premiere Pro and run the safe connection check from your AI assistant.",
    },
  ];

  return {
    schemaVersion: "premiere-pro-mcp.doctor.v1",
    generatedAt: now().toISOString(),
    runtime: {
      platform,
      nodeMajor: nodeMajor(nodeVersion),
    },
    overall: connectorInstalled && nodeRuntimeReady(nodeVersion) ? "ready" : "needs_attention",
    editors,
    components,
    privacy: {
      includes: ["component readiness", "detected editor availability", "operating system", "Node.js major version"],
      excludes: PRIVACY_EXCLUSIONS,
    },
  };
}

/**
 * Build a no-write repair plan from local readiness facts. It intentionally
 * cannot inspect or repair a running Premiere host, a project, a sequence, or
 * any secret-bearing configuration.
 */
export function createDoctorRepairPlan(report: LocalDoctorReport): DoctorRepairPlan {
  const actions: DoctorRepairAction[] = [];
  const runtime = report.components.find((component) => component.id === "node_runtime");
  const connector = report.components.find((component) => component.id === "premiere_connector");
  const uxp = report.components.find((component) => component.id === "uxp_bridge");
  const host = report.components.find((component) => component.id === "premiere_host");

  if (runtime?.state === "needs_attention") {
    actions.push({
      id: "upgrade_node_runtime",
      diagnosticCode: runtime.code,
      title: "Install a supported Node.js runtime",
      canApplyLocally: false,
      requiresPremiereClosed: false,
      createsBackup: false,
      instruction: "Install Node.js 20.19 or later using your approved system package process, then rerun scale-one-lab-mcp --doctor.",
      verification: "A new local doctor report must show NODE_RUNTIME_SUPPORTED. This does not verify Premiere.",
    });
  }
  if (connector?.state === "needs_attention") {
    const canApplyLocally = report.runtime.platform === "win32" || report.runtime.platform === "darwin";
    actions.push({
      id: "install_cep_connector",
      diagnosticCode: connector.code,
      title: "Install the local Premiere Connector",
      canApplyLocally,
      requiresPremiereClosed: true,
      createsBackup: true,
      instruction: canApplyLocally
        ? "Fully quit Premiere Pro. --apply-fixes can back up an incomplete local connector directory, run the existing connector installer, and rerun the local check."
        : "Install the Premiere Connector on a supported Windows or macOS computer, then rerun the local check.",
      verification: "A new local doctor report can verify installed connector files only; it cannot verify that Premiere is open or connected.",
    });
  }
  if (uxp?.state === "not_checked") {
    actions.push({
      id: "configure_uxp_connection",
      diagnosticCode: uxp.code,
      title: "Configure UXP only when you choose that backend",
      canApplyLocally: false,
      requiresPremiereClosed: false,
      createsBackup: false,
      instruction: "Set up the authenticated local UXP bridge through the documented client and panel flow. Do not paste a token into a support bundle or repair plan.",
      verification: "A local check can report only that a token is configured, never the token value or a live host connection.",
    });
  }
  if (host?.state === "not_checked") {
    actions.push({
      id: "verify_live_connection",
      diagnosticCode: host.code,
      title: "Run a safe live connection check",
      canApplyLocally: false,
      requiresPremiereClosed: false,
      createsBackup: false,
      instruction: "Open Premiere Pro and use your MCP client's safe connection check before editing.",
      verification: "This is the first step that can establish a client-to-host connection; it still does not verify playback or render quality.",
    });
  }

  return {
    schemaVersion: "premiere-pro-mcp.doctor-repair-plan.v1",
    generatedAt: report.generatedAt,
    overall: report.overall,
    actions,
    privacy: { excludes: [...report.privacy.excludes] },
    verificationBoundary: "This no-write plan contains local readiness guidance only. It does not expose paths, tokens, project data, or host state, and it cannot claim a repair or live Premiere connection.",
  };
}

/** Build a first-run report from a sanitized host response. No names or paths enter this contract. */
export function buildFirstRunReport(
  backend: "cep" | "uxp",
  host: FirstRunHostState,
): FirstRunReport {
  const mcpProcess: ReadinessComponent = {
    id: "mcp_process",
    code: "MCP_SERVER_CONNECTED",
    label: "AI assistant connection",
    boundary: "connected",
    state: "ready",
    message: "Your AI assistant reached the Scale One Lab MCP server.",
  };

  if (!host.reachable) {
    return {
      schemaVersion: "premiere-pro-mcp.first-run.v1",
      safeCheck: {
        readOnly: true,
        mutatesProject: false,
        verificationScope: "mcp_process_premiere_host_active_project_active_sequence",
      },
      backend,
      overall: "needs_attention",
      components: [
        mcpProcess,
        {
          id: "premiere_connector",
          code: "PREMIERE_CONNECTOR_UNREACHABLE",
          label: "Premiere Connector",
          boundary: "connected",
          state: "needs_attention",
          message: "Premiere Pro did not answer the safe connection check.",
          repair: backend === "uxp"
            ? "In Premiere Pro, open Window > UXP Plugins > Scale One Lab MCP and make sure it says Connected. Claude Desktop can run two copies of this server (Chat and Code/Cowork) that share one UXP loopback port; a UXP tool call asks the copy that holds it to hand the panel over. If this check still fails, wait for the other copy to finish its current command, then try again."
            : "In Premiere Pro, open Window > Extensions > MCP Bridge and make sure it says Running. Close any open Premiere dialog, then try again.",
        },
        {
          id: "active_project",
          code: "ACTIVE_PROJECT_NOT_CHECKED",
          label: "Active project",
          boundary: "live_verified",
          state: "not_checked",
          message: "Premiere did not respond, so project status is unknown.",
        },
        {
          id: "active_sequence",
          code: "ACTIVE_SEQUENCE_NOT_CHECKED",
          label: "Active sequence",
          boundary: "live_verified",
          state: "not_checked",
          message: "Premiere did not respond, so sequence status is unknown.",
        },
      ],
      nextStep: "Reconnect the Premiere Connector, then run this safe check again.",
      repair: backend === "uxp"
        ? "If the UXP panel still does not respond, confirm Window > UXP Plugins > Scale One Lab MCP says Connected. Two Claude Desktop sessions share one UXP port: wait for the other session to finish its command, then run this check again so it can hand the panel over."
        : "If the Connector still does not respond, run get_capabilities to compare the selected bridge directory with the CEP panel, then run scale-one-lab-mcp --diagnose-cep and follow its repair guidance.",
    };
  }

  const projectOpen = host.projectOpen === true;
  const sequenceOpen = host.sequenceOpen === true;
  const components: ReadinessComponent[] = [
    mcpProcess,
    {
      id: "premiere_connector",
      code: "PREMIERE_CONNECTOR_CONNECTED",
      label: "Premiere Connector",
      boundary: "connected",
      state: "ready",
      message: "Premiere Pro answered the safe connection check.",
    },
    {
      id: "active_project",
      code: projectOpen ? "ACTIVE_PROJECT_OPEN" : "ACTIVE_PROJECT_MISSING",
      label: "Active project",
      boundary: "live_verified",
      state: projectOpen ? "ready" : "needs_attention",
      message: projectOpen
        ? "Premiere confirmed that a project is open."
        : "Premiere is connected, but no project is open.",
      ...(projectOpen ? {} : { repair: "Open the project you want to work on, then run this safe check again." }),
    },
    {
      id: "active_sequence",
      code: sequenceOpen ? "ACTIVE_SEQUENCE_OPEN" : "ACTIVE_SEQUENCE_MISSING",
      label: "Active sequence",
      boundary: "live_verified",
      state: sequenceOpen ? "ready" : "needs_attention",
      message: sequenceOpen
        ? "Premiere confirmed that an active sequence is open."
        : "Premiere is connected, but no active sequence is open.",
      ...(sequenceOpen ? {} : { repair: "Open a sequence in Premiere Pro, then run this safe check again." }),
    },
  ];
  const ready = projectOpen && sequenceOpen;
  return {
    schemaVersion: "premiere-pro-mcp.first-run.v1",
    safeCheck: {
      readOnly: true,
      mutatesProject: false,
      verificationScope: "mcp_process_premiere_host_active_project_active_sequence",
    },
    backend,
    overall: ready ? "ready" : "needs_attention",
    components,
    nextStep: ready
      ? "Ready to edit. Start with an inspection or a preview before applying changes."
      : "Open the missing Premiere item, then run this safe check again.",
  };
}

/**
 * Produce a safe attachment for support. It is deliberately a status snapshot,
 * not a log collector: logs commonly contain project names, local paths, or tokens.
 */
export function createSupportBundle(options: SupportBundleOptions): SupportBundle {
  const nodeVersion = options.nodeVersion ?? process.version;
  const platform = options.platform ?? process.platform;
  const now = options.now ?? (() => new Date());
  return {
    schemaVersion: "premiere-pro-mcp.support-bundle.v1",
    generatedAt: now().toISOString(),
    application: {
      version: options.version,
      nodeMajor: nodeMajor(nodeVersion),
      platform,
      architecture: options.architecture ?? process.arch,
    },
    doctor: collectLocalDoctor({ ...options, platform, nodeVersion, now }),
    privacy: { excludes: PRIVACY_EXCLUSIONS },
  };
}

export function renderDoctorHuman(report: LocalDoctorReport, identity?: { name: string; version: string; homepage: string }): string {
  const lines = [];
  
  // Identity header
  if (identity) {
    lines.push("Scale One Lab MCP");
    lines.push(`package: ${identity.name}@${identity.version}`);
    lines.push(`homepage: ${identity.homepage}`);
    lines.push("");
  }
  
  lines.push(report.overall === "ready" ? "Scale One Lab MCP local check: ready" : "Scale One Lab MCP local check: needs attention");
  lines.push("");
  
  for (const component of report.components) {
    const status = component.state === "ready" ? "Ready" : component.state === "not_checked" ? "Not checked" : "Needs attention";
    lines.push(`${status}: ${component.label} — ${component.message}`);
    if (component.repair) lines.push(`  Next: ${component.repair}`);
  }
  const detectedEditors = report.editors.filter((editor) => editor.installed).map((editor) => editor.name);
  lines.push("");
  lines.push(`Editors detected: ${detectedEditors.length > 0 ? detectedEditors.join(", ") : "None detected"}`);
  lines.push("Next steps: Open a project and choose Window > Extensions > Scale One Lab MCP inside Premiere Pro, then run verify_premiere_connection.");
  lines.push("", "This check does not access project names, media names, paths, tokens, prompts, or tool results.");
  return lines.join("\n");
}
