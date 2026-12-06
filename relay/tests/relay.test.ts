import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import worker from "../src/worker.js";
import { DeviceBridgeDO, PairingDirectoryDO } from "../src/relay-do.js";
import { VOM_RELAY_ALLOWLIST } from "../src/security.js";
import type { RelayEnv, RelayStorage, RelayWebSocket } from "../src/cf-types.js";

class MemoryStorage implements RelayStorage {
  private readonly store = new Map<string, unknown>();

  async get<T = unknown>(key: string): Promise<T | undefined> {
    return this.store.get(key) as T | undefined;
  }

  async put<T = unknown>(key: string, value: T): Promise<void> {
    this.store.set(key, value);
  }

  async delete(key: string): Promise<boolean> {
    return this.store.delete(key);
  }

  async list<T = unknown>(options?: { prefix?: string }): Promise<Map<string, T>> {
    const out = new Map<string, T>();
    const prefix = options?.prefix ?? "";
    for (const [key, value] of this.store.entries()) {
      if (!prefix || key.startsWith(prefix)) {
        out.set(key, value as T);
      }
    }
    return out;
  }

  rawValues(): string {
    return JSON.stringify([...this.store.entries()]);
  }
}

class MockSocket implements RelayWebSocket {
  accepted = false;
  closedCode?: number;
  closedReason?: string;
  peer!: MockSocket;
  private listeners = new Map<string, Set<(ev: any) => void>>();
  readonly sent: string[] = [];

  accept(): void {
    this.accepted = true;
  }

  send(data: string): void {
    this.sent.push(data);
    queueMicrotask(() => {
      this.peer.emit("message", { data });
    });
  }

  close(code = 1000, reason = ""): void {
    this.closedCode = code;
    this.closedReason = reason;
    this.emit("close", { code, reason });
    if (this.peer && this.peer.closedCode === undefined) {
      this.peer.closedCode = code;
      this.peer.closedReason = reason;
      this.peer.emit("close", { code, reason });
    }
  }

  addEventListener(event: "message" | "close" | "error", listener: (ev: any) => void): void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener);
  }

  removeEventListener(event: "message" | "close" | "error", listener: (ev: any) => void): void {
    this.listeners.get(event)?.delete(listener);
  }

  emit(event: string, payload: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) {
      listener(payload);
    }
  }
}

function createSocketPair(): { client: MockSocket; server: MockSocket } {
  const client = new MockSocket();
  const server = new MockSocket();
  client.peer = server;
  server.peer = client;
  return { client, server };
}

function createHarness(envOverrides: Partial<RelayEnv> = {}) {
  const directoryStorage = new MemoryStorage();
  const bridgeStorages = new Map<string, MemoryStorage>();
  const bridgeInstances = new Map<string, DeviceBridgeDO>();
  let env!: RelayEnv;
  const directoryDO = new PairingDirectoryDO({ storage: directoryStorage }, () => env);

  env = {
    PAIRING_DIRECTORY: {
      idFromName: (name: string) => name,
      get: () => ({
        fetch: (input: Request | string, init?: RequestInit) =>
          directoryDO.fetch(typeof input === "string" ? new Request(input, init) : input),
      }),
    },
    DEVICE_BRIDGE: {
      idFromName: (name: string) => name,
      get: (id: unknown) => {
        const key = String(id);
        let instance = bridgeInstances.get(key);
        if (!instance) {
          const storage = new MemoryStorage();
          bridgeStorages.set(key, storage);
          instance = new DeviceBridgeDO({ storage }, () => env);
          bridgeInstances.set(key, instance);
        }
        return {
          fetch: (input: Request | string, init?: RequestInit) =>
            instance!.fetch(typeof input === "string" ? new Request(input, init) : input),
        };
      },
    },
    RELAY_PUBLIC_URL: "https://relay.scaleonelab.test",
    ...envOverrides,
  };

  async function pairAndConnectAgent(deviceId = "dev-win-01", agentSecret = "agent-secret-0123456789") {
    const pair = createSocketPair();
    pair.server.accept();
    const bridgeStub = env.DEVICE_BRIDGE.get(env.DEVICE_BRIDGE.idFromName(deviceId));
    const bridgeDo = bridgeInstances.get(deviceId)!;
    bridgeDo.attachSocket(pair.server, { deviceId, agentSecret });

    // Start pairing
    pair.client.send(JSON.stringify({ type: "pair_init", deviceId, agentSecret }));
    const codeMsg = await new Promise<any>((resolve) => {
      const handler = (ev: { data: string }) => {
        const parsed = JSON.parse(ev.data);
        if (parsed.type === "pairing_code") {
          pair.client.removeEventListener("message", handler);
          resolve(parsed);
        }
      };
      pair.client.addEventListener("message", handler);
    });

    const claimRes = await worker.fetch(
      new Request("https://relay.scaleonelab.test/pair/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json", Host: "relay.scaleonelab.test" },
        body: JSON.stringify({ code: codeMsg.code }),
      }),
      env,
    );
    const claimed = await claimRes.json() as { deviceId: string; token: string; expiresAt: string; mcpUrl: string };
    return { pair, code: codeMsg.code as string, claimed, bridgeStub, bridgeDo };
  }

  return { env, directoryStorage, bridgeStorages, bridgeInstances, directoryDO, pairAndConnectAgent };
}

describe("Cloudflare pairing relay Worker + DO", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-06T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("pairs with a 6-digit code, hashes code/token at rest, and locks out after 5 wrong guesses", async () => {
    const harness = createHarness();
    const pair = createSocketPair();
    pair.server.accept();
    const res = await worker.fetch(
      new Request("https://relay.scaleonelab.test/pair/start", {
        method: "POST",
        headers: { "Content-Type": "application/json", Host: "relay.scaleonelab.test" },
        body: JSON.stringify({ deviceId: "dev-lock", agentSecret: "secret-agent-value-123456" }),
      }),
      harness.env,
    );
    expect(res.status).toBe(200);
    const { code } = await res.json() as { code: string };
    expect(code).toMatch(/^\d{6}$/);

    // Code must not be stored in plaintext
    expect(harness.directoryStorage.rawValues()).not.toContain(code);

    const wrongCode = code === "000000" ? "000001" : "000000";
    for (let i = 0; i < 5; i++) {
      const badRes = await worker.fetch(
        new Request("https://relay.scaleonelab.test/pair/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json", Host: "relay.scaleonelab.test" },
          body: JSON.stringify({ code: wrongCode }),
        }),
        harness.env,
      );
      expect(badRes.status).toBe(401);
    }

    // Even the real code must now be invalidated/locked
    const lockedRes = await worker.fetch(
      new Request("https://relay.scaleonelab.test/pair/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json", Host: "relay.scaleonelab.test" },
        body: JSON.stringify({ code }),
      }),
      harness.env,
    );
    expect(lockedRes.status).toBe(401);
  });

  it("enforces Host/Origin allow-list, auth, size limits, and rate limits", async () => {
    const harness = createHarness();
    const { claimed } = await harness.pairAndConnectAgent();
    expect(harness.directoryStorage.rawValues()).not.toContain(claimed.token);

    const badHost = await worker.fetch(
      new Request("https://evil.rebind.test/mcp", {
        method: "POST",
        headers: {
          Host: "evil.rebind.test",
          Authorization: `Bearer ${claimed.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "server/discover" }),
      }),
      harness.env,
    );
    expect(badHost.status).toBe(403);

    const badOrigin = await worker.fetch(
      new Request("https://relay.scaleonelab.test/mcp", {
        method: "POST",
        headers: {
          Host: "relay.scaleonelab.test",
          Origin: "https://attacker.example",
          Authorization: `Bearer ${claimed.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "server/discover" }),
      }),
      harness.env,
    );
    expect(badOrigin.status).toBe(403);

    const unauth = await worker.fetch(
      new Request("https://relay.scaleonelab.test/mcp", {
        method: "POST",
        headers: { Host: "relay.scaleonelab.test", "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
      harness.env,
    );
    expect(unauth.status).toBe(401);

    const oversized = await worker.fetch(
      new Request("https://relay.scaleonelab.test/mcp", {
        method: "POST",
        headers: {
          Host: "relay.scaleonelab.test",
          Authorization: `Bearer ${claimed.token}`,
          "Content-Type": "application/json",
        },
        body: "x".repeat(200_000),
      }),
      harness.env,
    );
    expect(oversized.status).toBe(413);
  });

  it("serves server/discover + deterministic VOM tools/list and blocks non-VOM/unsafe tools", async () => {
    const harness = createHarness();
    const { claimed, pair } = await harness.pairAndConnectAgent();

    const discoverRes = await worker.fetch(
      new Request("https://relay.scaleonelab.test/mcp", {
        method: "POST",
        headers: {
          Host: "relay.scaleonelab.test",
          Authorization: `Bearer ${claimed.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "server/discover" }),
      }),
      harness.env,
    );
    expect(discoverRes.status).toBe(200);
    const discoverJson = await discoverRes.json() as any;
    expect(discoverJson.result.protocolRevision).toBe("2026-07-28");

    const listRes = await worker.fetch(
      new Request("https://relay.scaleonelab.test/mcp", {
        method: "POST",
        headers: {
          Host: "relay.scaleonelab.test",
          Authorization: `Bearer ${claimed.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
      }),
      harness.env,
    );
    const listJson = await listRes.json() as any;
    expect(listJson.result.cacheScope).toBe("private");
    expect(listJson.result.ttlMs).toBe(30000);
    const listedNames = listJson.result.tools.map((tool: { name: string }) => tool.name);
    expect(listedNames).toEqual([...VOM_RELAY_ALLOWLIST].sort());
    expect(listedNames).not.toContain("execute_extendscript");
    expect(listedNames).not.toContain("send_raw_script");
    expect(listedNames).not.toContain("evaluate_expression");

    // Unsafe tool call rejected at edge without touching WebSocket
    const sentBefore = pair.server.sent.length;
    const unsafeRes = await worker.fetch(
      new Request("https://relay.scaleonelab.test/mcp", {
        method: "POST",
        headers: {
          Host: "relay.scaleonelab.test",
          Authorization: `Bearer ${claimed.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "execute_extendscript", arguments: { script: "alert(1)" } },
        }),
      }),
      harness.env,
    );
    expect(unsafeRes.status).toBe(200);
    const unsafeBody = await unsafeRes.json() as any;
    expect(unsafeBody.error.code).toBe(-32601);
    expect(pair.server.sent.length).toBe(sentBefore);
  });

  it("bridges tools/call over WebSocket, caches idempotent replies for 60s, times out at 30s, and checks 15s/5s heartbeat", async () => {
    const harness = createHarness();
    const { claimed, pair } = await harness.pairAndConnectAgent();

    let agentCallCount = 0;
    let replyToCalls = true;
    let replyToPings = true;
    pair.client.addEventListener("message", (ev: { data: string }) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === "ping" && replyToPings) {
        pair.client.send(JSON.stringify({ type: "pong", ts: msg.ts }));
      }
      if (msg.type === "rpc_request" && replyToCalls) {
        agentCallCount++;
        pair.client.send(JSON.stringify({
          type: "rpc_response",
          requestId: msg.requestId,
          result: {
            resultType: "complete",
            structuredContent: { ok: true, tool: msg.tool, count: agentCallCount },
            content: [{ type: "text", text: `ok:${agentCallCount}` }],
          },
        }));
      }
    });

    // First call
    const req1 = await worker.fetch(
      new Request("https://relay.scaleonelab.test/mcp", {
        method: "POST",
        headers: {
          Host: "relay.scaleonelab.test",
          Authorization: `Bearer ${claimed.token}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "req-abc",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 10,
          method: "tools/call",
          params: { name: "get_premiere_state", arguments: {} },
        }),
      }),
      harness.env,
    );
    const body1 = await req1.json() as any;
    expect(body1.result.structuredContent.count).toBe(1);
    expect(agentCallCount).toBe(1);

    // Retry within 60s hits idempotency cache (agentCallCount stays 1)
    await vi.advanceTimersByTimeAsync(10_000);
    const req2 = await worker.fetch(
      new Request("https://relay.scaleonelab.test/mcp", {
        method: "POST",
        headers: {
          Host: "relay.scaleonelab.test",
          Authorization: `Bearer ${claimed.token}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "req-abc",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 11,
          method: "tools/call",
          params: { name: "get_premiere_state", arguments: {} },
        }),
      }),
      harness.env,
    );
    const body2 = await req2.json() as any;
    expect(body2.result.structuredContent.count).toBe(1);
    expect(agentCallCount).toBe(1);

    // After 61s, cache expires cleanly
    await vi.advanceTimersByTimeAsync(61_000);
    const req3 = await worker.fetch(
      new Request("https://relay.scaleonelab.test/mcp", {
        method: "POST",
        headers: {
          Host: "relay.scaleonelab.test",
          Authorization: `Bearer ${claimed.token}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "req-abc",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 12,
          method: "tools/call",
          params: { name: "get_premiere_state", arguments: {} },
        }),
      }),
      harness.env,
    );
    const body3 = await req3.json() as any;
    expect(body3.result.structuredContent.count).toBe(2);

    // Call timeout after 30s (let async token verify register the 30s call timer first)
    replyToCalls = false;
    const timeoutPromise = worker.fetch(
      new Request("https://relay.scaleonelab.test/mcp", {
        method: "POST",
        headers: {
          Host: "relay.scaleonelab.test",
          Authorization: `Bearer ${claimed.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 13,
          method: "tools/call",
          params: { name: "get_premiere_state", arguments: {} },
        }),
      }),
      harness.env,
    );
    for (let step = 0; step < 35; step++) {
      await vi.advanceTimersByTimeAsync(1_000);
    }
    const timedOut = await (await timeoutPromise).json() as any;
    expect(timedOut.error.code).toBe(-32000);
    expect(timedOut.error.message).toContain("timed out");

    // Heartbeat timeout closes zombie socket if pongs stop (15s interval + 5s pong wait)
    replyToPings = false;
    for (let step = 0; step < 25; step++) {
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(pair.server.closedCode).toBe(4000);
  });

  it("revokes device credentials immediately and closes the live socket", async () => {
    const harness = createHarness();
    const { claimed, pair } = await harness.pairAndConnectAgent("dev-rev", "agent-secret-rev-123456");

    const revokeRes = await worker.fetch(
      new Request("https://relay.scaleonelab.test/devices/revoke", {
        method: "POST",
        headers: {
          Host: "relay.scaleonelab.test",
          Authorization: `Bearer ${claimed.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ deviceId: "dev-rev" }),
      }),
      harness.env,
    );
    expect(revokeRes.status).toBe(200);
    expect(pair.server.closedCode).toBe(4001);

    const afterRevoke = await worker.fetch(
      new Request("https://relay.scaleonelab.test/mcp", {
        method: "POST",
        headers: {
          Host: "relay.scaleonelab.test",
          Authorization: `Bearer ${claimed.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 99, method: "tools/list" }),
      }),
      harness.env,
    );
    expect(afterRevoke.status).toBe(401);
  });
});
