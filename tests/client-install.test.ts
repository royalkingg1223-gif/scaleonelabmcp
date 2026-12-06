import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { installClientBundle, parseRelaxedJsonc } from "../src/client-install.js";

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
