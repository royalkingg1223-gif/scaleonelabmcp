import { describe, expect, it } from "vitest";
import {
  buildToolPackReport,
  isToolInSelectedPacks,
  parseExplicitToolList,
  resolveToolPacks,
  unknownExplicitTools,
} from "../../src/workflows/tool-packs.js";

describe("workflow tool packs", () => {
  it("keeps the backwards-compatible full catalog when unconfigured", () => {
    expect(resolveToolPacks(undefined, "default")).toEqual({
      source: "default",
      selected: [],
      fullCatalog: true,
    });
  });

  it("unions explicit packs without granting tools outside them", () => {
    const selection = resolveToolPacks("essential, delivery, essential", "explicit");
    expect(selection).toMatchObject({
      source: "explicit",
      selected: ["essential", "delivery"],
      fullCatalog: false,
    });
    expect(isToolInSelectedPacks("get_project_info", selection)).toBe(true);
    expect(isToolInSelectedPacks("export_aaf", selection)).toBe(true);
    expect(isToolInSelectedPacks("create_bin", selection)).toBe(false);

    const report = buildToolPackReport(selection);
    expect(report.selected).toEqual(["essential", "delivery"]);
    expect(report.note).toContain("do not grant capabilities");
  });

  it("rejects ambiguous or unknown configuration", () => {
    expect(() => resolveToolPacks("full,inspection", "explicit")).toThrow(/cannot combine/i);
    expect(() => resolveToolPacks("unknown", "explicit")).toThrow(/Unknown Scale One Lab MCP tool pack/i);
    expect(() => resolveToolPacks(",", "explicit")).toThrow(/must select full or at least one pack/i);
  });

  it("narrows to an explicit tool list without any pack", () => {
    const selection = resolveToolPacks(undefined, undefined, "get_project_info, save_project,get_project_info");
    expect(selection).toEqual({
      source: "environment",
      selected: [],
      fullCatalog: false,
      explicitTools: ["get_project_info", "save_project"],
    });
    expect(isToolInSelectedPacks("get_project_info", selection)).toBe(true);
    expect(isToolInSelectedPacks("ping", selection)).toBe(true);
    expect(isToolInSelectedPacks("get_capabilities", selection)).toBe(true);
    expect(isToolInSelectedPacks("create_bin", selection)).toBe(false);
    expect(buildToolPackReport(selection).explicitTools).toEqual(["get_project_info", "save_project"]);
  });

  it("unions an explicit tool list with the selected packs", () => {
    const selection = resolveToolPacks("essential", "explicit", "create_bin");
    expect(selection.selected).toEqual(["essential"]);
    expect(selection.explicitTools).toEqual(["create_bin"]);
    expect(isToolInSelectedPacks("create_bin", selection)).toBe(true);
    expect(isToolInSelectedPacks("get_project_info", selection)).toBe(true);
    expect(isToolInSelectedPacks("delete_bin", selection)).toBe(false);
  });

  it("keeps the full catalog when full is selected alongside a list", () => {
    const selection = resolveToolPacks("full", "explicit", "create_bin");
    expect(selection.fullCatalog).toBe(true);
    expect(selection.explicitTools).toEqual(["create_bin"]);
    expect(buildToolPackReport(selection).explicitTools).toEqual(["create_bin"]);
  });

  it("accepts newline-separated pack files and rejects malformed names", () => {
    expect(parseExplicitToolList("get_project_info\nsave_project\n")).toEqual(["get_project_info", "save_project"]);
    expect(parseExplicitToolList(undefined)).toEqual([]);
    expect(() => parseExplicitToolList("get-project-info")).toThrow(/not a tool name/i);
    expect(() => parseExplicitToolList("Get_Project_Info")).toThrow(/not a tool name/i);
  });

  it("reports listed names that no known tool matches", () => {
    const selection = resolveToolPacks(undefined, undefined, "get_project_info,nope_tool");
    expect(unknownExplicitTools(selection, ["get_project_info", "ping"])).toEqual(["nope_tool"]);
    expect(unknownExplicitTools(resolveToolPacks(undefined, "default"), [])).toEqual([]);
  });

  it("provides the curated vom pack covering editorial, audio, captions, backup, and export without unsafe tools", () => {
    const selection = resolveToolPacks("vom", "explicit");
    expect(selection).toMatchObject({
      source: "explicit",
      selected: ["vom"],
      fullCatalog: false,
    });
    for (const toolName of [
      "verify_premiere_connection",
      "get_premiere_state",
      "get_sequence_structure",
      "transcribe_audio",
      "plan_filler_word_removal",
      "detect_silence",
      "ripple_remove_timeline_ranges",
      "plan_captions",
      "create_caption_track",
      "multiple_undo",
      "manage_track_state_uxp",
      "adjust_audio_levels",
      "analyze_loudness",
      "add_markers_batch",
      "create_project_backup",
      "save_project",
      "export_sequence",
    ]) {
      expect(isToolInSelectedPacks(toolName, selection), toolName).toBe(true);
    }
    for (const withheld of ["execute_extendscript", "send_raw_script", "evaluate_expression", "create_bin"]) {
      expect(isToolInSelectedPacks(withheld, selection), withheld).toBe(false);
    }
    const report = buildToolPackReport(selection);
    expect(report.available.map((pack) => pack.name)).toContain("vom");
  });
});
