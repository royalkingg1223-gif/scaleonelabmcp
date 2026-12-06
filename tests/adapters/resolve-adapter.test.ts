import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inspectResolveEnvironment, runResolveTool } from "../../src/adapters/resolve-adapter.js";
import { readAuditLogTail } from "../../src/remote/audit-log.js";

describe("Phase 4 DaVinci Resolve adapter", () => {
  let tempRoot: string;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "slm-resolve-test-"));
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it("detects Windows Studio installation and refuses Resolve 21.1+ Free explicitly", () => {
    const readyEnv = inspectResolveEnvironment({
      platform: "win32",
      environment: {
        ProgramFiles: "C:\\Program Files",
        PROGRAMDATA: "C:\\ProgramData",
        RESOLVE_EDITION: "studio",
        RESOLVE_VERSION: "21.1.0",
      },
      exists: (file) =>
        file === "C:\\Program Files\\Blackmagic Design\\DaVinci Resolve\\Resolve.exe"
        || file === "C:\\Program Files\\Blackmagic Design\\DaVinci Resolve\\fusionscript.dll"
        || file === "C:\\ProgramData\\Blackmagic Design\\DaVinci Resolve\\Support\\Developer\\Scripting\\Modules",
      findPython: () => "python",
    });
    expect(readyEnv).toMatchObject({
      installed: true,
      edition: "studio",
      scriptingApiAvailable: true,
      ready: true,
    });

    const free21 = inspectResolveEnvironment({
      platform: "win32",
      environment: {
        ProgramFiles: "C:\\Program Files",
        PROGRAMDATA: "C:\\ProgramData",
        RESOLVE_EDITION: "free",
        RESOLVE_VERSION: "21.1.2",
      },
      exists: () => true,
      findPython: () => "python",
    });
    expect(free21.ready).toBe(false);
    expect(free21.blocker).toContain("Resolve 21.1+");
    expect(free21.blocker).toContain("Studio");
  });

  it("blocks non-VOM and unsafe tools before spawning Python and logs audit entry", async () => {
    const auditLogPath = path.join(tempRoot, "audit.ndjson");
    const spawnRunner = vi.fn();

    const denied = await runResolveTool("execute_extendscript", { script: "os.system('id')" }, {
      auditLogPath,
      spawnRunner,
      platform: "win32",
      environment: { RESOLVE_EDITION: "studio", RESOLVE_VERSION: "21.1.0" },
      exists: () => true,
      findPython: () => "python",
    });

    expect(denied.ok).toBe(false);
    expect(denied.verificationStatus).toBe("blocked");
    expect(denied.error).toContain("not permitted");
    expect(spawnRunner).not.toHaveBeenCalled();

    const audit = readAuditLogTail(5, { logPath: auditLogPath });
    expect(audit[0]).toMatchObject({
      tool: "execute_extendscript",
      deviceId: "local-resolve",
      outcome: "denied",
    });
  });

  it("passes structured JSON via stdin to Python bridge and returns readback receipts", async () => {
    const auditLogPath = path.join(tempRoot, "audit.ndjson");
    const spawnRunner = vi.fn((_cmd: string, _args: string[], inputJson: string) => {
      const req = JSON.parse(inputJson) as { tool: string; arguments: Record<string, unknown> };
      expect(req.tool).toBe("add_markers_batch");
      return JSON.stringify({
        ok: true,
        verificationStatus: "verified",
        data: { added: 1, markersReadBack: 1 },
      });
    });

    const receipt = await runResolveTool(
      "add_markers_batch",
      { sequenceId: "Timeline 1", markers: [{ time: 4.5, name: "B-roll" }] },
      {
        auditLogPath,
        spawnRunner,
        platform: "win32",
        environment: {
          ProgramFiles: "C:\\Program Files",
          PROGRAMDATA: "C:\\ProgramData",
          RESOLVE_EDITION: "studio",
          RESOLVE_VERSION: "21.1.0",
        },
        exists: () => true,
        findPython: () => "python",
      },
    );

    expect(receipt).toMatchObject({
      ok: true,
      editor: "resolve",
      tool: "add_markers_batch",
      verificationStatus: "verified",
      data: { added: 1, markersReadBack: 1 },
    });
    expect(spawnRunner).toHaveBeenCalledTimes(1);
    const audit = readAuditLogTail(5, { logPath: auditLogPath });
    expect(audit[0]).toMatchObject({ tool: "add_markers_batch", outcome: "succeeded" });
  });

  it("fails closed with clear guidance when Python or Resolve Studio scripting is missing", async () => {
    const auditLogPath = path.join(tempRoot, "audit.ndjson");
    const result = await runResolveTool("get_premiere_state", {}, {
      auditLogPath,
      platform: "darwin",
      environment: { RESOLVE_EDITION: "free", RESOLVE_VERSION: "21.2.0" },
      exists: () => true,
      findPython: () => "python3",
    });

    expect(result.ok).toBe(false);
    expect(result.verificationStatus).toBe("blocked");
    expect(result.error).toContain("Studio");
    expect(readAuditLogTail(5, { logPath: auditLogPath })[0].outcome).toBe("failed");
  });
});
