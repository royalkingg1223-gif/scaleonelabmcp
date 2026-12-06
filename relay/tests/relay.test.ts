import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import worker from "../src/worker.js";
import { DeviceBridgeDO, PairingDirectoryDO } from "../src/relay-do.js";
import { VOM_RELAY_ALLOWLIST } from "../src/security.js";
import type { RelayEnv, RelayStorage, RelayWebSocket } from "../src/cf-types.js";

const HOST = "relay.scaleonelab.test";
const MCP_URL = `https://${HOST}/mcp`;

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
      if (!prefix || key.startsWith(prefix)) out.set(key, value as T);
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
    for (const listener of this.listeners.get(event) ?? []) listener(payload);
  }
}

function createSocketPair(): { client: MockSocket; server: MockSocket } {
  const client = new MockSocket();
  const server = new MockSocket();
  client.peer = server;
  server.peer = client;
  return { client, server };
}

function waitForMessage(socket: MockSocket, type: string): Promise<any> {
  return new Promise((resolve) => {
    const handler = (ev: { data: string }) => {
      const parsed = JSON.parse(ev.data);
      if (parsed.type === type) {
        socket.removeEventListener("message", handler);
        resolve(parsed);
      }
    };
    socket.addEventListener("message", handler);
  });
}

function mcpRequest(token: string | null, body: unknown, extraHeaders: Record<string, string> = {}): Request {
  return new Request(MCP_URL, {
    method: "POST",
    headers: {
      Host: HOST,
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function agentWsRequest(deviceId: string, opts: { secret?: string; pair?: boolean; extra?: Record<string, string> } = {}): Request {
  const url = new URL(`https://${HOST}/agent/ws`);
  url.searchParams.set("deviceId", deviceId);
  if (opts.pair) url.searchParams.set("mode", "pair");
  return new Request(url, {
    headers: {
      Host: HOST,
      Upgrade: "websocket",
      ...(opts.secret ? { "x-agent-secret": opts.secret } : {}),
      ...opts.extra,
    },
  });
}

function createHarness(envOverrides: Partial<RelayEnv> = {}) {
  const directoryStorage = new MemoryStorage();
  const bridgeInstances = new Map<string, DeviceBridgeDO>();
  const forwardedToBridge: Request[] = [];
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
          instance = new DeviceBridgeDO({ storage: new MemoryStorage() }, () => env);
          bridgeInstances.set(key, instance);
        }
        return {
          fetch: (input: Request | string, init?: RequestInit) => {
            const req = typeof input === "string" ? new Request(input, init) : input;
            forwardedToBridge.push(req);
            return instance!.fetch(req);
          },
        };
      },
    },
    RELAY_PUBLIC_URL: `https://${HOST}`,
    ...envOverrides,
  };

  function bridge(deviceId: string): DeviceBridgeDO {
    env.DEVICE_BRIDGE.get(deviceId);
    return bridgeInstances.get(deviceId)!;
  }

  /** Simulates `scale-one-lab-mcp connect --pair`: a new device enrolls over its socket. */
  async function enrollAgent(
    deviceId = "dev-win01abcdef",
    agentSecret = "agent-secret-0123456789abcdef0123456789",
    enrollKey?: string,
  ) {
    const pair = createSocketPair();
    pair.server.accept();
    bridge(deviceId).attachSocket(pair.server, { deviceId, enrolling: true });
    const reply = Promise.race([waitForMessage(pair.client, "paired"), waitForMessage(pair.client, "pair_error")]);
    pair.client.send(JSON.stringify({ type: "pair_init", agentSecret, ...(enrollKey ? { enrollKey } : {}) }));
    const message = await reply;
    return { pair, message, token: message.token as string, deviceId, agentSecret };
  }

  /** Makes the mock desktop answer tools/list and tools/call like the real CLI. */
  function answerLikeDesktop(client: MockSocket) {
    const state = { calls: 0, replyToCalls: true, replyToPings: true };
    client.addEventListener("message", (ev: { data: string }) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === "ping" && state.replyToPings) client.send(JSON.stringify({ type: "pong", ts: msg.ts }));
      if (msg.type === "list_tools") {
        client.send(JSON.stringify({
          type: "tools_list",
          requestId: msg.requestId,
          rpcId: msg.rpcId,
          tools: [
            { name: "get_premiere_state", description: "Read state", inputSchema: { type: "object", properties: { verbose: { type: "boolean" } } } },
            { name: "execute_extendscript", description: "should never be listed", inputSchema: { type: "object" } },
          ],
        }));
      }
      if (msg.type === "rpc_request" && state.replyToCalls) {
        state.calls++;
        client.send(JSON.stringify({
          type: "rpc_response",
          requestId: msg.requestId,
          rpcId: msg.rpcId,
          result: { structuredContent: { ok: true, tool: msg.tool, count: state.calls }, content: [{ type: "text", text: `ok:${state.calls}` }] },
        }));
      }
    });
    return state;
  }

  return { env, directoryStorage, forwardedToBridge, bridge, enrollAgent, answerLikeDesktop };
}

describe("Cloudflare relay Worker + Durable Objects", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-06T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("enrolls a new PC over its socket, returns a Grok token once, and stores only hashes", async () => {
    const harness = createHarness();
    const { message, token, agentSecret } = await harness.enrollAgent();
    expect(message.type).toBe("paired");
    expect(token).toMatch(/^slm_dev_/);
    expect(new Date(message.expiresAt).getTime() - Date.now()).toBe(90 * 24 * 60 * 60 * 1000);
    expect(harness.directoryStorage.rawValues()).not.toContain(token);
    expect(harness.directoryStorage.rawValues()).not.toContain(agentSecret);
  });

  it("refuses to re-enroll an existing device id (no takeover)", async () => {
    const harness = createHarness();
    await harness.enrollAgent("dev-victim1234");
    const attacker = await harness.enrollAgent("dev-victim1234", "attacker-secret-0123456789abcdef0123");
    expect(attacker.message.type).toBe("pair_error");

    // At the edge, pair mode for a registered device is refused before any socket swap.
    const res = await worker.fetch(agentWsRequest("dev-victim1234", { pair: true }), harness.env);
    expect(res.status).toBe(409);
  });

  it("requires the team enroll key when the relay sets one", async () => {
    const harness = createHarness({ RELAY_ENROLL_KEY: "team-key-123" });
    const noKey = await harness.enrollAgent("dev-nokey12345");
    expect(noKey.message.type).toBe("pair_error");
    const withKey = await harness.enrollAgent("dev-withkey1234", undefined, "team-key-123");
    expect(withKey.message.type).toBe("paired");
  });

  it("gates the agent socket: secret header for reconnects, no spoofed enrolling header", async () => {
    const harness = createHarness();
    const { deviceId, agentSecret } = await harness.enrollAgent();

    expect((await worker.fetch(agentWsRequest(deviceId), harness.env)).status).toBe(401);
    expect((await worker.fetch(agentWsRequest(deviceId, { secret: "wrong-secret" }), harness.env)).status).toBe(401);
    expect((await worker.fetch(agentWsRequest("not-a-device"), harness.env)).status).toBe(400);

    harness.forwardedToBridge.length = 0;
    await worker.fetch(agentWsRequest(deviceId, { secret: agentSecret, extra: { "x-relay-enrolling": "1" } }), harness.env);
    const forwarded = harness.forwardedToBridge.at(-1)!;
    expect(new URL(forwarded.url).pathname).toBe("/agent/ws");
    expect(forwarded.headers.get("x-relay-enrolling")).toBeNull();
  });

  it("enforces Host/Origin allow-list, bearer auth, and body size", async () => {
    const harness = createHarness();
    const { token } = await harness.enrollAgent();

    const badHost = await worker.fetch(new Request("https://evil.rebind.test/mcp", {
      method: "POST",
      headers: { Host: "evil.rebind.test", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
    }), harness.env);
    expect(badHost.status).toBe(403);

    const badOrigin = await worker.fetch(
      mcpRequest(token, { jsonrpc: "2.0", id: 1, method: "initialize" }, { Origin: "https://attacker.example" }),
      harness.env,
    );
    expect(badOrigin.status).toBe(403);

    const unauth = await worker.fetch(mcpRequest(null, { jsonrpc: "2.0", id: 1, method: "tools/list" }), harness.env);
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("www-authenticate")).toBe("Bearer");

    const oversized = await worker.fetch(mcpRequest(token, "x".repeat(200_000)), harness.env);
    expect(oversized.status).toBe(413);
  });

  it("speaks Streamable HTTP the way Grok expects", async () => {
    const harness = createHarness();
    const { token } = await harness.enrollAgent();

    const init = await worker.fetch(mcpRequest(token, {
      jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {} },
    }), harness.env);
    const initJson = await init.json() as any;
    expect(initJson.result.protocolVersion).toBe("2025-03-26");
    expect(initJson.result.capabilities.tools).toBeDefined();
    expect(initJson.result.instructions).toContain("verify_premiere_connection");

    const unknownVersion = await (await worker.fetch(mcpRequest(token, {
      jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" },
    }), harness.env)).json() as any;
    expect(unknownVersion.result.protocolVersion).toBe("2025-11-25");

    const notification = await worker.fetch(mcpRequest(token, { jsonrpc: "2.0", method: "notifications/initialized" }), harness.env);
    expect(notification.status).toBe(202);
    expect(await notification.text()).toBe("");

    const getMcp = await worker.fetch(new Request(MCP_URL, { method: "GET", headers: { Host: HOST, Authorization: `Bearer ${token}` } }), harness.env);
    expect(getMcp.status).toBe(405);
  });

  it("lists the desktop's real tool schemas, filtered to the VOM allowlist", async () => {
    const harness = createHarness();
    const { token, pair } = await harness.enrollAgent();
    harness.answerLikeDesktop(pair.client);

    const list = await (await worker.fetch(mcpRequest(token, { jsonrpc: "2.0", id: 5, method: "tools/list" }), harness.env)).json() as any;
    expect(list.id).toBe(5);
    const names = list.result.tools.map((tool: { name: string }) => tool.name);
    expect(names).toEqual(["get_premiere_state"]);
    expect(list.result.tools[0].inputSchema.properties.verbose.type).toBe("boolean");
  });

  it("says the PC is offline instead of hanging when no desktop is connected", async () => {
    const harness = createHarness();
    const { token, pair } = await harness.enrollAgent();
    pair.client.close(1000, "user closed");

    const list = await (await worker.fetch(mcpRequest(token, { jsonrpc: "2.0", id: 6, method: "tools/list" }), harness.env)).json() as any;
    expect(list.error.message).toContain("offline");
    const call = await (await worker.fetch(mcpRequest(token, {
      jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "get_premiere_state", arguments: {} },
    }), harness.env)).json() as any;
    expect(call.error.message).toContain("offline");
  });

  it("blocks non-VOM and raw-script tools at the edge without touching the socket", async () => {
    const harness = createHarness();
    const { token, pair } = await harness.enrollAgent();
    const sentBefore = pair.server.sent.length;
    for (const name of ["execute_extendscript", "send_raw_script", "evaluate_expression", "delete_project_items"]) {
      const res = await (await worker.fetch(mcpRequest(token, {
        jsonrpc: "2.0", id: 3, method: "tools/call", params: { name, arguments: {} },
      }), harness.env)).json() as any;
      expect(res.error.code).toBe(-32601);
    }
    expect(pair.server.sent.length).toBe(sentBefore);
    expect(VOM_RELAY_ALLOWLIST.has("execute_extendscript")).toBe(false);
  });

  it("forwards tools/call, replays only explicit Idempotency-Keys, times out at 30 s, and drops dead sockets", async () => {
    const harness = createHarness();
    const { token, pair } = await harness.enrollAgent();
    const desktop = harness.answerLikeDesktop(pair.client);
    const call = (id: number, headers: Record<string, string> = {}) => worker.fetch(mcpRequest(token, {
      jsonrpc: "2.0", id, method: "tools/call", params: { name: "get_premiere_state", arguments: {} },
    }, headers), harness.env);

    // Same JSON-RPC id twice without a key: both run (ids repeat across Grok sessions).
    expect(((await (await call(1)).json()) as any).result.structuredContent.count).toBe(1);
    expect(((await (await call(1)).json()) as any).result.structuredContent.count).toBe(2);

    // Explicit key: retry within 60 s replays, after 60 s runs again.
    expect(((await (await call(10, { "Idempotency-Key": "k1" })).json()) as any).result.structuredContent.count).toBe(3);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(((await (await call(11, { "Idempotency-Key": "k1" })).json()) as any).result.structuredContent.count).toBe(3);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(((await (await call(12, { "Idempotency-Key": "k1" })).json()) as any).result.structuredContent.count).toBe(4);

    desktop.replyToCalls = false;
    const pending = call(13);
    for (let step = 0; step < 35; step++) await vi.advanceTimersByTimeAsync(1_000);
    const timedOut = await (await pending).json() as any;
    expect(timedOut.error.code).toBe(-32000);
    expect(timedOut.error.message).toContain("30 s");

    desktop.replyToPings = false;
    for (let step = 0; step < 25; step++) await vi.advanceTimersByTimeAsync(1_000);
    expect(pair.server.closedCode).toBe(4000);
  });

  it("revokes the token and the device secret, and closes the live socket", async () => {
    const harness = createHarness();
    const { token, pair, deviceId, agentSecret } = await harness.enrollAgent("dev-revoke1234");

    const revokeRes = await worker.fetch(new Request(`https://${HOST}/devices/revoke`, {
      method: "POST",
      headers: { Host: HOST, "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId, agentSecret }),
    }), harness.env);
    expect(revokeRes.status).toBe(200);
    expect(pair.server.closedCode).toBe(4001);

    expect((await worker.fetch(mcpRequest(token, { jsonrpc: "2.0", id: 99, method: "tools/list" }), harness.env)).status).toBe(401);
    expect((await worker.fetch(agentWsRequest(deviceId, { secret: agentSecret }), harness.env)).status).toBe(401);
    expect((await worker.fetch(agentWsRequest(deviceId, { pair: true }), harness.env)).status).toBe(409);
  });

  it("works when Cloudflare passes env as a plain object (production constructor shape)", async () => {
    const env = { RELAY_PUBLIC_URL: `https://${HOST}` } as unknown as RelayEnv;
    const directory = new PairingDirectoryDO({ storage: new MemoryStorage() }, env);
    const res = await directory.fetch(new Request("https://relay.internal/enroll", {
      method: "POST",
      body: JSON.stringify({ deviceId: "dev-prodshape12", agentSecret: "a".repeat(48) }),
    }));
    expect(res.status).toBe(200);
    expect(() => new DeviceBridgeDO({ storage: new MemoryStorage() }, env)).not.toThrow();
  });

  it("expires tokens after the configured lifetime", async () => {
    const harness = createHarness({ TOKEN_TTL_SECONDS: "60" });
    const { token, pair } = await harness.enrollAgent();
    harness.answerLikeDesktop(pair.client);
    expect((await worker.fetch(mcpRequest(token, { jsonrpc: "2.0", id: 1, method: "ping" }), harness.env)).status).toBe(200);
    await vi.advanceTimersByTimeAsync(61_000);
    expect((await worker.fetch(mcpRequest(token, { jsonrpc: "2.0", id: 2, method: "ping" }), harness.env)).status).toBe(401);
  });
});
