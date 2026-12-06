import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inspectCapCutEnvironment, runCapCutTool } from "../../src/adapters/capcut-adapter.js";
import { readAuditLogTail } from "../../src/remote/audit-log.js";

describe("Phase 5 CapCut draft adapter", () => {
  let tempRoot: string;
  let draftRoot: string;
  let projectDir: string;
  let draftFile: string;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "slm-capcut-test-"));
    draftRoot = path.join(tempRoot, "com.lveditor.draft");
    projectDir = path.join(draftRoot, "Demo_Draft");
    fs.mkdirSync(projectDir, { recursive: true });
    draftFile = path.join(projectDir, "draft_content.json");
    fs.writeFileSync(
      draftFile,
      JSON.stringify({
        id: "draft-1",
        name: "Demo Draft",
        duration: 15_000_000,
        tracks: [{ id: "trk-v1", type: "video", segments: [{ id: "seg-1", target_timerange: { start: 0, duration: 5_000_000 } }] }],
        materials: { markers: [] },
      }, null, 2),
      "utf8",
    );
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it("detects CapCut draft root cleanly without triggering process probes", () => {
    const winStatus = inspectCapCutEnvironment({
      platform: "win32",
      environment: { LOCALAPPDATA: tempRoot },
      draftRootOverride: draftRoot,
      exists: (file) => file === draftRoot,
    });
    expect(winStatus).toMatchObject({ draftRootAvailable: true, dryRunDefault: true });
  });

  it("blocks non-VOM and unsafe tools cleanly and audits denial", async () => {
    const auditLogPath = path.join(tempRoot, "audit.ndjson");
    const res = await runCapCutTool("execute_extendscript", { script: "1+1" }, {
      draftRootOverride: draftRoot,
      auditLogPath,
      isCapCutRunning: () => false,
    });
    expect(res.ok).toBe(false);
    expect(res.verificationStatus).toBe("blocked");
    expect(readAuditLogTail(5, { logPath: auditLogPath })[0].outcome).toBe("denied");
  });

  it("reads draft structure cleanly", async () => {
    const auditLogPath = path.join(tempRoot, "audit.ndjson");
    const res = await runCapCutTool("get_sequence_structure", { draftName: "Demo_Draft" }, {
      draftRootOverride: draftRoot,
      auditLogPath,
      isCapCutRunning: () => false,
    });
    expect(res.ok).toBe(true);
    expect(res.verificationStatus).toBe("verified");
    expect(res.data).toMatchObject({ draftName: "Demo_Draft", durationSeconds: 15, trackCount: 1 });
  });

  it("defaults mutations to dryRun preview with zero disk writes", async () => {
    const auditLogPath = path.join(tempRoot, "audit.ndjson");
    const beforeRaw = fs.readFileSync(draftFile, "utf8");

    const preview = await runCapCutTool(
      "add_markers_batch",
      {
        draftName: "Demo_Draft",
        markers: [{ time: 3.5, name: "Hook", color: "green" }],
      },
      {
        draftRootOverride: draftRoot,
        auditLogPath,
        isCapCutRunning: () => false,
      },
    );

    expect(preview).toMatchObject({
      ok: true,
      editor: "capcut",
      dryRun: true,
      verificationStatus: "dry_run_preview",
      data: { draftName: "Demo_Draft", proposedMarkers: 1 },
    });
    expect(fs.readFileSync(draftFile, "utf8")).toBe(beforeRaw);
    expect(fs.existsSync(`${draftFile}.mcpbak`)).toBe(false);
  });

  it("blocks live writes while CapCut Desktop is open, and creates .mcpbak + readback when closed", async () => {
    const auditLogPath = path.join(tempRoot, "audit.ndjson");

    const blocked = await runCapCutTool(
      "add_markers_batch",
      {
        draftName: "Demo_Draft",
        markers: [{ time: 2.0, name: "Cut", color: "blue" }],
        dryRun: false,
      },
      {
        draftRootOverride: draftRoot,
        auditLogPath,
        isCapCutRunning: () => true,
      },
    );
    expect(blocked.ok).toBe(false);
    expect(blocked.verificationStatus).toBe("blocked");
    expect(blocked.error).toContain("Close CapCut Desktop");

    const applied = await runCapCutTool(
      "add_markers_batch",
      {
        draftName: "Demo_Draft",
        markers: [{ time: 2.0, name: "Cut", color: "blue" }],
        dryRun: false,
      },
      {
        draftRootOverride: draftRoot,
        auditLogPath,
        isCapCutRunning: () => false,
      },
    );
    expect(applied).toMatchObject({
      ok: true,
      editor: "capcut",
      dryRun: false,
      verificationStatus: "verified",
      data: { draftName: "Demo_Draft", addedMarkers: 1, totalMarkersReadBack: 1 },
    });
    expect(fs.existsSync(`${draftFile}.mcpbak`)).toBe(true);
    const updatedDraft = JSON.parse(fs.readFileSync(draftFile, "utf8"));
    expect(updatedDraft.materials.markers).toHaveLength(1);
    expect(updatedDraft.materials.markers[0].name).toBe("Cut");
    expect(readAuditLogTail(5, { logPath: auditLogPath }).at(-1)?.outcome).toBe("succeeded");
  });

  it("refuses path traversal escaping the CapCut draft root", async () => {
    const res = await runCapCutTool("get_sequence_structure", { draftName: "../outside" }, {
      draftRootOverride: draftRoot,
      auditLogPath: path.join(tempRoot, "audit.ndjson"),
      isCapCutRunning: () => false,
    });
    expect(res.ok).toBe(false);
    expect(res.verificationStatus).toBe("blocked");
    expect(res.error).toContain("outside");
  });
});
