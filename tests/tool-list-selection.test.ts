import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createServer, resolveToolSelection } from "../src/server.js";
import { WORKFLOW_TOOL_PACKS } from "../src/workflows/tool-packs.js";
import { VOM_TOOL_NAMES as RELAY_VOM_TOOL_NAMES } from "../relay/src/security.js";

/** Backticked snake_case words in VOM skills that are arguments or presets, not tools. */
const NON_TOOL_SKILL_TOKENS = new Set(["expected_project_path", "idempotency_key", "netflix_adult", "social_9x16"]);

const quietTelemetry = { enabled: false, capture() {}, async shutdown() {} };

function readPackFile(path: string): string[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
}

async function listToolNames(toolList: string, toolPacks?: string): Promise<string[]> {
  const server = createServer({ timeoutMs: 50 }, { toolList, toolPacks, telemetry: quietTelemetry });
  const client = new Client({ name: "tool-list-test", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    const tools = await client.listTools();
    return tools.tools.map((tool) => tool.name).sort();
  } finally {
    await client.close();
    await server.close();
  }
}

describe("PREMIERE_MCP_TOOL_LIST", () => {
  it("lists track snapshots for inspect-only clients", async () => {
    vi.stubEnv("PREMIERE_MCP_CAPABILITIES", "inspect");
    try {
      expect(await listToolNames("set_track_states")).toContain("set_track_states");
    } finally { vi.unstubAllEnvs(); }
  });
  it("accepts the session guard in explicit lists only for compact profiles", () => {
    expect(() => createServer({}, { toolList: "set_session_guard,ping", schemaProfile: "compact", telemetry: quietTelemetry })).not.toThrow();
    expect(() => resolveToolSelection({}, { toolList: "set_session_guard", schemaProfile: "full" })).toThrow(/unknown tool/);
  });

  it("registers only the listed tools plus the two diagnostics", async () => {
    const names = await listToolNames("get_project_info,get_bin_contents,save_project");
    expect(names).toEqual(["get_bin_contents", "get_capabilities", "get_project_info", "ping", "save_project"]);
  });

  it("composes with a pack as a union", async () => {
    const essentialOnly = await listToolNames("", "essential");
    const withList = await listToolNames("create_bin", "essential");
    expect(essentialOnly).not.toContain("create_bin");
    expect(withList).toEqual([...essentialOnly, "create_bin"].sort());
  });

  it("refuses an unknown tool name at startup", () => {
    expect(() => resolveToolSelection({ timeoutMs: 50 }, { toolList: "get_project_info,not_a_tool" }))
      .toThrow(/PREMIERE_MCP_TOOL_LIST names 1 unknown tool\(s\): not_a_tool/);
    expect(() => createServer({ timeoutMs: 50 }, { toolList: "not_a_tool", telemetry: quietTelemetry }))
      .toThrow(/unknown tool/);
  });

  it("rejects unknown names even with the full catalog", () => {
    expect(() => resolveToolSelection({}, { toolPacks: "full", toolList: "not_a_tool" })).toThrow(/unknown tool/);
  });

  it("accepts UXP tool names without a UXP bridge and registers them only with one", async () => {
    const selection = resolveToolSelection({ timeoutMs: 50 }, { toolList: "manage_track_state_uxp,save_project" });
    expect(selection.explicitTools).toEqual(["manage_track_state_uxp", "save_project"]);
    const names = await listToolNames("manage_track_state_uxp,save_project");
    expect(names).toEqual(["get_capabilities", "ping", "save_project"]);
  });

  it("ships fork pack lists whose every name is a registered tool", async () => {
    for (const file of ["fork/packs/cleanup.txt", "fork/packs/turnover.txt"]) {
      const listed = readPackFile(file);
      expect(listed.length).toBeGreaterThanOrEqual(10);
      expect(listed.length).toBeLessThanOrEqual(15);
      expect(new Set(listed).size).toBe(listed.length);
      const selection = resolveToolSelection({ timeoutMs: 50 }, { toolList: listed.join(",") });
      expect(selection.explicitTools).toEqual(listed);
    }
    const cleanup = readPackFile("fork/packs/cleanup.txt");
    const names = await listToolNames(cleanup.join(","));
    expect(names).toEqual([...cleanup, "ping", "get_capabilities"].sort());
  });

  it("ships fork/packs/vom.txt matching the curated vom workflow pack without unsafe scripting", async () => {
    const vomFileTools = readPackFile("fork/packs/vom.txt");
    expect(vomFileTools.length).toBeGreaterThanOrEqual(10);
    expect(vomFileTools.length).toBeLessThanOrEqual(40);
    expect(new Set(vomFileTools).size).toBe(vomFileTools.length);

    // One list, three copies: the pack, the shipped file, and the relay edge allowlist.
    const vomPack = WORKFLOW_TOOL_PACKS.find((pack) => pack.name === "vom")!;
    expect(vomFileTools).toEqual([...vomPack.tools]);
    expect([...RELAY_VOM_TOOL_NAMES]).toEqual([...vomPack.tools].sort());

    // Every tool a VOM skill tells the agent to call must be reachable in the pack.
    const skillsDir = join(process.cwd(), "plugins", "vom-commands", "skills");
    for (const skill of readdirSync(skillsDir)) {
      const text = readFileSync(join(skillsDir, skill, "SKILL.md"), "utf8");
      const referenced = [...text.matchAll(/`([a-z][a-z0-9]*(?:_[a-z0-9]+)+)`/g)]
        .map((match) => match[1])
        .filter((name) => !NON_TOOL_SKILL_TOKENS.has(name));
      for (const name of referenced) {
        expect(vomPack.tools, `${skill} calls ${name}`).toContain(name);
      }
    }
    const selection = resolveToolSelection({ timeoutMs: 50 }, { toolList: vomFileTools.join(",") });
    expect(selection.explicitTools).toEqual(vomFileTools);

    vi.stubEnv("PREMIERE_MCP_CAPABILITIES", "inspect,edit,export,filesystem,unsafe-script");
    try {
      const cepVomTools = await listToolNames("", "vom");
      expect(cepVomTools).toEqual(
        [...vomFileTools.filter((name) => !name.endsWith("_uxp")), "ping", "get_capabilities"].sort(),
      );
      expect(cepVomTools).not.toContain("execute_extendscript");
      expect(cepVomTools).not.toContain("send_raw_script");
      expect(cepVomTools).not.toContain("evaluate_expression");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
