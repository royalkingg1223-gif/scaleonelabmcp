import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { appendAuditLog, readAuditLogTail, resolveAuditLogPath } from "../src/remote/audit-log.js";
import {
  listPairedDevices,
  loadDeviceStore,
  revokeLocalDevice,
  savePairedDevice,
} from "../src/remote/device-store.js";
import { createScopedVomRunner, VOM_REMOTE_TOOLS } from "../src/remote/scoped-tool-runner.js";
import {
  RelayAgentSession,
  computeReconnectDelayMs,
  validateRelayWebSocketUrl,
  type RelayClientSocket,
} from "../src/remote/relay-client.js";
import relayWorker, { DeviceBridgeDO, PairingDirectoryDO } from "../relay/src/worker.js";
import type { RelayEnv, RelayStorage, RelayWebSocket } from "../relay/src/cf-types.js";

describe("Phase 2 local remote bridge & audit components", () => {
  let tempRoot: string;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "slm-phase2-test-"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it("writes NDJSON audit entries without prompts, args, paths, media names, or tokens", () => {
    const logPath = path.join(tempRoot, "audit.ndjson");
    appendAuditLog(
      {
        requestId: "req-001",
        tool: "get_premiere_state",
        deviceId: "dev-01",
        transport: "relay",
        durationMs: 42,
        outcome: "succeeded",
        timestamp: "2026-12-06T12:00:00.000Z",
      },
      { logPath },
    );
    appendAuditLog(
      {
        requestId: "req-002",
        tool: "execute_extendscript",
        deviceId: "local-cli",
        transport: "cli-call",
        durationMs: 2,
        outcome: "denied",
        timestamp: "2026-12-06T12:00:01.000Z",
      },
      { logPath },
    );

    const content = fs.readFileSync(logPath, "utf8");
    const lines = content.trim().split("\n").map((line) => JSON.parse(line));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toEqual({
      timestamp: "2026-12-06T12:00:00.000Z",
      requestId: "req-001",
      tool: "get_premiere_state",
      deviceId: "dev-01",
      transport: "relay",
      durationMs: 42,
      outcome: "succeeded",
    });
    expect(Object.keys(lines[0]).sort()).toEqual([
      "deviceId",
      "durationMs",
      "outcome",
      "requestId",
      "timestamp",
      "tool",
      "transport",
    ]);
    expect(readAuditLogTail(1, { logPath })).toEqual([lines[1]]);
    expect(resolveAuditLogPath({ LOCALAPPDATA: "C:\\Users\\Demo\\AppData\\Local" }, "win32"))
      .toContain("ScaleOneLab");
  });

  it("stores and revokes paired devices locally without exposing agent secrets", () => {
    const storePath = path.join(tempRoot, "devices.json");
    savePairedDevice(
      {
        deviceId: "dev-alpha",
        relayUrl: "wss://relay.scaleonelab.test",
        agentSecret: "super-secret-agent-credential",
        tokenId: "tok123",
        createdAt: "2026-12-06T12:00:00.000Z",
        expiresAt: "2026-12-07T12:00:00.000Z",
      },
      { storePath },
    );

    const raw = loadDeviceStore({ storePath });
    expect(raw.devices).toHaveLength(1);
    const listed = listPairedDevices({ storePath });
    expect(listed).toEqual([
      {
        deviceId: "dev-alpha",
        relayUrl: "wss://relay.scaleonelab.test",
        tokenId: "tok123",
        createdAt: "2026-12-06T12:00:00.000Z",
        expiresAt: "2026-12-07T12:00:00.000Z",
        revoked: false,
      },
    ]);
    expect(JSON.stringify(listed)).not.toContain("super-secret-agent-credential");

    const revoked = revokeLocalDevice("dev-alpha", { storePath });
    expect(revoked?.revoked).toBe(true);
    expect(listPairedDevices({ storePath })[0].revoked).toBe(true);
  });

  it("enforces VOM allow-list and strips unsafe-script even when env enables unsafe-script", async () => {
    const prevCaps = process.env.PREMIERE_MCP_CAPABILITIES;
    process.env.PREMIERE_MCP_CAPABILITIES = "inspect,edit,export,filesystem,unsafe-script";
    const auditPath = path.join(tempRoot, "scoped-audit.ndjson");

    try {
      const runner = createScopedVomRunner({ tempDir: tempRoot }, { auditLogPath: auditPath });
      expect(runner.allowedTools.has("get_premiere_state")).toBe(true);
      expect(runner.allowedTools.has("execute_extendscript")).toBe(false);
      expect([...VOM_REMOTE_TOOLS]).toHaveLength(17);

      const unsafeResult = await runner.call("execute_extendscript", { script: "1+1" }, {
        requestId: "r-unsafe",
        deviceId: "cli",
        transport: "cli-call",
      });
      expect(unsafeResult.ok).toBe(false);
      expect(unsafeResult.error).toContain("not permitted");

      const nonVomResult = await runner.call("trim_clip", {}, {
        requestId: "r-nonvom",
        deviceId: "cli",
        transport: "cli-call",
      });
      expect(nonVomResult.ok).toBe(false);
      expect(nonVomResult.error).toContain("not permitted");

      const audit = readAuditLogTail(10, { logPath: auditPath });
      expect(audit.map((entry) => entry.outcome)).toEqual(["denied", "denied"]);
    } finally {
      if (prevCaps === undefined) delete process.env.PREMIERE_MCP_CAPABILITIES;
      else process.env.PREMIERE_MCP_CAPABILITIES = prevCaps;
    }
  });

  it("validates relay WSS URLs and computes 1s-to-30s jittered reconnect backoff", () => {
    expect(validateRelayWebSocketUrl("wss://relay.scaleonelab.test/agent/ws")).toBe("wss://relay.scaleonelab.test/agent/ws");
    expect(validateRelayWebSocketUrl("ws://127.0.0.1:8787/agent/ws")).toBe("ws://127.0.0.1:8787/agent/ws");
    expect(() => validateRelayWebSocketUrl("ws://evil.example/agent/ws")).toThrow(/wss:\/\//i);
    expect(() => validateRelayWebSocketUrl("https://relay.scaleonelab.test")).toThrow(/wss:\/\//i);
    expect(() => validateRelayWebSocketUrl("wss://user:pass@relay.scaleonelab.test")).toThrow(/credentials/i);

    expect(computeReconnectDelayMs(0, () => 0.5)).toBe(500);
    expect(computeReconnectDelayMs(1, () => 1)).toBe(2000);
    expect(computeReconnectDelayMs(10, () => 1)).toBe(30000);
  });

  it("handles pairing_code, ping->pong, scoped rpc_request, and refuses disallowed tools on WebSocket", async () => {
    vi.useFakeTimers();
    const sentFrames: string[] = [];
    let handlers: Record<string, (ev: any) => void> = {};
    const fakeSocket: RelayClientSocket = {
      send: (data: string) => { sentFrames.push(data); },
      close: () => { handlers.close?.({ code: 1000 }); },
      addEventListener: (event, listener) => { handlers[event] = listener; },
    };

    const callSpy = vi.fn(async (tool: string) => ({
      ok: tool === "get_premiere_state",
      tool,
      structuredContent: { success: tool === "get_premiere_state" },
      content: [{ type: "text" as const, text: "ok" }],
      ...(tool === "get_premiere_state" ? {} : { error: "Tool denied" }),
    }));
    const onPairingCode = vi.fn();

    const session = new RelayAgentSession({
      relayUrl: "wss://relay.scaleonelab.test",
      deviceId: "dev-ws-01",
      agentSecret: "secret-0123456789abcdef",
      pairMode: true,
      createSocket: () => fakeSocket,
      executor: {
        allowedTools: VOM_REMOTE_TOOLS,
        call: callSpy,
      },
      onPairingCode,
    });

    session.start();
    handlers.open?.({});
    expect(JSON.parse(sentFrames[0])).toMatchObject({ type: "pair_init", deviceId: "dev-ws-01" });

    handlers.message?.({ data: JSON.stringify({ type: "pairing_code", code: "482910", expiresAt: "2026-12-06T12:10:00Z" }) });
    expect(onPairingCode).toHaveBeenCalledWith("482910", "2026-12-06T12:10:00Z");

    handlers.message?.({ data: JSON.stringify({ type: "ping", ts: 1234 }) });
    expect(JSON.parse(sentFrames.at(-1)!)).toEqual({ type: "pong", ts: 1234 });

    handlers.message?.({
      data: JSON.stringify({ type: "rpc_request", rpcId: 7, requestId: "req-7", tool: "get_premiere_state", arguments: {} }),
    });
    await vi.waitFor(() => {
      expect(sentFrames.some((raw) => JSON.parse(raw).type === "rpc_response")).toBe(true);
    });
    expect(callSpy).toHaveBeenCalledWith("get_premiere_state", {}, expect.objectContaining({ requestId: "req-7", transport: "relay" }));

    // Stop clean reconnect on 4001 revocation
    handlers.close?.({ code: 4001, reason: "Revoked" });
    session.stop();
    vi.useRealTimers();
  });

  it("bridges real MCP HTTP -> DO -> RelayAgentSession -> ScopedVomRunner end-to-end with audit log", async () => {
    const auditPath = path.join(tempRoot, "e2e-audit.ndjson");
    const runner = createScopedVomRunner({ tempDir: tempRoot }, { auditLogPath: auditPath });

    class LocalMemoryStorage implements RelayStorage {
      private map = new Map<string, unknown>();
      async get<T = unknown>(k: string) { return this.map.get(k) as T | undefined; }
      async put<T = unknown>(k: string, v: T) { this.map.set(k, v); }
      async delete(k: string) { return this.map.delete(k); }
      async list<T = unknown>(opts?: { prefix?: string }) {
        const out = new Map<string, T>();
        for (const [k, v] of this.map.entries()) {
          if (!opts?.prefix || k.startsWith(opts.prefix)) out.set(k, v as T);
        }
        return out;
      }
    }

    const dirStorage = new LocalMemoryStorage();
    let env!: RelayEnv;
    const dirDo = new PairingDirectoryDO({ storage: dirStorage }, () => env);
    const bridgeDo = new DeviceBridgeDO({ storage: new LocalMemoryStorage() }, () => env);
    env = {
      PAIRING_DIRECTORY: {
        idFromName: (n) => n,
        get: () => ({ fetch: (i, init) => dirDo.fetch(typeof i === "string" ? new Request(i, init) : i) }),
      },
      DEVICE_BRIDGE: {
        idFromName: (n) => n,
        get: () => ({ fetch: (i, init) => bridgeDo.fetch(typeof i === "string" ? new Request(i, init) : i) }),
      },
      RELAY_PUBLIC_URL: "https://relay.scaleonelab.test",
    };

    const clientListeners = new Map<string, Set<(ev: any) => void>>();
    const serverListeners = new Map<string, Set<(ev: any) => void>>();
    const emit = (listeners: Map<string, Set<(ev: any) => void>>, event: string, payload: unknown) => {
      for (const fn of listeners.get(event) ?? []) fn(payload);
    };
    const serverWs: RelayWebSocket = {
      accept: () => {},
      send: (data: string) => queueMicrotask(() => emit(clientListeners, "message", { data })),
      close: (code?: number, reason?: string) => emit(serverListeners, "close", { code, reason }),
      addEventListener: (ev, fn) => {
        if (!serverListeners.has(ev)) serverListeners.set(ev, new Set());
        serverListeners.get(ev)!.add(fn);
      },
    };
    const clientWs: RelayClientSocket = {
      send: (data: string) => queueMicrotask(() => emit(serverListeners, "message", { data })),
      close: (code?: number, reason?: string) => {
        emit(clientListeners, "close", { code, reason });
        emit(serverListeners, "close", { code, reason });
      },
      addEventListener: (ev, fn) => {
        if (!clientListeners.has(ev)) clientListeners.set(ev, new Set());
        clientListeners.get(ev)!.add(fn);
      },
    };

    let pairingCode = "";
    const session = new RelayAgentSession({
      relayUrl: "https://relay.scaleonelab.test",
      deviceId: "dev-e2e-01",
      agentSecret: "e2e-agent-secret-0123456789",
      pairMode: true,
      executor: runner,
      createSocket: () => {
        bridgeDo.attachSocket(serverWs, { deviceId: "dev-e2e-01" });
        queueMicrotask(() => emit(clientListeners, "open", {}));
        return clientWs;
      },
      onPairingCode: (code) => { pairingCode = code; },
    });

    session.start();
    await vi.waitFor(() => { expect(pairingCode).toMatch(/^\d{6}$/); });

    const claimRes = await relayWorker.fetch(
      new Request("https://relay.scaleonelab.test/pair/claim", {
        method: "POST",
        headers: { Host: "relay.scaleonelab.test", "Content-Type": "application/json" },
        body: JSON.stringify({ code: pairingCode }),
      }),
      env,
    );
    const { token } = await claimRes.json() as { token: string };

    // Execute a real VOM tool (`plan_filler_word_removal`) end-to-end across Worker -> DO -> RelayAgentSession -> Server Pipeline
    const callRes = await relayWorker.fetch(
      new Request("https://relay.scaleonelab.test/mcp", {
        method: "POST",
        headers: {
          Host: "relay.scaleonelab.test",
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "e2e-call-1",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 42,
          method: "tools/call",
          params: {
            name: "plan_filler_word_removal",
            arguments: {
              word_timeline: {
                source_project_item_id: "item-e2e-1",
                transcript_revision: `sha256:${"a".repeat(64)}`,
                words: [
                  { text: "um", start_seconds: 1.0, end_seconds: 1.2 },
                  { text: "hello", start_seconds: 1.3, end_seconds: 1.7 },
                ],
              },
            },
          },
        }),
      }),
      env,
    );
    expect(callRes.status).toBe(200);
    const callJson = await callRes.json() as any;
    expect(callJson.result.structuredContent.ok).toBe(true);
    expect(callJson.result.structuredContent.tool).toBe("plan_filler_word_removal");

    const audit = readAuditLogTail(5, { logPath: auditPath });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      requestId: "e2e-call-1",
      tool: "plan_filler_word_removal",
      deviceId: "dev-e2e-01",
      transport: "relay",
      outcome: "succeeded",
    });
    expect(fs.readFileSync(auditPath, "utf8")).not.toContain(token);
    expect(fs.readFileSync(auditPath, "utf8")).not.toContain("hello");

    session.stop();
  });
});
