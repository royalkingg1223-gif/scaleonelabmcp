import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WORKFLOW_CATALOG, WORKFLOW_PROMPTS } from "../../src/workflows/catalog.js";
import { buildPremiereInstructions } from "../../src/workflows/agent-instructions.js";
import { WORKFLOW_TOOL_PACKS } from "../../src/workflows/tool-packs.js";
import { ANTIGRAVITY_PLUGIN_NAME, ANTIGRAVITY_SERVER_NAME } from "../../src/client-install.js";
import { GROK_BOT_INSTRUCTIONS, GROK_BOT_LOCAL_INSTRUCTIONS } from "../../src/remote/grok-instructions.js";

const VOM_COMMANDS = [
  "vom-short",
  "vom-split-90s",
  "vom-jcut",
  "vom-captions",
  "vom-loudness",
  "vom-broll-markers",
] as const;

describe("Phase 3 VOM one-shot commands & Antigravity plugin", () => {
  it("registers all 6 VOM MCP prompts with preview-first and confirmation rules", () => {
    expect(WORKFLOW_PROMPTS).toHaveLength(WORKFLOW_CATALOG.length);

    for (const command of VOM_COMMANDS) {
      const prompt = WORKFLOW_PROMPTS.find((entry) => entry.name === command);
      expect(prompt, `missing prompt ${command}`).toBeDefined();
      const rendered = prompt!.render({ goal: `Run ${command}`, constraints: "Preview before editing" });
      const text = rendered.messages[0].content.text;
      expect(text.toLowerCase()).toContain("preview");
      expect(text.toLowerCase()).toContain("confirm");
    }

    const shortPrompt = WORKFLOW_PROMPTS.find((entry) => entry.name === "vom-short")!.render({ goal: "Make reel" });
    expect(shortPrompt.messages[0].content.text).toContain("9:16");
    expect(shortPrompt.messages[0].content.text).toContain("-14 LUFS");
    expect(shortPrompt.messages[0].content.text).toContain("-1 dBTP");
    expect(shortPrompt.messages[0].content.text).toContain("90 s");
  });

  it("includes VOM one-shot route guidance in buildPremiereInstructions", () => {
    const instructions = buildPremiereInstructions(new Set([
      "rank_short_form_candidates",
      "plan_filler_word_removal",
      "detect_silence",
      "analyze_loudness",
      "normalize_loudness_file",
      "plan_captions",
      "create_caption_track",
    ]));
    expect(instructions).toContain("-14 LUFS");
    expect(instructions).toContain("40 ms");
  });

  it("packages all 6 VOM skills as a valid Antigravity plugin", () => {
    const root = process.cwd();
    const manifestPath = join(root, "plugins", "vom-commands", "plugin.json");
    const rulesPath = join(root, "plugins", "vom-commands", "rules", "AGENTS.md");
    expect(existsSync(manifestPath)).toBe(true);
    expect(existsSync(rulesPath)).toBe(true);

    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    expect(manifest.name).toBe("vom-commands");

    for (const command of VOM_COMMANDS) {
      const skillPath = join(root, "plugins", "vom-commands", "skills", command, "SKILL.md");
      expect(existsSync(skillPath), `missing skill ${command}`).toBe(true);
      const skill = readFileSync(skillPath, "utf8");
      expect(skill).toContain(`name: ${command}`);
      expect(skill).toMatch(/^description:\s*Use when/m);
      expect(skill.toLowerCase()).toContain("preview");

      const claudeSkillPath = join(root, "claude-plugins", "vom-commands", "skills", command, "SKILL.md");
      const openCodeSkillPath = join(root, ".opencode", "skills", command, "SKILL.md");
      const openCodeCmdPath = join(root, ".opencode", "commands", `${command}.md`);
      expect(readFileSync(claudeSkillPath, "utf8")).toBe(skill);
      expect(readFileSync(openCodeSkillPath, "utf8")).toBe(skill);
      expect(existsSync(openCodeCmdPath), `missing opencode command ${command}`).toBe(true);
    }

    const claudeMarketplace = JSON.parse(readFileSync(join(root, ".claude-plugin", "marketplace.json"), "utf8"));
    expect(claudeMarketplace.plugins.some((entry: { name: string }) => entry.name === "vom-commands")).toBe(true);
    const claudeVomPlugin = JSON.parse(readFileSync(join(root, "claude-plugins", "vom-commands", ".claude-plugin", "plugin.json"), "utf8"));
    expect(claudeVomPlugin.name).toBe("vom-commands");
    expect(existsSync(join(root, "plugins", "vom-commands", ".mcp.json"))).toBe(true);
    expect(existsSync(join(root, "plugins", "vom-commands", "mcp_config.json"))).toBe(true);
  });

  it("ships an Antigravity manifest whose namespaced tool names fit the 64-character limit", () => {
    const root = process.cwd();
    const pluginRoot = join(root, "plugins", "vom-commands");
    const manifest = JSON.parse(readFileSync(join(pluginRoot, ".antigravity-plugin", "plugin.json"), "utf8"));
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    expect(manifest.name).toBe(ANTIGRAVITY_PLUGIN_NAME);
    expect(manifest.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(manifest.version).toBe(pkg.version);
    expect(manifest.suggestedPrompts.length).toBeLessThanOrEqual(3);
    expect(existsSync(join(pluginRoot, manifest.logo))).toBe(true);

    const mcpConfig = JSON.parse(readFileSync(join(pluginRoot, "mcp_config.json"), "utf8"));
    expect(Object.keys(mcpConfig.mcpServers)).toEqual([ANTIGRAVITY_SERVER_NAME]);
    expect(mcpConfig.mcpServers[ANTIGRAVITY_SERVER_NAME].args).toContain(`scaleonelabmcp@${pkg.version}`);

    const vomPack = WORKFLOW_TOOL_PACKS.find((pack) => pack.name === "vom");
    expect(vomPack).toBeDefined();
    const prefix = `mcp_${ANTIGRAVITY_PLUGIN_NAME}_${ANTIGRAVITY_SERVER_NAME}_`;
    for (const tool of vomPack!.tools) {
      expect(`${prefix}${tool}`.length, tool).toBeLessThanOrEqual(64);
    }
  });

  it("keeps the saved Grok instructions identical to docs/grok-bot.md", () => {
    const doc = readFileSync(join(process.cwd(), "docs", "grok-bot.md"), "utf8").replace(/\r\n/g, "\n");
    expect(doc).toContain(`\`\`\`text\n${GROK_BOT_INSTRUCTIONS}\n\`\`\``);
    for (const command of VOM_COMMANDS) {
      expect(GROK_BOT_INSTRUCTIONS).toContain(`${command}:`);
    }
  });

  it("gives the local Grok Bot the same rules, driven by the CLI instead of a relay", () => {
    expect(GROK_BOT_LOCAL_INSTRUCTIONS).toContain("scale-one-lab-mcp call <tool_name> --json-file");
    expect(GROK_BOT_LOCAL_INSTRUCTIONS).toContain("scale-one-lab-mcp tools <tool_name>");
    expect(GROK_BOT_LOCAL_INSTRUCTIONS).not.toContain("scale-one-lab-mcp connect");
    expect(GROK_BOT_LOCAL_INSTRUCTIONS).not.toContain("\"premiere\" MCP tools");
    for (const shared of ["Preview first.", "create_project_backup", "HOUSE STYLE", ...VOM_COMMANDS.map((c) => `${c}:`)]) {
      expect(GROK_BOT_LOCAL_INSTRUCTIONS).toContain(shared);
    }
  });

  it("keeps both edit-premiere-project skills aligned on VOM one-shot workflows", () => {
    const root = process.cwd();
    const claudeSkill = readFileSync(
      join(root, "claude-plugins", "premiere-pro", "skills", "edit-premiere-project", "SKILL.md"),
      "utf8",
    );
    const codexSkill = readFileSync(
      join(root, "plugins", "premiere-pro", "skills", "edit-premiere-project", "SKILL.md"),
      "utf8",
    );
    expect(claudeSkill).toBe(codexSkill);
    expect(claudeSkill).toContain("## VOM one-shot commands");
    expect(claudeSkill).toContain("vom-short");
    expect(claudeSkill).toContain("-14 LUFS");
  });
});
