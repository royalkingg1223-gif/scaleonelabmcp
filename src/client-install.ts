import { randomBytes } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

export const INSTALLABLE_CLIENTS = ["opencode", "claude", "codex", "antigravity"] as const;
export type InstallableClient = typeof INSTALLABLE_CLIENTS[number];

/** Short names people type for a client (`agy` is the Antigravity CLI). */
export const CLIENT_ALIASES: Readonly<Record<string, InstallableClient>> = { agy: "antigravity" };

export function normalizeClientName(value: string | undefined): InstallableClient | undefined {
  if (!value) return undefined;
  const lower = value.toLowerCase();
  if ((INSTALLABLE_CLIENTS as readonly string[]).includes(lower)) return lower as InstallableClient;
  return CLIENT_ALIASES[lower];
}

export const NPM_PACKAGE_NAME = "scaleonelabmcp";
/** Antigravity plugin and server names. Tools load as mcp_<plugin>_<server>_<tool>, capped at 64 characters. */
export const ANTIGRAVITY_PLUGIN_NAME = "scale-one-lab";
export const ANTIGRAVITY_SERVER_NAME = "premiere";

export const CLIENT_TOOL_PACKS = ["vom", "essential", "full"] as const;
export type ClientToolPack = typeof CLIENT_TOOL_PACKS[number];

export interface ClientInstallOptions {
  client: InstallableClient;
  repoRoot: string;
  nodeExecutable: string;
  serverEntrypoint: string;
  homeDir?: string;
  platform?: NodeJS.Platform;
  toolPack?: ClientToolPack;
  premiereTempDir?: string;
  dryRun?: boolean;
  /** Package version, used to pin `npx scaleonelabmcp@<version>` when running from a temporary npx copy. */
  packageVersion?: string;
}

export interface ServerLaunch {
  command: string;
  args: string[];
  /** local: this installed copy's node + entrypoint. npx: a pinned npm version (the npx cache is temporary). */
  via: "local" | "npx";
}

export interface ClientInstallResult {
  schemaVersion: "scale-one-lab-mcp.client-install.v1";
  ok: true;
  client: InstallableClient;
  dryRun: boolean;
  toolPack: ClientToolPack;
  configPath: string;
  skillsDir: string;
  commandsDir?: string;
  installedSkills: string[];
  installedCommands: string[];
  repairedConfigIssues: string[];
  warnings: string[];
  launch: ServerLaunch;
  nextSteps: string[];
}

function assertSafeLocalPaths(
  nodeExecutable: string,
  serverEntrypoint: string,
  platform: NodeJS.Platform,
): void {
  const paths = platform === "win32" ? path.win32 : path.posix;
  for (const value of [nodeExecutable, serverEntrypoint]) {
    if (!paths.isAbsolute(value) || /[\u0000-\u001f\u007f]/u.test(value) || value.includes("${")) {
      throw new Error(
        "Client installation requires absolute paths without control characters or client variable expressions.",
      );
    }
  }
}

const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/** npx unpacks packages into a cache folder named _npx that npm may clear at any time. */
export function isEphemeralNpxEntrypoint(serverEntrypoint: string): boolean {
  return /[\\/]_npx[\\/]/.test(serverEntrypoint);
}

function readPackageVersion(repoRoot: string): string | undefined {
  try {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8")) as { version?: unknown };
    return typeof pkg.version === "string" ? pkg.version : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Decide how an agent should start the server. A global install or a git checkout
 * runs this copy directly. A temporary npx copy would vanish, so the agent gets a
 * pinned `npx -y scaleonelabmcp@<version>` instead. Windows runs npx through
 * `cmd /c` because npx is a .cmd shim that several agents cannot spawn directly.
 */
export function resolveServerLaunch(
  nodeExecutable: string,
  serverEntrypoint: string,
  platform: NodeJS.Platform,
  packageVersion: string | undefined,
): ServerLaunch {
  if (isEphemeralNpxEntrypoint(serverEntrypoint)) {
    if (!packageVersion || !SEMVER_PATTERN.test(packageVersion)) {
      throw new Error(
        `Running from a temporary npx copy with an unknown version. Install once with 'npm install -g ${NPM_PACKAGE_NAME}', then rerun.`,
      );
    }
    const spec = `${NPM_PACKAGE_NAME}@${packageVersion}`;
    return platform === "win32"
      ? { command: "cmd", args: ["/c", "npx", "-y", spec], via: "npx" }
      : { command: "npx", args: ["-y", spec], via: "npx" };
  }
  assertSafeLocalPaths(nodeExecutable, serverEntrypoint, platform);
  return { command: nodeExecutable, args: [serverEntrypoint], via: "local" };
}

/**
 * Strip JSONC comments/trailing commas and repair accidental raw line wraps inside
 * quoted strings (seen when paths are line-wrapped inside `opencode.jsonc`).
 */
export function parseRelaxedJsonc(raw: string): { data: Record<string, unknown>; issues: string[] } {
  const issues: string[] = [];
  let out = "";
  let inString = false;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const next = raw[i + 1];

    if (inLineComment) {
      if (ch === "\n") {
        inLineComment = false;
        out += ch;
      }
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        out += ch;
        escaped = true;
        continue;
      }
      if (ch === "\"") {
        inString = false;
        out += ch;
        continue;
      }
      if (ch === "\r" || ch === "\n") {
        issues.push("repaired line-wrapped string literal in config");
        out = out.replace(/[ \t]+$/, "");
        while (i + 1 < raw.length && (raw[i + 1] === "\r" || raw[i + 1] === "\n" || raw[i + 1] === " " || raw[i + 1] === "\t")) {
          i++;
        }
        continue;
      }
      out += ch;
      continue;
    }

    if (ch === "/" && next === "/") {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === "\"") {
      inString = true;
    }
    out += ch;
  }

  // Remove trailing commas outside strings cleanly
  const withoutTrailingCommas = out.replace(/,\s*([}\]])/g, "$1");
  const parsed = JSON.parse(withoutTrailingCommas || "{}") as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Existing JSON/JSONC client config must have a top-level object.");
  }
  return { data: parsed as Record<string, unknown>, issues };
}

/**
 * Agent configs (~/.claude.json, ~/.codex/config.toml, opencode.json) can hold
 * other servers' tokens. Write them owner-only (0600) and never widen an existing
 * file's permissions. The temp file has a random name and is created exclusively,
 * so a pre-planted file or symlink makes the write fail instead of being followed.
 */
function writeFileAtomicWithBackup(targetPath: string, content: string, backup = true): void {
  mkdirSync(path.dirname(targetPath), { recursive: true, mode: 0o700 });
  const ownerOnly = 0o600;
  if (backup && existsSync(targetPath)) {
    const backupPath = `${targetPath}.bak`;
    copyFileSync(targetPath, backupPath);
    chmodSync(backupPath, ownerOnly);
  }
  const tmpPath = `${targetPath}.tmp-${process.pid}-${randomBytes(8).toString("hex")}`;
  writeFileSync(tmpPath, content, { encoding: "utf8", mode: ownerOnly, flag: "wx" });
  renameSync(tmpPath, targetPath);
}

function copyDirectoryFiles(srcDir: string, destDir: string, dryRun: boolean): string[] {
  if (!existsSync(srcDir)) return [];
  const copied: string[] = [];
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copied.push(...copyDirectoryFiles(srcPath, destPath, dryRun));
    } else if (entry.isFile()) {
      if (!dryRun) {
        mkdirSync(path.dirname(destPath), { recursive: true });
        copyFileSync(srcPath, destPath);
      }
      copied.push(entry.name);
    }
  }
  return copied;
}

function installNamedSkills(
  skillSources: Array<{ name: string; dir: string }>,
  destSkillsDir: string,
  dryRun: boolean,
): string[] {
  const installed: string[] = [];
  for (const source of skillSources) {
    if (!existsSync(path.join(source.dir, "SKILL.md"))) continue;
    copyDirectoryFiles(source.dir, path.join(destSkillsDir, source.name), dryRun);
    installed.push(source.name);
  }
  return installed;
}

function collectSkillSources(repoRoot: string, client: InstallableClient): Array<{ name: string; dir: string }> {
  const vomBase = client === "claude"
    ? path.join(repoRoot, "claude-plugins", "vom-commands", "skills")
    : path.join(repoRoot, "plugins", "vom-commands", "skills");
  const editBase = client === "claude"
    ? path.join(repoRoot, "claude-plugins", "premiere-pro", "skills", "edit-premiere-project")
    : path.join(repoRoot, "plugins", "premiere-pro", "skills", "edit-premiere-project");

  const sources: Array<{ name: string; dir: string }> = [];
  if (existsSync(vomBase)) {
    for (const entry of readdirSync(vomBase, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isDirectory()) {
        sources.push({ name: entry.name, dir: path.join(vomBase, entry.name) });
      }
    }
  }
  if (existsSync(editBase)) {
    sources.push({ name: "edit-premiere-project", dir: editBase });
  }
  return sources;
}

function resolveClientBridgeEnv(
  toolPack: ClientToolPack,
  explicitTempDir?: string,
): Record<string, string> {
  const env: Record<string, string> = { PREMIERE_MCP_TOOL_PACKS: toolPack };
  const configured = (explicitTempDir ?? process.env.PREMIERE_TEMP_DIR)?.trim();
  if (configured) {
    env.PREMIERE_TEMP_DIR = configured;
    return env;
  }
  const defaultBridgeDir = path.join(os.tmpdir(), "premiere-mcp-bridge");
  try {
    if (existsSync(defaultBridgeDir) && lstatSync(defaultBridgeDir).isSymbolicLink()) {
      const resolved = realpathSync(defaultBridgeDir);
      if (resolved && resolved !== defaultBridgeDir) {
        env.PREMIERE_TEMP_DIR = resolved;
      }
    }
  } catch {
    // Keep default omission if default bridge dir cannot be inspected
  }
  return env;
}

function upsertCodexToml(
  existingToml: string,
  launch: ServerLaunch,
  clientEnv: Record<string, string>,
): string {
  const stripped = existingToml
    .replace(/^\[mcp_servers\.scale-one-lab-mcp(?:\.env)?\][\s\S]*?(?=^\[|\Z)/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
  const envLines = Object.entries(clientEnv).map(([k, v]) => `${k} = ${JSON.stringify(v)}`);
  const block = [
    "[mcp_servers.scale-one-lab-mcp]",
    `command = ${JSON.stringify(launch.command)}`,
    `args = ${JSON.stringify(launch.args)}`,
    "",
    "[mcp_servers.scale-one-lab-mcp.env]",
    ...envLines,
    "",
  ].join("\n");
  return stripped ? `${stripped}\n\n${block}` : block;
}

export function installClientBundle(options: ClientInstallOptions): ClientInstallResult {
  const platform = options.platform ?? process.platform;
  const homeDir = options.homeDir ?? os.homedir();
  const toolPack = options.toolPack ?? "vom";
  const dryRun = Boolean(options.dryRun);
  const clientEnv = resolveClientBridgeEnv(toolPack, options.premiereTempDir);

  if (!INSTALLABLE_CLIENTS.includes(options.client)) {
    throw new Error(`Unsupported client '${String(options.client)}'. Expected one of: ${INSTALLABLE_CLIENTS.join(", ")}.`);
  }
  if (!CLIENT_TOOL_PACKS.includes(toolPack)) {
    throw new Error(`Unsupported tool pack '${String(toolPack)}'. Expected one of: ${CLIENT_TOOL_PACKS.join(", ")}.`);
  }
  const launch = resolveServerLaunch(
    options.nodeExecutable,
    options.serverEntrypoint,
    platform,
    options.packageVersion ?? readPackageVersion(options.repoRoot),
  );

  const skillSources = collectSkillSources(options.repoRoot, options.client);
  const repairedConfigIssues: string[] = [];
  const warnings: string[] = [];

  if (options.client === "opencode") {
    const configDir = path.join(homeDir, ".config", "opencode");
    const jsoncPath = path.join(configDir, "opencode.jsonc");
    const jsonPath = path.join(configDir, "opencode.json");
    const configPath = existsSync(jsoncPath) ? jsoncPath : existsSync(jsonPath) ? jsonPath : jsoncPath;
    const skillsDir = path.join(configDir, "skills");
    const commandsDir = path.join(configDir, "commands");

    let configObj: Record<string, unknown> = { $schema: "https://opencode.ai/config.json" };
    if (existsSync(configPath)) {
      const parsed = parseRelaxedJsonc(readFileSync(configPath, "utf8"));
      configObj = parsed.data;
      repairedConfigIssues.push(...parsed.issues);
      if (!configObj.$schema) configObj.$schema = "https://opencode.ai/config.json";
    }

    if (Array.isArray(configObj.plugins) && configObj.plugin === undefined) {
      configObj.plugin = configObj.plugins;
      delete configObj.plugins;
      repairedConfigIssues.push("migrated 'plugins' key to OpenCode 'plugin'");
    }

    const existingMcp = (configObj.mcp && typeof configObj.mcp === "object" && !Array.isArray(configObj.mcp))
      ? { ...(configObj.mcp as Record<string, unknown>) }
      : {};

    // Remove stale/broken worktree duplicate if present so only one Premiere MCP runs
    const existingPremiere = existingMcp["premiere-pro"];
    if (existingPremiere && typeof existingPremiere === "object" && !Array.isArray(existingPremiere)) {
      const cmdStr = JSON.stringify((existingPremiere as Record<string, unknown>).command ?? []);
      if (cmdStr.includes("scaleonelab_mcp") || cmdStr.includes("scale-one-lab-mcp")) {
        delete existingMcp["premiere-pro"];
        repairedConfigIssues.push("replaced stale 'premiere-pro' MCP entry with 'scale-one-lab-mcp'");
      }
    }

    // OpenCode 2 documents servers under mcp.servers (no 'enabled' key) and still
    // reads the older flat mcp.<name> shape. Follow whichever the file already uses.
    const v2Servers = existingMcp.servers;
    if (v2Servers && typeof v2Servers === "object" && !Array.isArray(v2Servers)) {
      existingMcp.servers = {
        ...(v2Servers as Record<string, unknown>),
        "scale-one-lab-mcp": {
          type: "local",
          command: [launch.command, ...launch.args],
          environment: clientEnv,
        },
      };
    } else {
      existingMcp["scale-one-lab-mcp"] = {
        type: "local",
        command: [launch.command, ...launch.args],
        environment: clientEnv,
        enabled: true,
      };
    }
    configObj.mcp = existingMcp;

    if (!dryRun) {
      writeFileAtomicWithBackup(configPath, `${JSON.stringify(configObj, null, 2)}\n`);
    }

    const installedSkills = installNamedSkills(skillSources, skillsDir, dryRun);
    const repoCommandsDir = path.join(options.repoRoot, ".opencode", "commands");
    const installedCommands: string[] = [];
    if (existsSync(repoCommandsDir)) {
      for (const file of readdirSync(repoCommandsDir).sort()) {
        if (!file.endsWith(".md")) continue;
        if (!dryRun) {
          mkdirSync(commandsDir, { recursive: true });
          copyFileSync(path.join(repoCommandsDir, file), path.join(commandsDir, file));
        }
        installedCommands.push(file.replace(/\.md$/, ""));
      }
    }

    return {
      schemaVersion: "scale-one-lab-mcp.client-install.v1",
      ok: true,
      client: "opencode",
      dryRun,
      toolPack,
      configPath,
      skillsDir,
      commandsDir,
      installedSkills,
      installedCommands,
      repairedConfigIssues: [...new Set(repairedConfigIssues)],
      warnings,
      launch,
      nextSteps: [
        "Open Adobe Premiere Pro and Window > Extensions > Scale One Lab MCP.",
        "Run 'opencode mcp list' to confirm 'scale-one-lab-mcp' is connected.",
        "Inside OpenCode type '/vom-short' or '/vom-captions' to preview before applying edits.",
      ],
    };
  }

  if (options.client === "claude") {
    const configPath = path.join(homeDir, ".claude.json");
    const skillsDir = path.join(homeDir, ".claude", "skills");

    let configObj: Record<string, unknown> = {};
    if (existsSync(configPath)) {
      const parsed = JSON.parse(readFileSync(configPath, "utf8") || "{}") as Record<string, unknown>;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`Expected JSON object in ${configPath}.`);
      }
      configObj = parsed;
    }

    const existingServers = (configObj.mcpServers && typeof configObj.mcpServers === "object" && !Array.isArray(configObj.mcpServers))
      ? { ...(configObj.mcpServers as Record<string, unknown>) }
      : {};
    existingServers["scale-one-lab-mcp"] = {
      command: launch.command,
      args: launch.args,
      env: clientEnv,
    };
    configObj.mcpServers = existingServers;

    if (!dryRun) {
      writeFileAtomicWithBackup(configPath, `${JSON.stringify(configObj, null, 2)}\n`);
    }
    const installedSkills = installNamedSkills(skillSources, skillsDir, dryRun);
    return {
      schemaVersion: "scale-one-lab-mcp.client-install.v1",
      ok: true,
      client: "claude",
      dryRun,
      toolPack,
      configPath,
      skillsDir,
      installedSkills,
      installedCommands: [],
      repairedConfigIssues,
      warnings,
      launch,
      nextSteps: [
        "Open Adobe Premiere Pro and Window > Extensions > Scale One Lab MCP.",
        "Run 'claude mcp list' (or 'claude plugin marketplace add <repo>' then install 'vom-commands@scale-one-lab-mcp').",
        "Ask Claude: 'Run vom-short preview on the active sequence.'",
      ],
    };
  }

  if (options.client === "antigravity") {
    return installAntigravityPlugin(options, homeDir, dryRun, toolPack, clientEnv, launch, skillSources, warnings);
  }

  // Codex
  const codexDir = path.join(homeDir, ".codex");
  const configPath = path.join(codexDir, "config.toml");
  const skillsDir = path.join(codexDir, "skills");
  const existingToml = existsSync(configPath) ? readFileSync(configPath, "utf8") : "";
  const updatedToml = upsertCodexToml(existingToml, launch, clientEnv);
  if (!dryRun) {
    writeFileAtomicWithBackup(configPath, updatedToml);
  }
  const installedSkills = installNamedSkills(skillSources, skillsDir, dryRun);
  return {
    schemaVersion: "scale-one-lab-mcp.client-install.v1",
    ok: true,
    client: "codex",
    dryRun,
    toolPack,
    configPath,
    skillsDir,
    installedSkills,
    installedCommands: [],
    repairedConfigIssues,
    warnings,
    launch,
    nextSteps: [
      "Open Adobe Premiere Pro and Window > Extensions > Scale One Lab MCP.",
      "Restart Codex so it picks up ~/.codex/config.toml and ~/.codex/skills.",
      "Ask Codex: 'Run vom-short preview on the active sequence.'",
    ],
  };
}

function readJsonObject(filePath: string): Record<string, unknown> | undefined {
  if (!existsSync(filePath)) return undefined;
  try {
    const parsed = parseRelaxedJsonc(readFileSync(filePath, "utf8")).data;
    return parsed;
  } catch {
    return undefined;
  }
}

/**
 * Antigravity (IDE and agy CLI) loads a plugin folder from ~/.gemini/config/plugins/<name>/:
 * plugin.json, mcp_config.json, skills/<name>/SKILL.md and rules/AGENTS.md. Writing that
 * folder gives the MCP server, the VOM skills (as /vom-* commands) and the safety rules in
 * one step, and `agy plugin uninstall scale-one-lab` removes all of it again.
 */
function installAntigravityPlugin(
  options: ClientInstallOptions,
  homeDir: string,
  dryRun: boolean,
  toolPack: ClientToolPack,
  clientEnv: Record<string, string>,
  launch: ServerLaunch,
  skillSources: Array<{ name: string; dir: string }>,
  warnings: string[],
): ClientInstallResult {
  const configRoot = path.join(homeDir, ".gemini", "config");
  const pluginDir = path.join(configRoot, "plugins", ANTIGRAVITY_PLUGIN_NAME);
  const sourcePlugin = path.join(options.repoRoot, "plugins", "vom-commands");
  const manifestSource = path.join(sourcePlugin, ".antigravity-plugin", "plugin.json");
  const manifest = readJsonObject(manifestSource);
  if (!manifest) {
    throw new Error(`Antigravity plugin manifest is missing from this copy (${manifestSource}).`);
  }
  const version = options.packageVersion ?? readPackageVersion(options.repoRoot);
  if (version) manifest.version = version;
  manifest.name = ANTIGRAVITY_PLUGIN_NAME;

  const mcpConfigPath = path.join(pluginDir, "mcp_config.json");
  const mcpConfig = {
    mcpServers: {
      [ANTIGRAVITY_SERVER_NAME]: { command: launch.command, args: launch.args, env: clientEnv },
    },
  };

  // A server added by hand to the global config would load the same tools twice.
  const globalMcp = readJsonObject(path.join(configRoot, "mcp_config.json"));
  const globalServers = globalMcp?.mcpServers;
  if (globalServers && typeof globalServers === "object" && !Array.isArray(globalServers)) {
    for (const [name, entry] of Object.entries(globalServers as Record<string, unknown>)) {
      if (/premiere-pro-mcp|scaleonelab|scale-one-lab/i.test(JSON.stringify(entry ?? ""))) {
        warnings.push(
          `~/.gemini/config/mcp_config.json also starts a Premiere server ('${name}'). Remove it so tools are not listed twice: agy mcp remove ${name}`,
        );
      }
    }
  }

  if (!dryRun) {
    mkdirSync(pluginDir, { recursive: true, mode: 0o700 });
    writeFileAtomicWithBackup(path.join(pluginDir, "plugin.json"), `${JSON.stringify(manifest, null, 2)}\n`, false);
    writeFileAtomicWithBackup(mcpConfigPath, `${JSON.stringify(mcpConfig, null, 2)}\n`, false);
  }
  copyDirectoryFiles(path.join(sourcePlugin, "rules"), path.join(pluginDir, "rules"), dryRun);
  copyDirectoryFiles(path.join(sourcePlugin, "assets"), path.join(pluginDir, "assets"), dryRun);
  const installedSkills = installNamedSkills(skillSources, path.join(pluginDir, "skills"), dryRun);

  return {
    schemaVersion: "scale-one-lab-mcp.client-install.v1",
    ok: true,
    client: "antigravity",
    dryRun,
    toolPack,
    configPath: mcpConfigPath,
    skillsDir: path.join(pluginDir, "skills"),
    installedSkills,
    installedCommands: [],
    repairedConfigIssues: [],
    warnings,
    launch,
    nextSteps: [
      "Open Adobe Premiere Pro and Window > Extensions > Scale One Lab MCP.",
      `Restart Antigravity, or run 'agy plugin list' to confirm '${ANTIGRAVITY_PLUGIN_NAME}' is enabled.`,
      "In agy type '/vom-short' (or ask: 'check my Premiere connection') and approve the preview before edits.",
    ],
  };
}
