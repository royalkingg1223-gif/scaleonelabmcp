import { describe, it, expect } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "path";

const BIN = join(process.cwd(), "dist", "index.js");

describe("CLI flags", () => {
  it("--help prints usage and exits 0", () => {
    const output = execFileSync(process.execPath, [BIN, "--help"], { encoding: "utf-8" });
    expect(output).toContain("scale-one-lab-mcp");
    expect(output).toContain("Usage:");
    expect(output).toContain("--install-cep");
    expect(output).toContain("--uninstall-cep");
    expect(output).toContain("--diagnose-cep");
    expect(output).toContain("--install-after-effects-cep");
    expect(output).toContain("--uninstall-after-effects-cep");
    expect(output).toContain("--diagnose-after-effects-cep");
    expect(output).toContain("PREMIERE_TEMP_DIR");
    expect(output).toContain("PREMIERE_TIMEOUT_MS");
    expect(output).toContain("PREMIERE_MCP_CAPABILITIES");
  });

  it("-h is an alias for --help", () => {
    const output = execFileSync(process.execPath, [BIN, "-h"], { encoding: "utf-8" });
    expect(output).toContain("Usage:");
  });

  it("--version prints a semver version and exits 0", () => {
    const output = execFileSync(process.execPath, [BIN, "--version"], { encoding: "utf-8" }).trim();
    expect(output).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("-v is an alias for --version", () => {
    const output = execFileSync(process.execPath, [BIN, "-v"], { encoding: "utf-8" }).trim();
    expect(output).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("--version matches package.json version", () => {
    const version = execFileSync(process.execPath, [BIN, "--version"], { encoding: "utf-8" }).trim();
    const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf-8"));
    expect(version).toBe(pkg.version);
  });

  it("--doctor --json emits a privacy-safe machine-readable readiness report", () => {
    const output = execFileSync(process.execPath, [BIN, "--doctor", "--json"], {
      encoding: "utf-8",
      env: {
        ...process.env,
        PREMIERE_UXP_TOKEN: "cli-test-token-that-must-not-appear",
        POSTHOG_API_KEY: "cli-test-key-that-must-not-appear",
      },
    });
    const report = JSON.parse(output);

    expect(report.schemaVersion).toBe("premiere-pro-mcp.doctor.v1");
    expect(report.components).toEqual(expect.arrayContaining([
      expect.objectContaining({ boundary: "installed" }),
      expect.objectContaining({ boundary: "live_verified", state: "not_checked" }),
    ]));
    expect(output).not.toContain("cli-test-token-that-must-not-appear");
    expect(output).not.toContain("cli-test-key-that-must-not-appear");
  });

  it("--support-bundle emits a status snapshot rather than logs or configuration", () => {
    const output = execFileSync(process.execPath, [BIN, "--support-bundle"], { encoding: "utf-8" });
    const bundle = JSON.parse(output);

    expect(bundle.schemaVersion).toBe("premiere-pro-mcp.support-bundle.v1");
    expect(bundle.doctor.schemaVersion).toBe("premiere-pro-mcp.doctor.v1");
    expect(JSON.stringify(bundle)).not.toMatch(/"(?:projectName|mediaName|outputDirectory|arguments|results)"\s*:/);
  });

  it("--help documents setup and doctor commands with exit codes", () => {
    const output = execFileSync(process.execPath, [BIN, "--help"], { encoding: "utf-8" });
    expect(output).toContain("scale-one-lab-mcp setup");
    expect(output).toContain("scale-one-lab-mcp doctor");
    expect(output).toContain("Exit codes:");
  });

  it("doctor --json reports local readiness and detected editors cleanly", () => {
    const output = execFileSync(process.execPath, [BIN, "doctor", "--json"], {
      encoding: "utf-8",
      env: {
        ...process.env,
        PREMIERE_UXP_TOKEN: "doctor-secret-token",
      },
    });
    const report = JSON.parse(output);
    expect(report.schemaVersion).toBe("premiere-pro-mcp.doctor.v1");
    expect(report.editors).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "premiere" }),
      expect.objectContaining({ id: "resolve" }),
      expect.objectContaining({ id: "capcut" }),
    ]));
    expect(output).not.toContain("doctor-secret-token");
  });

  it("setup --dry-run --json emits a valid JSON setup plan and exits 0", () => {
    const result = spawnSync(process.execPath, [BIN, "setup", "--dry-run", "--json"], {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15000,
      windowsHide: true,
    });
    expect(result.status).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.schemaVersion).toBe("scale-one-lab-mcp.setup.v1");
    expect(report.ok).toBe(true);
    expect(report.dryRun).toBe(true);
    expect(Array.isArray(report.nextSteps)).toBe(true);
    expect(report.nextSteps.length).toBeGreaterThan(0);
  });

  it("rejects unknown commands and invalid setup flags with exit code 1", () => {
    const unknown = spawnSync(process.execPath, [BIN, "unknown-command"], {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5000,
      windowsHide: true,
    });
    expect(unknown.status).toBe(1);
    expect(unknown.stderr).toContain("Unknown command or option");

    const invalidSetup = spawnSync(process.execPath, [BIN, "setup", "--bogus", "--json"], {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5000,
      windowsHide: true,
    });
    expect(invalidSetup.status).toBe(1);
    const errPayload = JSON.parse(invalidSetup.stderr);
    expect(errPayload.ok).toBe(false);
    expect(errPayload.error).toContain("--bogus");
  });

  it("supports scoped call, devices, and connect --dry-run CLI commands safely", () => {
    const help = execFileSync(process.execPath, [BIN, "--help"], { encoding: "utf-8" });
    expect(help).toContain("scale-one-lab-mcp connect");
    expect(help).toContain("scale-one-lab-mcp devices");
    expect(help).toContain("scale-one-lab-mcp call");

    const refusedUnsafeCall = spawnSync(
      process.execPath,
      [BIN, "call", "execute_extendscript", "--json", "{}"],
      {
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, PREMIERE_MCP_CAPABILITIES: "inspect,edit,export,filesystem,unsafe-script" },
        timeout: 5000,
        windowsHide: true,
      },
    );
    expect(refusedUnsafeCall.status).toBe(1);
    expect(refusedUnsafeCall.stderr).toContain("not permitted");

    const badRelay = spawnSync(
      process.execPath,
      [BIN, "connect", "--relay", "ws://evil.example/ws", "--dry-run", "--json"],
      {
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 5000,
        windowsHide: true,
      },
    );
    expect(badRelay.status).toBe(1);
    expect(JSON.parse(badRelay.stderr)).toMatchObject({ ok: false, error: expect.stringContaining("wss://") });

    const resolveSetup = spawnSync(process.execPath, [BIN, "setup", "--editor", "resolve", "--json"], {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5000,
      windowsHide: true,
    });
    expect(resolveSetup.status).toBe(0);
    expect(JSON.parse(resolveSetup.stdout)).toMatchObject({ editor: "resolve", requiresStudio21PlusGate: expect.any(Boolean) });

    const capcutSetup = spawnSync(process.execPath, [BIN, "setup", "--editor", "capcut", "--json"], {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5000,
      windowsHide: true,
    });
    expect(capcutSetup.status).toBe(0);
    expect(JSON.parse(capcutSetup.stdout)).toMatchObject({ editor: "capcut", dryRunDefault: true });

    const clientPlan = spawnSync(process.execPath, [BIN, "--install-client", "opencode", "--dry-run", "--json"], {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5000,
      windowsHide: true,
    });
    expect(clientPlan.status).toBe(0);
    expect(JSON.parse(clientPlan.stdout)).toMatchObject({
      ok: true,
      client: "opencode",
      dryRun: true,
      toolPack: "vom",
    });
  });

  it("lets a local agent list tools and call one with arguments from a JSON file", () => {
    const run = (args: string[]) => spawnSync(process.execPath, [BIN, ...args], {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 20000,
      windowsHide: true,
    });

    const list = run(["tools", "--json"]);
    expect(list.status).toBe(0);
    const names = (JSON.parse(list.stdout) as Array<{ name: string }>).map((tool) => tool.name);
    expect(names).toContain("check_caption_safe_zone");
    expect(names).not.toContain("execute_extendscript");

    const schema = run(["tools", "check_caption_safe_zone"]);
    expect(schema.status).toBe(0);
    expect(JSON.parse(schema.stdout).inputSchema.required).toEqual(expect.arrayContaining(["platform", "frame", "elements"]));
    expect(run(["tools", "execute_extendscript"]).status).toBe(1);

    const dir = mkdtempSync(join(os.tmpdir(), "sol-call-json-"));
    try {
      const argsFile = join(dir, "args.json");
      // PowerShell 5.1 writes a byte-order mark; the CLI must accept it.
      writeFileSync(argsFile, `${String.fromCharCode(0xfeff)}${JSON.stringify({
        platform: "instagram_reels",
        frame: { width: 1080, height: 1920 },
        elements: [{ id: "cap1", x: 0.1, y: 0.72, width: 0.8, height: 0.08, kind: "caption" }],
      })}`, "utf8");
      const call = run(["call", "check_caption_safe_zone", "--json-file", argsFile]);
      expect(call.status).toBe(0);
      expect(JSON.parse(call.stdout)).toMatchObject({ ok: true, tool: "check_caption_safe_zone" });
      expect(run(["call", "check_caption_safe_zone", "--json-file", join(dir, "missing.json")]).status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("plans the local Grok Bot install without a relay", () => {
    const plan = spawnSync(process.execPath, [BIN, "install", "grok", "--dry-run", "--json"], {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 10000,
      windowsHide: true,
    });
    expect(plan.status).toBe(0);
    expect(JSON.parse(plan.stdout)).toMatchObject({ ok: true, mode: "local", dryRun: true });
  });
});
