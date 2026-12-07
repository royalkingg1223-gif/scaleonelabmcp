import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  installClientBundle,
  isEphemeralNpxEntrypoint,
  normalizeClientName,
  parseRelaxedJsonc,
  resolveServerLaunch,
} from "../src/client-install.js";

const repoRoot = process.cwd();
const tempHomes: string[] = [];

function makeTempHome(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "sol-client-install-"));
  tempHomes.push(dir);
  return dir;
}

afterEach(() => {
  while (tempHomes.length > 0) {
    const dir = tempHomes.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("cross-client bundle installer", () => {
  it("repairs line-wrapped OpenCode JSONC paths, migrates plugins key, and installs skills + commands", () => {
    const home = makeTempHome();
    const openCodeDir = path.join(home, ".config", "opencode");
    mkdirSync(openCodeDir, { recursive: true });
    writeFileSync(
      path.join(openCodeDir, "opencode.jsonc"),
      [
        "{",
        "  // comment preserved before repair",
        '  "$schema": "https://opencode.ai/config.json",',
        '  "plugins": ["superpowers@git+https://github.com/obra/superpowers.git"],',
        '  "mcp": {',
        '    "premiere-pro": {',
        '      "type": "local",',
        '      "command": [',
        '        "C:\\\\Program Files\\\\nodejs\\\\node.exe",',
        '        "C:\\\\Users\\\\saish\\\\OneDrive\\\\Desktop\\\\scaleonelab\\\\scaleonelab_mcp\\\\.worktrees\\\\feat-editor-bridge\\\\dist\\\\ind   ',
        '            ex.js"',
        "      ]",
        "    }",
        "  }",
        "}",
      ].join("\n"),
      "utf8",
    );

    const dry = installClientBundle({
      client: "opencode",
      repoRoot,
      homeDir: home,
      nodeExecutable: "C:\\Program Files\\nodejs\\node.exe",
      serverEntrypoint: "C:\\repo\\dist\\index.js",
      platform: "win32",
      dryRun: true,
    });
    expect(dry.dryRun).toBe(true);
    expect(dry.installedSkills.length).toBeGreaterThanOrEqual(7);
    expect(dry.installedCommands).toHaveLength(6);
    expect(existsSync(path.join(openCodeDir, "commands", "vom-short.md"))).toBe(false);

    const applied = installClientBundle({
      client: "opencode",
      repoRoot,
      homeDir: home,
      nodeExecutable: "C:\\Program Files\\nodejs\\node.exe",
      serverEntrypoint: "C:\\repo\\dist\\index.js",
      platform: "win32",
      premiereTempDir: "C:\\Users\\editor\\.ppro-mcp-bridge",
    });
    expect(applied.ok).toBe(true);
    expect(applied.repairedConfigIssues).toEqual(
      expect.arrayContaining([
        "repaired line-wrapped string literal in config",
        "migrated 'plugins' key to OpenCode 'plugin'",
        "replaced stale 'premiere-pro' MCP entry with 'scale-one-lab-mcp'",
      ]),
    );
    const updated = JSON.parse(readFileSync(path.join(openCodeDir, "opencode.jsonc"), "utf8"));
    expect(updated.plugin).toEqual(["superpowers@git+https://github.com/obra/superpowers.git"]);
    expect(updated.plugins).toBeUndefined();
    expect(updated.mcp["premiere-pro"]).toBeUndefined();
    expect(updated.mcp["scale-one-lab-mcp"]).toEqual({
      type: "local",
      command: ["C:\\Program Files\\nodejs\\node.exe", "C:\\repo\\dist\\index.js"],
      environment: {
        PREMIERE_MCP_TOOL_PACKS: "vom",
        PREMIERE_TEMP_DIR: "C:\\Users\\editor\\.ppro-mcp-bridge",
      },
      enabled: true,
    });
    expect(existsSync(path.join(openCodeDir, "skills", "vom-short", "SKILL.md"))).toBe(true);
    expect(existsSync(path.join(openCodeDir, "commands", "vom-short.md"))).toBe(true);
    expect(existsSync(path.join(openCodeDir, "opencode.jsonc.bak"))).toBe(true);
  });

  it("installs Claude skills and merges ~/.claude.json without removing existing skills", () => {
    const home = makeTempHome();
    const unrelatedSkill = path.join(home, ".claude", "skills", "ExistingSkill");
    mkdirSync(unrelatedSkill, { recursive: true });
    writeFileSync(path.join(unrelatedSkill, "SKILL.md"), "keep me\n", "utf8");
    writeFileSync(path.join(home, ".claude.json"), JSON.stringify({ theme: "dark", mcpServers: { other: { command: "x" } } }), "utf8");

    const res = installClientBundle({
      client: "claude",
      repoRoot,
      homeDir: home,
      nodeExecutable: "/usr/local/bin/node",
      serverEntrypoint: "/repo/dist/index.js",
      platform: "darwin",
      toolPack: "essential",
    });
    expect(res.installedSkills).toContain("vom-short");
    expect(existsSync(path.join(unrelatedSkill, "SKILL.md"))).toBe(true);
    const cfg = JSON.parse(readFileSync(path.join(home, ".claude.json"), "utf8"));
    expect(cfg.theme).toBe("dark");
    expect(cfg.mcpServers.other).toEqual({ command: "x" });
    expect(cfg.mcpServers["scale-one-lab-mcp"].env.PREMIERE_MCP_TOOL_PACKS).toBe("essential");
  });

  it("upserts Codex TOML block and installs VOM skills into ~/.codex/skills", () => {
    const home = makeTempHome();
    const codexDir = path.join(home, ".codex");
    mkdirSync(codexDir, { recursive: true });
    writeFileSync(path.join(codexDir, "config.toml"), 'model = "gpt-5"\n', "utf8");

    const first = installClientBundle({
      client: "codex",
      repoRoot,
      homeDir: home,
      nodeExecutable: "/usr/bin/node",
      serverEntrypoint: "/repo/dist/index.js",
      platform: "darwin",
    });
    expect(first.installedSkills).toContain("vom-loudness");
    const toml = readFileSync(path.join(codexDir, "config.toml"), "utf8");
    expect(toml).toContain('model = "gpt-5"');
    expect(toml).toContain("[mcp_servers.scale-one-lab-mcp]");
    expect(toml).toContain('PREMIERE_MCP_TOOL_PACKS = "vom"');
  });

  it("installs the Antigravity plugin folder with MCP server, skills, rules and a duplicate warning", () => {
    const home = makeTempHome();
    const configRoot = path.join(home, ".gemini", "config");
    mkdirSync(configRoot, { recursive: true });
    writeFileSync(
      path.join(configRoot, "mcp_config.json"),
      JSON.stringify({ mcpServers: { "premiere-pro": { command: "premiere-pro-mcp" }, other: { command: "x" } } }),
      "utf8",
    );
    const pluginDir = path.join(configRoot, "plugins", "scale-one-lab");

    const dry = installClientBundle({
      client: "antigravity",
      repoRoot,
      homeDir: home,
      nodeExecutable: "/usr/bin/node",
      serverEntrypoint: "/repo/dist/index.js",
      platform: "linux",
      dryRun: true,
    });
    expect(dry.installedSkills).toEqual(expect.arrayContaining(["vom-short", "edit-premiere-project"]));
    expect(existsSync(pluginDir)).toBe(false);

    const res = installClientBundle({
      client: "antigravity",
      repoRoot,
      homeDir: home,
      nodeExecutable: "/usr/bin/node",
      serverEntrypoint: "/repo/dist/index.js",
      platform: "linux",
      packageVersion: "9.8.7",
    });
    expect(res.configPath).toBe(path.join(pluginDir, "mcp_config.json"));
    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0]).toContain("agy mcp remove premiere-pro");
    const manifest = JSON.parse(readFileSync(path.join(pluginDir, "plugin.json"), "utf8"));
    expect(manifest).toMatchObject({ name: "scale-one-lab", version: "9.8.7", logo: "assets/logo.svg" });
    const mcp = JSON.parse(readFileSync(res.configPath, "utf8"));
    expect(mcp.mcpServers.premiere).toEqual({
      command: "/usr/bin/node",
      args: ["/repo/dist/index.js"],
      env: expect.objectContaining({ PREMIERE_MCP_TOOL_PACKS: "vom" }),
    });
    for (const file of ["skills/vom-short/SKILL.md", "skills/edit-premiere-project/SKILL.md", "rules/AGENTS.md", "assets/logo.svg"]) {
      expect(existsSync(path.join(pluginDir, file)), file).toBe(true);
    }
    expect(existsSync(path.join(pluginDir, "plugin.json.bak"))).toBe(false);
  });

  it("pins npx scaleonelabmcp@<version> when run from the temporary npx cache", () => {
    const home = makeTempHome();
    const npxEntry = "C:\\Users\\ed\\AppData\\Local\\npm-cache\\_npx\\5df15f2a\\node_modules\\scaleonelabmcp\\dist\\index.js";
    const win = installClientBundle({
      client: "claude",
      repoRoot,
      homeDir: home,
      nodeExecutable: "C:\\Program Files\\nodejs\\node.exe",
      serverEntrypoint: npxEntry,
      platform: "win32",
      packageVersion: "1.33.0",
    });
    expect(win.launch).toEqual({ command: "cmd", args: ["/c", "npx", "-y", "scaleonelabmcp@1.33.0"], via: "npx" });
    const cfg = JSON.parse(readFileSync(path.join(home, ".claude.json"), "utf8"));
    expect(cfg.mcpServers["scale-one-lab-mcp"].command).toBe("cmd");

    expect(resolveServerLaunch("/usr/bin/node", "/home/ed/.npm/_npx/ab12/node_modules/scaleonelabmcp/dist/index.js", "darwin", "1.33.0"))
      .toEqual({ command: "npx", args: ["-y", "scaleonelabmcp@1.33.0"], via: "npx" });
    expect(() => resolveServerLaunch("/usr/bin/node", "/home/ed/.npm/_npx/ab12/dist/index.js", "darwin", "latest; rm -rf"))
      .toThrow("npm install -g scaleonelabmcp");
    expect(isEphemeralNpxEntrypoint("/usr/lib/node_modules/scaleonelabmcp/dist/index.js")).toBe(false);
  });

  it("writes OpenCode 2 mcp.servers entries without the legacy enabled key", () => {
    const home = makeTempHome();
    const openCodeDir = path.join(home, ".config", "opencode");
    mkdirSync(openCodeDir, { recursive: true });
    writeFileSync(
      path.join(openCodeDir, "opencode.json"),
      JSON.stringify({ mcp: { servers: { other: { type: "local", command: ["x"] } } } }),
      "utf8",
    );
    installClientBundle({
      client: "opencode",
      repoRoot,
      homeDir: home,
      nodeExecutable: "/usr/bin/node",
      serverEntrypoint: "/repo/dist/index.js",
      platform: "linux",
    });
    const cfg = JSON.parse(readFileSync(path.join(openCodeDir, "opencode.json"), "utf8"));
    expect(cfg.mcp.servers.other).toEqual({ type: "local", command: ["x"] });
    expect(cfg.mcp.servers["scale-one-lab-mcp"]).toEqual({
      type: "local",
      command: ["/usr/bin/node", "/repo/dist/index.js"],
      environment: expect.objectContaining({ PREMIERE_MCP_TOOL_PACKS: "vom" }),
    });
    expect(cfg.mcp["scale-one-lab-mcp"]).toBeUndefined();
  });

  it("accepts the agy alias and rejects unknown clients", () => {
    expect(normalizeClientName("agy")).toBe("antigravity");
    expect(normalizeClientName("OpenCode")).toBe("opencode");
    expect(normalizeClientName("grok")).toBeUndefined();
    expect(normalizeClientName(undefined)).toBeUndefined();
  });

  it("rejects non-absolute or template-interpolated paths", () => {
    const home = makeTempHome();
    expect(() => installClientBundle({
      client: "opencode",
      repoRoot,
      homeDir: home,
      nodeExecutable: "node",
      serverEntrypoint: "/repo/${bad}/index.js",
      platform: "darwin",
    })).toThrow("absolute paths");
    expect(parseRelaxedJsonc('{\n "url": "https://opencode.ai/config.json",\n}\n').data.url).toBe("https://opencode.ai/config.json");
  });
});
