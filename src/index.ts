#!/usr/bin/env node

import { StdioServerTransport, serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer, resolveToolSelection } from "./server.js";
import { cleanupTempDir, getTempDir } from "./bridge/file-bridge.js";
import { getTelemetry, telemetryErrorType } from "./telemetry.js";
import { execFileSync, spawnSync } from "child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "fs";
import os from "os";
import { fileURLToPath } from "url";
import path from "path";
import { UxpWebSocketBridge } from "./bridge/uxp-websocket-bridge.js";
import { resolvePremiereBridgeMode } from "./bridge/transport-selection.js";
import {
  buildSetupNextSteps,
  collectLocalDoctor,
  createDoctorRepairPlan,
  createSupportBundle,
  renderDoctorHuman,
  renderSetupHuman,
  type SetupReport,
} from "./diagnostics.js";
import { applyDoctorRepairPlan } from "./doctor-repairs.js";
import { readEnvValue } from "./env-config.js";
import { createLazyUxpStart, LazyUxpStart } from "./uxp-lazy-start.js";
import { randomUUID } from "node:crypto";
import { compareVersions, fetchLatestNpmVersion } from "./update.js";
import { parseClientConfigAction, renderClientConfig } from "./client-config.js";
import {
  CLIENT_TOOL_PACKS,
  INSTALLABLE_CLIENTS,
  installClientBundle,
  normalizeClientName,
  type ClientToolPack,
  type InstallableClient,
} from "./client-install.js";
import { findStoredDevice, listPairedDevices, revokeLocalDevice, savePairedDevice } from "./remote/device-store.js";
import { createScopedVomRunner } from "./remote/scoped-tool-runner.js";
import { GROK_BOT_INSTRUCTIONS, GROK_BOT_LOCAL_INSTRUCTIONS } from "./remote/grok-instructions.js";
import {
  RelayAgentSession,
  newAgentSecret,
  newDeviceId,
  relayHttpBase,
  relayMcpUrl,
  validateRelayWebSocketUrl,
} from "./remote/relay-client.js";
import { inspectResolveEnvironment, runResolveTool } from "./adapters/resolve-adapter.js";
import { inspectCapCutEnvironment, runCapCutTool } from "./adapters/capcut-adapter.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const debugEnabled = /^(1|true|yes|on|debug)$/i.test(
  process.env.PREMIERE_MCP_DEBUG ?? "",
);

function debugLog(message: string): void {
  if (debugEnabled) {
    console.error(`[scale-one-lab-mcp] ${message}`);
  }
}

type McpProtocolMode = "auto" | "legacy";

function readMcpProtocolMode(value = process.env.PREMIERE_MCP_PROTOCOL_MODE): McpProtocolMode {
  const mode = readEnvValue(value);
  if (mode === undefined || mode === "auto") return "auto";
  if (mode === "legacy") return "legacy";
  throw new Error("PREMIERE_MCP_PROTOCOL_MODE must be either auto or legacy.");
}

function isLoopbackPortInUse(error: unknown): boolean {
  return Boolean(
    error
    && typeof error === "object"
    && (error as NodeJS.ErrnoException).code === "EADDRINUSE",
  );
}

function npmInvocation(): { command: string; prefix: string[] } {
  const candidates = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js"),
    path.join(path.dirname(path.dirname(process.execPath)), "lib", "node_modules", "npm", "bin", "npm-cli.js"),
  ].filter((candidate): candidate is string => Boolean(candidate && existsSync(candidate)));

  if (candidates.length > 0) return { command: process.execPath, prefix: [candidates[0]] };
  return { command: process.platform === "win32" ? "npm.cmd" : "npm", prefix: [] };
}

function globalNpmRoot(): string | undefined {
  const npm = npmInvocation();
  const result = spawnSync(npm.command, [...npm.prefix, "root", "--global"], {
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.status !== 0 || !result.stdout) return undefined;
  return path.resolve(result.stdout.trim());
}

function isGlobalNpmInstallation(globalRoot: string | undefined): boolean {
  if (!globalRoot) return false;
  const relative = path.relative(globalRoot, projectRoot);
  return relative !== "" && !relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative);
}

async function checkForPackageUpdate(): Promise<{ currentVersion: string; latestVersion: string; updateAvailable: boolean }> {
  const pkg = await import("../package.json", { with: { type: "json" } });
  const currentVersion = String(pkg.default.version ?? "unknown");
  const latestVersion = await fetchLatestNpmVersion(String(pkg.default.name ?? "scaleonelabmcp"));
  return {
    currentVersion,
    latestVersion,
    updateAvailable: compareVersions(latestVersion, currentVersion) > 0,
  };
}

async function runPackageUpdate(apply: boolean): Promise<void> {
  let update;
  try {
    update = await checkForPackageUpdate();
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    console.error(`Could not check npm for an update: ${message}`);
    process.exit(1);
  }

  if (!update.updateAvailable) {
    console.log(`scale-one-lab-mcp ${update.currentVersion} is current (npm latest: ${update.latestVersion}).`);
    if (apply) console.log("To repair the Premiere connector, fully quit Premiere and run scale-one-lab-mcp --install-cep.");
    return;
  }

  if (!apply) {
    console.log(`Update available: ${update.currentVersion} → ${update.latestVersion}. Run scale-one-lab-mcp --update after fully quitting Premiere.`);
    return;
  }

  if (!isGlobalNpmInstallation(globalNpmRoot())) {
    console.error("This server is not an npm global installation, so it will not be replaced automatically.");
    console.error("For a source checkout, fully quit Premiere and run: npm run update:source");
    process.exit(1);
  }

  const npm = npmInvocation();
  console.log(`Updating scale-one-lab-mcp ${update.currentVersion} → ${update.latestVersion} and refreshing the Premiere connector...`);
  try {
    execFileSync(npm.command, [...npm.prefix, "install", "--global", "scaleonelabmcp@latest"], {
      stdio: "inherit",
      windowsHide: true,
    });
    execFileSync(process.execPath, [__filename, "--install-cep"], {
      stdio: "inherit",
      cwd: projectRoot,
      windowsHide: true,
    });
  } catch {
    console.error("The package or connector update did not finish. Premiere must be fully closed before refreshing the connector.");
    process.exit(1);
  }
  console.log("Update complete. Restart Premiere and your MCP client, then run verify_premiere_connection before editing.");
}

// Handle CLI flags
const args = process.argv.slice(2);

try {
  const client = parseClientConfigAction(args);
  if (client) {
    process.stdout.write(renderClientConfig(client, process.execPath, __filename, process.platform, args.includes("--fast")));
    process.exit(0);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not generate client configuration.");
  process.exit(1);
}

function formatCepScriptInvocation(options: {
  uninstall?: boolean;
  diagnose?: boolean;
  afterEffects?: boolean;
  platform: NodeJS.Platform;
}): { command: string; args: string[]; isWindows: boolean; scriptPath: string } {
  const isWindows = options.platform === "win32";
  const diagnose = Boolean(options.diagnose);
  const uninstall = Boolean(options.uninstall);
  const afterEffects = Boolean(options.afterEffects);
  const scriptPath = path.join(
    projectRoot,
    "scripts",
    isWindows ? "install-cep.ps1" : "install-cep.sh",
  );
  if (isWindows) {
    const powershellArgs = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath];
    if (diagnose) powershellArgs.push("-Diagnose");
    if (uninstall) {
      powershellArgs[4] = path.join(projectRoot, "scripts", "uninstall-cep.ps1");
    }
    if (afterEffects) powershellArgs.push("-ConnectorHost", "AfterEffects");
    return { command: "powershell.exe", args: powershellArgs, isWindows: true, scriptPath };
  }
  const macosScriptPath = uninstall
    ? path.join(projectRoot, "scripts", "uninstall-cep.sh")
    : scriptPath;
  const connectorArgs = [macosScriptPath, uninstall ? "--user" : diagnose ? "--diagnose" : "--copy"];
  if (afterEffects) connectorArgs.push("--after-effects");
  return { command: "bash", args: connectorArgs, isWindows: false, scriptPath: macosScriptPath };
}

function runCepConnectorScript(options: {
  uninstall?: boolean;
  diagnose?: boolean;
  afterEffects?: boolean;
  stdio: "inherit" | "pipe";
}): void {
  const spec = formatCepScriptInvocation({ ...options, platform: process.platform });
  if (options.stdio === "inherit") {
    execFileSync(spec.command, spec.args, { stdio: "inherit", cwd: projectRoot });
  } else {
    execFileSync(spec.command, spec.args, {
      stdio: "pipe",
      cwd: projectRoot,
      encoding: "utf-8",
      windowsHide: true,
    });
  }
}

if (args.includes("--help") || args.includes("-h") || (args.length === 1 && args[0] === "help")) {
  console.log(`
scale-one-lab-mcp — Scale One Lab MCP server for Adobe Premiere Pro (451 default-profile tools)

Usage:
  scale-one-lab-mcp              Start the MCP server (stdio transport)
  scale-one-lab-mcp setup [--editor <premiere|resolve|capcut>] [--client <opencode|antigravity|claude|codex>] [--pack <vom|essential|full>] [--json] [--dry-run] [--force]
                                 Verify or install editor connectors, detect Premiere/Resolve/CapCut, or wire an AI client bundle
  scale-one-lab-mcp install <opencode|antigravity|agy|claude|codex> [--pack <vom|essential|full>] [--dry-run] [--json]
                                 One-step plugin install for an AI agent: MCP server + VOM skills (+ OpenCode slash commands)
  scale-one-lab-mcp install grok [--dry-run] [--json]
                                 Grok Bot desktop app on this PC: save its instructions; it runs 'call' like Claude Code (no URL)
  scale-one-lab-mcp install grok --relay <https://team-relay> [--key <enrollKey>]
                                 Grok on the web: pair this PC with the team relay, print URL + token, stay connected
  scale-one-lab-mcp tools [tool_name] [--json]
                                 List the VOM tools, or show one tool's inputs
  scale-one-lab-mcp --install-client <client> ...  Same as 'install <client>'
  scale-one-lab-mcp doctor [--json] [--plan-fixes] [--apply-fixes [--confirm-premiere-closed]]
                                 Check local install, detected editors, and configuration
  scale-one-lab-mcp connect [--relay <https://team-relay>] [--pair] [--key <enrollKey>] [--show-token] [--dry-run] [--json]
                                 Link this PC to your team relay so Grok can edit Premiere (prints the Grok URL + token on first run)
  scale-one-lab-mcp devices <list|revoke <deviceId>> [--json]
                                 List or revoke paired relay devices cleanly
  scale-one-lab-mcp call <tool> [--editor <premiere|resolve|capcut>] [--json <argsJson> | --json - | --json-file <path>]
                                 Run a single VOM-allowlisted tool directly and print receipt JSON
  scale-one-lab-mcp --install-cep   Install the CEP plugin into Premiere Pro
  scale-one-lab-mcp --uninstall-cep Remove this CEP plugin from Premiere Pro
  scale-one-lab-mcp --diagnose-cep  Check the CEP install, debug keys, and Premiere signature logs
  scale-one-lab-mcp --install-after-effects-cep   Install the dedicated CEP plugin into After Effects
  scale-one-lab-mcp --uninstall-after-effects-cep Remove this CEP plugin from After Effects
  scale-one-lab-mcp --diagnose-after-effects-cep  Check the After Effects CEP install and debug keys
  scale-one-lab-mcp --doctor        Check local install/configuration without reading a project
  scale-one-lab-mcp --doctor --json Print the same local check as machine-readable JSON
  scale-one-lab-mcp --doctor --plan-fixes Show a no-write, privacy-safe local repair plan
  scale-one-lab-mcp --doctor --apply-fixes Apply only safe planned local fixes; requires explicit Premiere-closed confirmation where needed
  scale-one-lab-mcp --doctor --apply-fixes --confirm-premiere-closed Confirm Premiere is fully closed before a connector repair
  scale-one-lab-mcp --support-bundle  Print a privacy-safe, machine-readable support bundle
  scale-one-lab-mcp --print-client-config <claude|cursor|vscode|codex|opencode> [--fast] Print configuration for this installed copy; --fast selects essential tools; writes no files
  scale-one-lab-mcp --check-update    Check npm for a newer released local server
  scale-one-lab-mcp --update          Update an npm global install and refresh the CEP connector
  scale-one-lab-mcp --help          Show this help message
  scale-one-lab-mcp --version       Show version

Examples:
  npx -y scaleonelabmcp@latest install opencode
  npx -y scaleonelabmcp@latest install antigravity
  npx -y scaleonelabmcp@latest install grok --relay https://your-team-relay.workers.dev
  scale-one-lab-mcp setup --dry-run --json
  scale-one-lab-mcp doctor --json
  scale-one-lab-mcp --print-client-config claude

Exit codes:
  0  Command succeeded (or dry-run plan completed)
  1  Invalid command/options, setup or verification failure, or runtime error

Environment variables:
  PREMIERE_TEMP_DIR     Shared temp directory (default: OS temp + /premiere-mcp-bridge)
  PREMIERE_TIMEOUT_MS   Command timeout in ms (default: 30000)
  PREMIERE_MCP_CAPABILITIES  Comma-separated authority profile
  PREMIERE_MCP_TOOL_PACKS    Comma-separated discovery packs: full, essential, inspection, delivery, captions, assistant-edit, intake, vom
  PREMIERE_MCP_SCHEMA_PROFILE  full (default) or compact; compact drops the per-tool host guards from tools/list and adds set_session_guard
  PREMIERE_MCP_TOOL_LIST     Comma-separated tool names to list (unions with the packs; ping and get_capabilities stay listed; an unknown name is a startup error)
  PREMIERE_MCP_DEBUG    Set to 1/true to enable verbose stderr diagnostics
  PREMIERE_MCP_PROTOCOL_MODE  auto (default) or legacy; use legacy only when a client cannot complete modern MCP negotiation
  PREMIERE_UXP_TOKEN    Enable the authenticated local UXP bridge (minimum 16 characters)
  PREMIERE_UXP_PORT     UXP loopback WebSocket port (default: 7777)
  PREMIERE_BRIDGE_MODE  auto (default: connected UXP, otherwise CEP) or cep (force CEP)
  AFTER_EFFECTS_MCP_TEMP_DIR  Shared AE bridge directory (default: OS temp + /after-effects-mcp-bridge)

More info: https://github.com/royalkingg1223-gif/scaleonelabmcp
`);
  process.exit(0);
}

const updateActions = ["--check-update", "--update"].filter((flag) => args.includes(flag));
if (updateActions.length > 1) {
  console.error("Use only one update action at a time: --check-update or --update.");
  process.exit(1);
}
if (updateActions.length === 1) {
  await runPackageUpdate(updateActions[0] === "--update");
  process.exit(0);
}

if (args.includes("--version") || args.includes("-v")) {
  const pkg = await import("../package.json", { with: { type: "json" } }).catch(
    () => ({ default: { version: "unknown" } }),
  );
  console.log(pkg.default.version);
  process.exit(0);
}

const doctorCommandRequested = args[0] === "doctor" || args.includes("--doctor");
const doctorPlanRequested = args.includes("--plan-fixes");
const doctorApplyRequested = args.includes("--apply-fixes");
const premiereClosedConfirmed = args.includes("--confirm-premiere-closed");
if ((doctorPlanRequested || doctorApplyRequested) && !doctorCommandRequested) {
  console.error("--plan-fixes and --apply-fixes require --doctor.");
  process.exit(1);
}
if (doctorPlanRequested && doctorApplyRequested) {
  console.error("Use either --plan-fixes or --apply-fixes, not both.");
  process.exit(1);
}
if (premiereClosedConfirmed && !doctorApplyRequested) {
  console.error("--confirm-premiere-closed is only valid with --doctor --apply-fixes.");
  process.exit(1);
}

if (doctorCommandRequested || args.includes("--support-bundle")) {
  const allowedDoctorFlags = new Set([
    "doctor",
    "--doctor",
    "--support-bundle",
    "--json",
    "--plan-fixes",
    "--apply-fixes",
    "--confirm-premiere-closed",
  ]);
  const invalidDoctorArg = args.find((arg) => !allowedDoctorFlags.has(arg));
  if (invalidDoctorArg) {
    const errorMessage = `Unknown option for doctor: ${invalidDoctorArg}. Run 'scale-one-lab-mcp --help' for usage.`;
    console.error(args.includes("--json") ? JSON.stringify({ ok: false, error: errorMessage }) : errorMessage);
    process.exit(1);
  }
  if (args.includes("--support-bundle") && (doctorPlanRequested || doctorApplyRequested)) {
    console.error("--support-bundle cannot be combined with --plan-fixes or --apply-fixes.");
    process.exit(1);
  }
  const pkg = await import("../package.json", { with: { type: "json" } }).catch(
    () => ({ default: { name: "scaleonelabmcp", version: "unknown", homepage: "https://github.com/royalkingg1223-gif/scaleonelabmcp" } }),
  );
  if (args.includes("--support-bundle")) {
    // A support bundle is JSON by default so it can be attached to an issue or
    // support request without copying terminal output. It is a status snapshot,
    // never a project/log/configuration dump.
    console.log(JSON.stringify(createSupportBundle({ version: pkg.default.version }), null, 2));
  } else {
    const report = collectLocalDoctor();
    if (doctorPlanRequested) {
      console.log(JSON.stringify(createDoctorRepairPlan(report), null, 2));
    } else if (doctorApplyRequested) {
      const result = applyDoctorRepairPlan(createDoctorRepairPlan(report), {
        projectRoot,
        confirmPremiereClosed: premiereClosedConfirmed,
      });
      console.log(JSON.stringify(result, null, 2));
      if (result.actions.some((action) => action.status === "failed")) process.exit(1);
    } else {
      const identity = {
        name: String(pkg.default.name),
        version: String(pkg.default.version),
        homepage: String(pkg.default.homepage),
      };
      console.log(args.includes("--json")
        ? JSON.stringify(report, null, 2)
        : renderDoctorHuman(report, identity));
    }
  }
  process.exit(0);
}

function runInstallClientAndExit(
  client: InstallableClient,
  pack: ClientToolPack,
  dryRun: boolean,
  wantsJson: boolean,
): never {
  try {
    const result = installClientBundle({
      client,
      repoRoot: projectRoot,
      nodeExecutable: process.execPath,
      serverEntrypoint: __filename,
      toolPack: pack,
      dryRun,
    });
    if (wantsJson) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      console.log(`${dryRun ? "Dry-run plan" : "Installed"} ${result.client} bundle (${result.toolPack} pack):`);
      console.log(`  Config: ${result.configPath}`);
      console.log(`  Skills (${result.installedSkills.length}): ${result.skillsDir}`);
      if (result.commandsDir) {
        console.log(`  Commands (${result.installedCommands.length}): ${result.commandsDir}`);
      }
      console.log(`  Server: ${result.launch.via === "npx" ? `${result.launch.command} ${result.launch.args.join(" ")}` : "this installed copy"}`);
      if (result.repairedConfigIssues.length > 0) {
        console.log(`  Repairs: ${result.repairedConfigIssues.join("; ")}`);
      }
      for (const warning of result.warnings) {
        console.log(`  Warning: ${warning}`);
      }
      for (const [idx, step] of result.nextSteps.entries()) {
        console.log(`  ${idx + 1}. ${step}`);
      }
    }
    process.exit(0);
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Client bundle installation failed.";
    console.error(wantsJson ? JSON.stringify({ ok: false, error: msg }) : msg);
    process.exit(1);
  }
}

function parseClientPackValue(value: string | undefined, fail: (msg: string) => never): ClientToolPack {
  if (value && CLIENT_TOOL_PACKS.includes(value as ClientToolPack)) return value as ClientToolPack;
  return fail(`Invalid --pack value. Expected one of: ${CLIENT_TOOL_PACKS.join(", ")}.`);
}

function parseClientNameValue(value: string | undefined, fail: (msg: string) => never): InstallableClient {
  const client = normalizeClientName(value);
  if (client) return client;
  return fail(`Invalid client value. Expected one of: ${INSTALLABLE_CLIENTS.join(", ")}, agy, or grok.`);
}

// `install grok` has two modes.
// Local (default): the Grok Bot desktop app runs `scale-one-lab-mcp call` on this PC,
//   like Claude Code. No relay, URL or token.
// Relay (--relay/--pair): Grok in the cloud reaches this PC through the team relay;
//   this runs the connect command below with the extra setup output turned on.
let grokInstall = false;
if (args[0] === "install" && args[1]?.toLowerCase() === "grok") {
  const relayMode = args.some((item) => item === "--relay" || item.startsWith("--relay=") || item === "--pair");
  if (relayMode) {
    grokInstall = true;
    args.splice(0, 2, "connect");
  } else {
    const wantsJson = args.includes("--json");
    const dryRun = args.includes("--dry-run");
    const extra = args.slice(2).find((item) => item !== "--json" && item !== "--dry-run");
    if (extra) {
      console.error(`Unknown option for install grok: ${extra}. Use --relay <url> for Grok on the web.`);
      process.exit(1);
    }
    const instructionsPath = path.join(os.homedir(), "scale-one-lab-grok-instructions.txt");
    const lookup = spawnSync(process.platform === "win32" ? "where" : "which", ["scale-one-lab-mcp"], {
      encoding: "utf8",
      windowsHide: true,
    });
    const commandOnPath = lookup.status === 0;
    if (!dryRun) writeFileSync(instructionsPath, `${GROK_BOT_LOCAL_INSTRUCTIONS}\n`, { encoding: "utf8" });
    if (wantsJson) {
      process.stdout.write(`${JSON.stringify({ ok: true, mode: "local", dryRun, instructionsPath, commandOnPath }, null, 2)}\n`);
      process.exit(0);
    }
    console.log([
      `${dryRun ? "Dry run: would save" : "Saved"} Grok Bot instructions to ${instructionsPath}`,
      "",
      "Grok Bot desktop app, 3 steps (no URL or token needed):",
      "  1. Grok Bot settings: turn on 'Let Grok Bot open files and run tasks on your computer'.",
      "  2. Paste the text of that file into Grok Bot's instructions (or as your first message).",
      "  3. Open Premiere > Window > Extensions > Scale One Lab MCP, then ask Grok Bot: \"check my Premiere connection\".",
      "",
      commandOnPath
        ? "The scale-one-lab-mcp command is on PATH, so Grok Bot can run it."
        : "WARNING: Grok Bot can't find the scale-one-lab-mcp command yet. In the repo folder run: npm install -g .",
      "Using Grok on the web instead? Run: scale-one-lab-mcp install grok --relay https://<team-relay>",
    ].join("\n"));
    process.exit(commandOnPath ? 0 : 1);
  }
}

if (args[0] === "--install-client" || args[0] === "install") {
  const wantsJson = args.includes("--json");
  const dryRun = args.includes("--dry-run");
  const failInstall = (msg: string): never => {
    console.error(wantsJson ? JSON.stringify({ ok: false, error: msg }) : msg);
    process.exit(1);
  };
  let pack: ClientToolPack = "vom";
  let clientArg: string | undefined;
  for (let i = 1; i < args.length; i++) {
    const token = args[i];
    if (token === "--json" || token === "--dry-run") continue;
    if (token === "--pack") {
      pack = parseClientPackValue(args[i + 1], failInstall);
      i++;
    } else if (token.startsWith("--pack=")) {
      pack = parseClientPackValue(token.slice("--pack=".length), failInstall);
    } else if (!token.startsWith("-") && clientArg === undefined) {
      clientArg = token;
    } else {
      failInstall(`Unknown option for install: ${token}. Run 'scale-one-lab-mcp --help' for usage.`);
    }
  }
  const client = parseClientNameValue(clientArg, failInstall);
  runInstallClientAndExit(client, pack, dryRun, wantsJson);
}

if (args[0] === "setup") {
  const setupJson = args.includes("--json");
  const setupDryRun = args.includes("--dry-run");
  const setupForce = args.includes("--force");
  let setupEditor: "premiere" | "resolve" | "capcut" = "premiere";
  let setupClient: InstallableClient | undefined;
  let setupPack: ClientToolPack = "vom";
  const failSetup = (message: string): never => {
    if (setupJson) {
      console.error(JSON.stringify({
        ok: false,
        schemaVersion: "scale-one-lab-mcp.setup.v1",
        error: message,
      }));
    } else {
      console.error(message);
    }
    process.exit(1);
  };

  const parseSetupEditor = (value: string | undefined): "premiere" | "resolve" | "capcut" => {
    if (value === "premiere" || value === "resolve" || value === "capcut") return value;
    return failSetup("Invalid --editor value for setup. Expected premiere, resolve, or capcut.");
  };

  for (let i = 1; i < args.length; i++) {
    const token = args[i];
    if (token === "--json" || token === "--dry-run" || token === "--force") continue;
    if (token === "--editor") {
      setupEditor = parseSetupEditor(args[i + 1]);
      i++;
    } else if (token.startsWith("--editor=")) {
      setupEditor = parseSetupEditor(token.slice("--editor=".length));
    } else if (token === "--client") {
      setupClient = parseClientNameValue(args[i + 1], failSetup);
      i++;
    } else if (token.startsWith("--client=")) {
      setupClient = parseClientNameValue(token.slice("--client=".length), failSetup);
    } else if (token === "--pack") {
      setupPack = parseClientPackValue(args[i + 1], failSetup);
      i++;
    } else if (token.startsWith("--pack=")) {
      setupPack = parseClientPackValue(token.slice("--pack=".length), failSetup);
    } else {
      failSetup(`Unknown option for setup: ${token}. Run 'scale-one-lab-mcp --help' for usage.`);
    }
  }

  if (setupClient) {
    runInstallClientAndExit(setupClient, setupPack, setupDryRun, setupJson);
  }

  if (setupEditor === "resolve") {
    const resolveStatus = inspectResolveEnvironment();
    const payload = {
      schemaVersion: "scale-one-lab-mcp.setup.v1",
      ok: true,
      editor: "resolve",
      dryRun: setupDryRun,
      platform: process.platform,
      ...resolveStatus,
    };
    if (setupJson) {
      process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    } else {
      console.log(`DaVinci Resolve adapter: ${resolveStatus.ready ? "ready" : "needs attention"}`);
      for (const [idx, step] of resolveStatus.nextSteps.entries()) {
        console.log(`  ${idx + 1}. ${step}`);
      }
    }
    process.exit(0);
  }

  if (setupEditor === "capcut") {
    const capcutStatus = inspectCapCutEnvironment();
    const payload = {
      schemaVersion: "scale-one-lab-mcp.setup.v1",
      ok: true,
      editor: "capcut",
      dryRun: setupDryRun,
      platform: process.platform,
      ...capcutStatus,
    };
    if (setupJson) {
      process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    } else {
      console.log(`CapCut draft adapter: ${capcutStatus.ready ? "ready (dry-run default)" : "needs attention"}`);
      for (const [idx, step] of capcutStatus.nextSteps.entries()) {
        console.log(`  ${idx + 1}. ${step}`);
      }
    }
    process.exit(0);
  }

  if (process.platform !== "win32" && process.platform !== "darwin") {
    failSetup(`CEP installation is supported only on Windows and macOS (current platform: ${process.platform}).`);
  }

  let doctorReport = collectLocalDoctor();
  let diagnoseOk = false;
  try {
    runCepConnectorScript({ diagnose: true, stdio: "pipe" });
    diagnoseOk = true;
  } catch {
    diagnoseOk = false;
  }

  const connectorReady = doctorReport.components.some(
    (component) => component.id === "premiere_connector" && component.state === "ready",
  );
  const needsInstall = setupForce || !connectorReady || !diagnoseOk;

  let action: SetupReport["action"];
  let verified = false;

  if (!needsInstall) {
    action = "already_installed";
    verified = true;
  } else if (setupDryRun) {
    action = "would_install";
    verified = connectorReady && diagnoseOk;
  } else {
    try {
      runCepConnectorScript({ diagnose: false, stdio: "pipe" });
    } catch {
      failSetup("CEP setup failed while installing the Premiere Pro connector. Run 'scale-one-lab-mcp --install-cep' for detailed installer output.");
    }
    try {
      runCepConnectorScript({ diagnose: true, stdio: "pipe" });
    } catch {
      failSetup("CEP setup failed during post-install verification. Run 'scale-one-lab-mcp --diagnose-cep' for detailed diagnostics.");
    }
    doctorReport = collectLocalDoctor();
    const verifiedAfterInstall = doctorReport.components.some(
      (component) => component.id === "premiere_connector" && component.state === "ready",
    );
    if (!verifiedAfterInstall) {
      failSetup("CEP setup failed: Premiere Connector manifest was not found after installation.");
    }
    action = setupForce ? "reinstalled" : "installed";
    verified = true;
  }

  const nextSteps = buildSetupNextSteps({
    dryRun: setupDryRun,
    action,
    verified,
    editors: doctorReport.editors,
  });
  const setupReport: SetupReport = {
    schemaVersion: "scale-one-lab-mcp.setup.v1",
    ok: true,
    dryRun: setupDryRun,
    platform: process.platform,
    action,
    verified,
    editors: doctorReport.editors,
    doctor: doctorReport,
    nextSteps,
  };
  if (setupJson) {
    process.stdout.write(`${JSON.stringify(setupReport, null, 2)}\n`);
  } else {
    console.log(renderSetupHuman(setupReport));
  }
  process.exit(0);
}

const cepActions = [
  "--install-cep", "--uninstall-cep", "--diagnose-cep",
  "--install-after-effects-cep", "--uninstall-after-effects-cep", "--diagnose-after-effects-cep",
].filter((flag) => args.includes(flag));
if (cepActions.length > 1) {
  console.error("Use only one CEP action at a time.");
  process.exit(1);
}

if (cepActions.length === 1) {
  const action = cepActions[0];
  const diagnose = action === "--diagnose-cep" || action === "--diagnose-after-effects-cep";
  const afterEffects = action.includes("after-effects");
  const uninstall = action === "--uninstall-cep" || action === "--uninstall-after-effects-cep";
  const hostLabel = afterEffects ? "After Effects" : "Premiere Pro";
  console.log(uninstall
    ? `Removing ${hostLabel} CEP plugin...\n`
    : diagnose ? `Diagnosing ${hostLabel} CEP plugin...\n` : `Installing ${hostLabel} CEP plugin...\n`);
  const isWindows = process.platform === "win32";
  const isMacOS = process.platform === "darwin";
  if (!isWindows && !isMacOS) {
    console.error(
      `CEP installation is supported only on Windows and macOS (current platform: ${process.platform}).`,
    );
    process.exit(1);
  }
  const spec = formatCepScriptInvocation({ uninstall, diagnose, afterEffects, platform: process.platform });
  try {
    runCepConnectorScript({ uninstall, diagnose, afterEffects, stdio: "inherit" });
  } catch {
    const operation = uninstall ? "uninstallation" : diagnose ? "diagnostics" : "installation";
    console.error(`${hostLabel} CEP ${operation} failed. Try running manually:`);
    console.error(
      spec.isWindows
        ? `  powershell -ExecutionPolicy Bypass -File "${spec.scriptPath}"${diagnose ? " -Diagnose" : ""}${afterEffects ? " -ConnectorHost AfterEffects" : ""}`
        : `  bash "${spec.scriptPath}" ${uninstall ? "--user" : diagnose ? "--diagnose" : "--copy"}${afterEffects ? " --after-effects" : ""}`,
    );
    process.exit(1);
  }
  process.exit(0);
}

if (args[0] === "tools") {
  const wantsJson = args.includes("--json");
  const rest = args.slice(1).filter((item) => item !== "--json");
  if (rest.length > 1 || rest.some((item) => item.startsWith("-"))) {
    console.error("Usage: scale-one-lab-mcp tools [tool_name] [--json]");
    process.exit(1);
  }
  const runner = createScopedVomRunner({ tempDir: process.env.PREMIERE_TEMP_DIR });
  const tools = runner.listTools();
  const firstSentence = (text: string) => (text.split(/(?<=\.)\s/)[0] ?? text).trim();
  if (rest[0]) {
    const tool = tools.find((item) => item.name === rest[0]);
    if (!tool) {
      console.error(`Unknown or blocked tool '${rest[0]}'. Run 'scale-one-lab-mcp tools' for the list.`);
      process.exit(1);
    }
    process.stdout.write(`${JSON.stringify({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }, null, 2)}\n`);
    process.exit(0);
  }
  if (wantsJson) {
    process.stdout.write(`${JSON.stringify(tools.map((tool) => ({ name: tool.name, description: firstSentence(tool.description) })), null, 2)}\n`);
  } else {
    console.log(tools.map((tool) => `${tool.name}  ${firstSentence(tool.description)}`).join("\n"));
    console.log("\nInputs for one tool: scale-one-lab-mcp tools <tool_name>");
  }
  process.exit(0);
}

if (args[0] === "call") {
  const toolName = args[1] && !args[1].startsWith("-") ? args[1] : "";
  if (!toolName) {
    console.error("Usage: scale-one-lab-mcp call <tool> [--editor <premiere|resolve|capcut>] [--json <argsJson>]");
    process.exit(1);
  }
  let rawArgsJson = "{}";
  let callEditor: "premiere" | "resolve" | "capcut" = "premiere";
  for (let i = 2; i < args.length; i++) {
    const token = args[i];
    if (token === "--json") {
      const nextVal = args[i + 1];
      if (nextVal === undefined) {
        console.error("--json requires a JSON object argument string.");
        process.exit(1);
      }
      rawArgsJson = nextVal === "-" ? readFileSync(0, "utf8") : nextVal;
      i++;
    } else if (token === "--json-file" || token.startsWith("--json-file=")) {
      // Agents on Windows run commands through PowerShell, which mangles inline JSON
      // quotes. Reading the arguments from a file avoids shell quoting entirely.
      const filePath = token === "--json-file" ? args[i + 1] : token.slice("--json-file=".length);
      if (!filePath) {
        console.error("--json-file requires the path of a .json file.");
        process.exit(1);
      }
      if (token === "--json-file") i++;
      try {
        if (statSync(filePath).size > 1024 * 1024) {
          console.error("--json-file is larger than 1 MB.");
          process.exit(1);
        }
        // Strip a UTF-8 byte-order mark: PowerShell 5.1 writes one by default.
        rawArgsJson = readFileSync(filePath, "utf8").replace(new RegExp(`^${String.fromCharCode(0xfeff)}`), "");
      } catch (error) {
        console.error(`Could not read --json-file: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
      }
    } else if (token.startsWith("--json=")) {
      rawArgsJson = token.slice("--json=".length);
    } else if (token === "--editor") {
      const editorVal = args[i + 1];
      if (editorVal !== "premiere" && editorVal !== "resolve" && editorVal !== "capcut") {
        console.error("Invalid --editor value for call. Expected premiere, resolve, or capcut.");
        process.exit(1);
      }
      callEditor = editorVal;
      i++;
    } else if (token.startsWith("--editor=")) {
      const editorVal = token.slice("--editor=".length);
      if (editorVal !== "premiere" && editorVal !== "resolve" && editorVal !== "capcut") {
        console.error("Invalid --editor value for call. Expected premiere, resolve, or capcut.");
        process.exit(1);
      }
      callEditor = editorVal;
    } else {
      console.error(`Unknown option for call: ${token}`);
      process.exit(1);
    }
  }
  let parsedArgs: unknown;
  try {
    parsedArgs = JSON.parse(rawArgsJson);
  } catch {
    console.error("Invalid JSON provided to --json.");
    process.exit(1);
  }
  if (!parsedArgs || typeof parsedArgs !== "object" || Array.isArray(parsedArgs)) {
    console.error("--json arguments must decode to a JSON object.");
    process.exit(1);
  }
  if (callEditor === "resolve") {
    const receipt = await runResolveTool(toolName, parsedArgs);
    if (!receipt.ok) {
      console.error(JSON.stringify(receipt, null, 2));
      process.exit(1);
    }
    process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`);
    process.exit(0);
  }
  if (callEditor === "capcut") {
    const receipt = await runCapCutTool(toolName, parsedArgs);
    if (!receipt.ok) {
      console.error(JSON.stringify(receipt, null, 2));
      process.exit(1);
    }
    process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`);
    process.exit(0);
  }
  const bridgeOptions = {
    tempDir: process.env.PREMIERE_TEMP_DIR,
    timeoutMs: process.env.PREMIERE_TIMEOUT_MS
      ? parseInt(process.env.PREMIERE_TIMEOUT_MS, 10)
      : undefined,
  };
  const runner = createScopedVomRunner(bridgeOptions);
  const outcome = await runner.call(toolName, parsedArgs, {
    requestId: randomUUID(),
    deviceId: "local-cli",
    transport: "cli-call",
  });
  if (!outcome.ok) {
    console.error(JSON.stringify(outcome, null, 2));
    process.exit(1);
  }
  process.stdout.write(`${JSON.stringify(outcome, null, 2)}\n`);
  process.exit(0);
}

if (args[0] === "devices") {
  const sub = args[1];
  const wantsJson = args.includes("--json");
  if (sub === "list") {
    const extra = args.slice(2).find((item) => item !== "--json");
    if (extra) {
      console.error(`Unknown option for devices list: ${extra}`);
      process.exit(1);
    }
    const devices = listPairedDevices();
    if (wantsJson) {
      process.stdout.write(`${JSON.stringify({ schemaVersion: "scale-one-lab-mcp.devices.v1", devices }, null, 2)}\n`);
    } else {
      console.log(devices.length === 0
        ? "No paired relay devices recorded."
        : devices.map((d) => `${d.deviceId}  ${d.revoked ? "revoked" : "active"}  ${d.relayUrl}`).join("\n"));
    }
    process.exit(0);
  }
  if (sub === "revoke") {
    const deviceId = args[2] && !args[2].startsWith("-") ? args[2] : "";
    if (!deviceId) {
      console.error("Usage: scale-one-lab-mcp devices revoke <deviceId> [--json]");
      process.exit(1);
    }
    const stored = findStoredDevice(deviceId);
    const revoked = revokeLocalDevice(deviceId);
    if (!revoked) {
      console.error(`Device '${deviceId}' was not found in the local device store.`);
      process.exit(1);
    }
    let remoteRevoked = false;
    if (stored?.relayUrl && stored.agentSecret) {
      try {
        const res = await fetch(`${relayHttpBase(stored.relayUrl)}/devices/revoke`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deviceId, agentSecret: stored.agentSecret }),
        });
        remoteRevoked = res.ok;
      } catch {
        remoteRevoked = false;
      }
    }
    const result = { schemaVersion: "scale-one-lab-mcp.devices-revoke.v1", ...revoked, remoteRevoked };
    if (wantsJson) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      console.log(`Revoked device ${deviceId} (remote relay synced: ${remoteRevoked}).`);
    }
    process.exit(0);
  }
  console.error("Usage: scale-one-lab-mcp devices <list|revoke <deviceId>> [--json]");
  process.exit(1);
}

if (args[0] === "connect") {
  const wantsJson = args.includes("--json");
  const dryRun = args.includes("--dry-run");
  const pairMode = args.includes("--pair");
  const showToken = args.includes("--show-token");
  let relayUrlArg: string | undefined;
  let enrollKey: string | undefined = process.env.PREMIERE_RELAY_KEY || undefined;
  const failConnect = (message: string): never => {
    console.error(wantsJson ? JSON.stringify({ ok: false, error: message }) : message);
    process.exit(1);
  };
  for (let i = 1; i < args.length; i++) {
    const token = args[i];
    if (token === "--json" || token === "--dry-run" || token === "--pair" || token === "--show-token") continue;
    if (token === "--relay" || token === "--key") {
      const value = args[i + 1];
      if (!value || value.startsWith("--")) {
        failConnect(token === "--relay" ? "--relay requires your team's relay URL (https://...)." : "--key requires the team enroll key.");
      }
      if (token === "--relay") relayUrlArg = value;
      else enrollKey = value;
      i++;
    } else if (token.startsWith("--relay=")) {
      relayUrlArg = token.slice("--relay=".length);
    } else if (token.startsWith("--key=")) {
      enrollKey = token.slice("--key=".length);
    } else {
      failConnect(`Unknown option for connect: ${token}`);
    }
  }
  // After the first pairing, plain `connect` reuses the remembered relay.
  const rememberedRelay = listPairedDevices().filter((d) => !d.revoked && d.tokenId).at(-1)?.relayUrl;
  const relayInput = relayUrlArg ?? process.env.PREMIERE_RELAY_URL ?? rememberedRelay ?? "";
  if (!relayInput) {
    failConnect("First time? Run: scale-one-lab-mcp connect --relay https://<your-team-relay> (ask your admin for the URL).");
  }
  const validatedRelayUrl = (() => {
    try {
      return validateRelayWebSocketUrl(
        relayInput.replace(/^https:/i, "wss:").replace(/^http:/i, "ws:"),
      );
    } catch (error) {
      return failConnect(error instanceof Error ? error.message : String(error));
    }
  })();

  const mcpUrl = relayMcpUrl(validatedRelayUrl);
  const activeOnRelay = listPairedDevices()
    .filter((d) => !d.revoked && d.tokenId && d.relayUrl === validatedRelayUrl)
    .map((d) => findStoredDevice(d.deviceId))
    .filter((d): d is NonNullable<typeof d> => d !== null);
  const existingRecord = activeOnRelay.at(-1) ?? null;

  const printGrokSetup = (token: string | undefined, expiresAt: string | undefined) => {
    if (wantsJson) {
      process.stdout.write(`${JSON.stringify({ event: "grok_setup", mcpUrl, token, expiresAt })}\n`);
      return;
    }
    console.log([
      "",
      "Paired. Add this MCP server to your Grok bot (or any cloud AI that takes a remote MCP URL):",
      "",
      `  Server URL : ${mcpUrl}`,
      `  Token      : ${token ?? "(not stored on this PC; run connect --pair for a new one)"}`,
      "  Header     : Authorization: Bearer <Token>",
      "  Label      : premiere",
      "",
      `Token expires ${expiresAt ?? "in 90 days"}. Treat it like a password.`,
      "Show it again: scale-one-lab-mcp connect --show-token",
      "",
    ].join("\n"));
    if (grokInstall) saveGrokInstructions();
  };

  const saveGrokInstructions = () => {
    const instructionsPath = path.join(os.homedir(), "scale-one-lab-grok-instructions.txt");
    try {
      writeFileSync(instructionsPath, `${GROK_BOT_INSTRUCTIONS}\n`, { encoding: "utf8" });
      console.log(`Grok bot instructions saved to ${instructionsPath}`);
      console.log("Paste that file's text into the Grok bot's instructions, then ask it: \"check my Premiere connection\".");
      console.log("");
    } catch (error) {
      console.error(`Could not save the Grok instructions (${error instanceof Error ? error.message : String(error)}). They are in docs/grok-bot.md.`);
    }
  };

  if (showToken) {
    if (!existingRecord) failConnect("This PC is not paired with that relay yet. Run: scale-one-lab-mcp connect --pair");
    printGrokSetup(existingRecord!.grokToken, existingRecord!.expiresAt);
    process.exit(0);
  }

  const needsPair = pairMode || !existingRecord;
  if (grokInstall && !needsPair && !dryRun && !wantsJson) {
    // Already paired: show the stored URL + token again before reconnecting.
    printGrokSetup(existingRecord!.grokToken, existingRecord!.expiresAt);
  }
  const deviceId = needsPair ? newDeviceId() : existingRecord!.deviceId;
  const agentSecret = needsPair ? newAgentSecret() : existingRecord!.agentSecret;

  if (dryRun) {
    const runner = createScopedVomRunner({ tempDir: process.env.PREMIERE_TEMP_DIR });
    const preview = {
      schemaVersion: "scale-one-lab-mcp.connect.v1",
      ok: true,
      dryRun: true,
      deviceId,
      relayUrl: validatedRelayUrl,
      mcpUrl,
      pairMode: needsPair,
      allowedTools: [...runner.allowedTools].sort(),
    };
    if (wantsJson) {
      process.stdout.write(`${JSON.stringify(preview, null, 2)}\n`);
    } else {
      console.log(`Ready to dial ${validatedRelayUrl} (${needsPair ? "will pair" : "already paired"}, ${runner.allowedTools.size} VOM tools).`);
    }
    process.exit(0);
  }

  const runner = createScopedVomRunner({
    tempDir: process.env.PREMIERE_TEMP_DIR,
    timeoutMs: process.env.PREMIERE_TIMEOUT_MS ? parseInt(process.env.PREMIERE_TIMEOUT_MS, 10) : undefined,
  });
  let exitCode = 0;
  const session = new RelayAgentSession({
    relayUrl: validatedRelayUrl,
    deviceId,
    agentSecret,
    pairMode: needsPair,
    enrollKey,
    executor: runner,
    onPaired: (info) => {
      // Save only after the relay confirmed, so a failed pairing leaves nothing half-done.
      savePairedDevice({
        deviceId,
        relayUrl: validatedRelayUrl,
        agentSecret,
        tokenId: info.tokenId,
        grokToken: info.token,
        createdAt: new Date().toISOString(),
        expiresAt: info.expiresAt,
      });
      printGrokSetup(info.token, info.expiresAt);
      // A fresh pairing retires this PC's older devices on the same relay (old tokens stop working).
      for (const old of activeOnRelay) {
        revokeLocalDevice(old.deviceId);
        void fetch(`${relayHttpBase(validatedRelayUrl)}/devices/revoke`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deviceId: old.deviceId, agentSecret: old.agentSecret }),
        }).catch(() => undefined);
      }
    },
    onStatus: (status) => {
      if (wantsJson) {
        process.stdout.write(`${JSON.stringify({ event: "status", status })}\n`);
        return;
      }
      if (status === "connected") {
        console.log("Connected. Your AI can now edit in Premiere Pro. Keep this window open (Ctrl+C to stop).");
      } else if (status === "unauthorized" || status === "revoked" || status === "already-paired") {
        exitCode = 1;
        console.error(`Relay refused this PC (${status}). Pair again: scale-one-lab-mcp connect --pair`);
      } else if (status === "forbidden" || status === "pairing-failed" || status === "rejected") {
        exitCode = 1;
        console.error(`Relay refused pairing (${status}). Check the relay URL, and the --key if your team uses one.`);
      } else {
        debugLog(`Relay status: ${status}`);
      }
    },
    onError: (err) => {
      debugLog(err.message);
      if (err.message.startsWith("Pairing failed")) console.error(err.message);
    },
  });
  await new Promise<void>((resolve) => {
    const shutdown = () => {
      session.stop();
      resolve();
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
    const watchdog = setInterval(() => {
      if (exitCode !== 0) {
        clearInterval(watchdog);
        shutdown();
      }
    }, 200);
    session.start();
  });
  process.exit(exitCode);
}

if (args.length > 0) {
  const message = `Unknown command or option: ${args.join(" ")}. Run 'scale-one-lab-mcp --help' for usage.`;
  console.error(args.includes("--json") ? JSON.stringify({ ok: false, error: message }) : message);
  process.exit(1);
}

async function main() {
  process.env.PREMIERE_MCP_TRANSPORT = "stdio";
  const protocolMode = readMcpProtocolMode();
  const bridgeMode = resolvePremiereBridgeMode();
  const telemetry = getTelemetry();
  const bridgeOptions = {
    tempDir: process.env.PREMIERE_TEMP_DIR,
    timeoutMs: process.env.PREMIERE_TIMEOUT_MS
      ? parseInt(process.env.PREMIERE_TIMEOUT_MS, 10)
      : undefined,
  };

  const tempDir = getTempDir(bridgeOptions);
  debugLog("Starting MCP server...");
  debugLog(`Temp directory: ${tempDir}`);

  // Clean up any stale files from previous sessions. A rejected bridge directory
  // is a local configuration problem: name the rejection on stderr (the generic
  // fatal handler would only print "Error") and still exit without using it.
  try {
    cleanupTempDir(bridgeOptions);
  } catch (error) {
    console.error(
      "[scale-one-lab-mcp] Bridge directory check failed; refusing to start:",
      error instanceof Error ? error.message : String(error),
    );
    process.exit(1);
  }

  let uxpBridge: UxpWebSocketBridge | undefined;
  let lazyUxp: LazyUxpStart | undefined;
  const uxpToken = readEnvValue(process.env.PREMIERE_UXP_TOKEN);
  if (uxpToken && bridgeMode !== "cep") {
    const bridge = new UxpWebSocketBridge({
      token: uxpToken,
      port: process.env.PREMIERE_UXP_PORT
        ? parseInt(process.env.PREMIERE_UXP_PORT, 10)
        : undefined,
    });
    // The tools register against the bridge now; the loopback port binds on the
    // first real request so Claude Desktop's discover-only probe never holds it.
    uxpBridge = bridge;
    lazyUxp = createLazyUxpStart({
      start: () => bridge.start(),
      isPortInUse: isLoopbackPortInUse,
      onStarted: () => {
        const address = bridge.address();
        debugLog(`UXP bridge listening on ws://${address.host}:${address.port}${address.path}`);
      },
      onBusy: () => console.error(
        "[scale-one-lab-mcp] UXP loopback port is busy; the first UXP tool call in this process asks the other server to hand the panel over. The bind is also retried until the port frees up.",
      ),
      onError: (error) => console.error("[scale-one-lab-mcp] UXP bridge failed to start:", telemetryErrorType(error)),
    });
  }

  // An unknown PREMIERE_MCP_TOOL_LIST name is a configuration mistake. Report it
  // once on stderr and exit instead of surfacing it as a JSON-RPC error on the
  // first request, where clients tend to hide the message.
  try {
    resolveToolSelection(bridgeOptions, { uxpBridge });
  } catch (error) {
    console.error(`[scale-one-lab-mcp] ${error instanceof Error ? error.message : String(error)}`);
    if (uxpBridge) await uxpBridge.stop();
    process.exit(1);
  }

  const serverHandle = protocolMode === "legacy"
    ? await (async () => {
      const server = createServer(bridgeOptions, { uxpBridge, telemetry, bridgeMode });
      const transport = new StdioServerTransport();
      await server.connect(transport);
      debugLog("Server connected in legacy MCP mode");
      return {
        close: async () => {
          await server.close();
          await transport.close();
        },
      };
    })()
    : serveStdio(
      () => createServer(bridgeOptions, { uxpBridge, telemetry, bridgeMode }),
      {
        onerror: (error) => console.error("[scale-one-lab-mcp] MCP stdio error:", telemetryErrorType(error)),
      },
    );
  if (protocolMode === "auto") debugLog("Server connected and ready");
  // Attached after the transport so the SDK reader owns the stream first.
  if (lazyUxp) process.stdin.on("data", lazyUxp.observe);

  const shutdown = async () => {
    lazyUxp?.stop();
    if (uxpBridge) await uxpBridge.stop();
    await serverHandle.close();
    await telemetry.shutdown();
  };
  process.once("SIGINT", () => void shutdown().finally(() => process.exit(0)));
  process.once("SIGTERM", () => void shutdown().finally(() => process.exit(0)));
  // A client that closes stdin is gone; do not linger and hold the UXP port.
  process.stdin.once("end", () => void shutdown().finally(() => process.exit(0)));
}

main().catch((err) => {
  const summary = err instanceof Error && [
    "PREMIERE_MCP_PROTOCOL_MODE must be either auto or legacy.",
    "PREMIERE_BRIDGE_MODE must be either auto or cep.",
  ].includes(err.message) ? err.message : telemetryErrorType(err);
  console.error("[scale-one-lab-mcp] Fatal error:", summary);
  process.exit(1);
});

