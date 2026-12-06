import type {
  RelayDurableObjectState,
  RelayEnv,
  RelayWebSocket,
} from "./cf-types.js";
import { jsonRpcError, jsonRpcOk } from "./protocol.js";
import {
  VOM_RELAY_ALLOWLIST,
  constantTimeEqual,
  generateDeviceToken,
  sha256Hex,
} from "./security.js";

export const HEARTBEAT_INTERVAL_MS = 15_000;
export const PONG_TIMEOUT_MS = 5_000;
export const CALL_TIMEOUT_MS = 30_000;
export const LIST_TIMEOUT_MS = 10_000;
export const IDEMPOTENCY_TTL_MS = 60_000;
/** Default Grok token lifetime: 90 days. Revoke any time with `devices revoke` or `connect --pair`. */
export const DEFAULT_TOKEN_TTL_SECONDS = 90 * 24 * 60 * 60;
export const DEVICE_ID_PATTERN = /^dev-[A-Za-z0-9_-]{8,64}$/;
export const MIN_AGENT_SECRET_LENGTH = 32;

interface AgentRecord {
  agentSecretHash: string;
  enrolledAt: number;
}

interface TokenRecord {
  deviceId: string;
  tokenId: string;
  agentSecretHash: string;
  createdAt: number;
  expiresAt: number;
  revoked: boolean;
}

interface CachedCallResult {
  expiresAt: number;
  status: number;
  body: string;
}

interface PendingRpcCall {
  resolve: (response: Response) => void;
  timer: ReturnType<typeof setTimeout>;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** Cloudflare passes `env` as an object; tests may pass a getter. Accept both. */
type EnvSource = RelayEnv | (() => RelayEnv);
function envGetter(source: EnvSource): () => RelayEnv {
  return typeof source === "function" ? source : () => source;
}

/**
 * Global directory of enrolled desktop agents and the Grok tokens minted for them.
 * Secrets and tokens are stored only as SHA-256 hashes.
 */
export class PairingDirectoryDO {
  private readonly getEnv: () => RelayEnv;

  constructor(
    private readonly state: RelayDurableObjectState,
    env: EnvSource,
  ) {
    this.getEnv = envGetter(env);
  }

  private tokenTtlMs(): number {
    const raw = this.getEnv().TOKEN_TTL_SECONDS;
    const parsed = typeof raw === "string" ? Number(raw) : DEFAULT_TOKEN_TTL_SECONDS;
    if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_TOKEN_TTL_SECONDS * 1000;
    return parsed * 1000;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const now = Date.now();
    if (request.method !== "POST") return json({ error: "Not found" }, 404);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const deviceId = typeof body.deviceId === "string" ? body.deviceId.trim() : "";

    if (url.pathname === "/agent-status") {
      const stored = deviceId ? await this.state.storage.get<AgentRecord>(`agent:${deviceId}`) : undefined;
      return json({ registered: Boolean(stored) });
    }

    if (url.pathname === "/enroll") {
      const agentSecret = typeof body.agentSecret === "string" ? body.agentSecret : "";
      const enrollKey = typeof body.enrollKey === "string" ? body.enrollKey : "";
      const requiredKey = this.getEnv().RELAY_ENROLL_KEY;
      if (typeof requiredKey === "string" && requiredKey !== "") {
        const [given, expected] = await Promise.all([sha256Hex(enrollKey), sha256Hex(requiredKey)]);
        if (!constantTimeEqual(given, expected)) {
          return json({ error: "This relay needs a team enroll key. Ask your admin, then run connect --pair --key <key>." }, 403);
        }
      }
      if (!DEVICE_ID_PATTERN.test(deviceId) || agentSecret.length < MIN_AGENT_SECRET_LENGTH) {
        return json({ error: "Invalid deviceId or agentSecret." }, 400);
      }
      // A device id is enrolled exactly once. Nobody can re-enroll (take over) an existing device.
      if (await this.state.storage.get<AgentRecord>(`agent:${deviceId}`)) {
        return json({ error: "Device is already enrolled." }, 409);
      }
      const agentSecretHash = await sha256Hex(agentSecret);
      await this.state.storage.put<AgentRecord>(`agent:${deviceId}`, { agentSecretHash, enrolledAt: now });

      const token = generateDeviceToken();
      const tokenHash = await sha256Hex(token);
      const tokenId = tokenHash.slice(0, 12);
      const expiresAt = now + this.tokenTtlMs();
      await this.state.storage.put<TokenRecord>(`token:${tokenHash}`, {
        deviceId,
        tokenId,
        agentSecretHash,
        createdAt: now,
        expiresAt,
        revoked: false,
      });
      await this.state.storage.put(`device_tokens:${deviceId}`, [tokenHash]);
      return json({ deviceId, tokenId, token, expiresAt: new Date(expiresAt).toISOString() });
    }

    if (url.pathname === "/verify-token") {
      const token = typeof body.token === "string" ? body.token : "";
      if (!token) return json({ valid: false }, 401);
      const record = await this.state.storage.get<TokenRecord>(`token:${await sha256Hex(token)}`);
      if (!record || record.revoked || record.expiresAt <= now) {
        return json({ valid: false }, 401);
      }
      return json({ valid: true, deviceId: record.deviceId, tokenId: record.tokenId });
    }

    if (url.pathname === "/verify-agent") {
      const agentSecret = typeof body.agentSecret === "string" ? body.agentSecret : "";
      const stored = deviceId ? await this.state.storage.get<AgentRecord>(`agent:${deviceId}`) : undefined;
      if (!stored || !agentSecret) return json({ valid: false }, 401);
      if (!constantTimeEqual(stored.agentSecretHash, await sha256Hex(agentSecret))) {
        return json({ valid: false }, 401);
      }
      return json({ valid: true, deviceId });
    }

    if (url.pathname === "/revoke") {
      if (!deviceId) return json({ error: "deviceId required." }, 400);
      const hashes = (await this.state.storage.get<string[]>(`device_tokens:${deviceId}`)) ?? [];
      for (const hash of hashes) {
        const record = await this.state.storage.get<TokenRecord>(`token:${hash}`);
        if (record) {
          record.revoked = true;
          await this.state.storage.put(`token:${hash}`, record);
        }
      }
      // Revoking also retires the device id, so its desktop secret stops working too.
      await this.state.storage.put<AgentRecord>(`agent:${deviceId}`, { agentSecretHash: "revoked", enrolledAt: now });
      return json({ revoked: true, deviceId });
    }

    return json({ error: "Not found" }, 404);
  }
}

/**
 * One instance per desktop device. Holds that device's outbound WebSocket and
 * forwards Grok's tools/list and tools/call to it.
 */
export class DeviceBridgeDO {
  private activeSocket: RelayWebSocket | null = null;
  private connectedDeviceId: string | null = null;
  private enrolling = false;
  private pendingCalls = new Map<string, PendingRpcCall>();
  private idempotencyCache = new Map<string, CachedCallResult>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly getEnv: () => RelayEnv;

  constructor(
    private readonly state: RelayDurableObjectState,
    env: EnvSource,
  ) {
    this.getEnv = envGetter(env);
  }

  attachSocket(ws: RelayWebSocket, auth: { deviceId: string; enrolling?: boolean }): void {
    this.cleanupSocket(1001, "Replaced by newer connection");
    this.activeSocket = ws;
    this.connectedDeviceId = auth.deviceId;
    this.enrolling = Boolean(auth.enrolling);

    this.heartbeatTimer = setInterval(() => {
      if (!this.activeSocket) return;
      const ts = Date.now();
      try {
        this.activeSocket.send(JSON.stringify({ type: "ping", ts }));
      } catch {
        this.cleanupSocket(4000, "Heartbeat send failure");
        return;
      }
      if (this.pongTimer) clearTimeout(this.pongTimer);
      this.pongTimer = setTimeout(() => {
        this.cleanupSocket(4000, "Heartbeat pong timeout");
      }, PONG_TIMEOUT_MS);
    }, HEARTBEAT_INTERVAL_MS);

    ws.addEventListener("message", (event) => {
      void this.onSocketMessage(ws, String(event.data ?? ""));
    });
    ws.addEventListener("close", () => {
      if (this.activeSocket === ws) {
        this.cleanupSocket(1000, "Closed");
      }
    });
  }

  private cleanupSocket(code: number, reason: string): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.pongTimer) {
      clearTimeout(this.pongTimer);
      this.pongTimer = null;
    }
    const existing = this.activeSocket;
    this.activeSocket = null;
    this.enrolling = false;
    if (existing) {
      try {
        existing.close(code, reason);
      } catch {
        // Ignore already-closed sockets
      }
    }
    for (const [reqId, pending] of this.pendingCalls.entries()) {
      clearTimeout(pending.timer);
      pending.resolve(jsonRpcError(null, -32000, "Your editing PC disconnected before it replied."));
      this.pendingCalls.delete(reqId);
    }
  }

  private async onSocketMessage(ws: RelayWebSocket, raw: string): Promise<void> {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    if (msg.type === "pong") {
      if (this.pongTimer) {
        clearTimeout(this.pongTimer);
        this.pongTimer = null;
      }
      return;
    }
    if (msg.type === "pair_init") {
      if (!this.enrolling || ws !== this.activeSocket) {
        ws.send(JSON.stringify({ type: "pair_error", error: "This connection is not in pairing mode." }));
        return;
      }
      this.enrolling = false;
      const dir = this.getEnv().PAIRING_DIRECTORY.get(this.getEnv().PAIRING_DIRECTORY.idFromName("global"));
      const enrollRes = await dir.fetch("https://relay.internal/enroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: this.connectedDeviceId,
          agentSecret: typeof msg.agentSecret === "string" ? msg.agentSecret : "",
          enrollKey: typeof msg.enrollKey === "string" ? msg.enrollKey : "",
        }),
      });
      const enrolled = await enrollRes.json() as {
        token?: string; tokenId?: string; expiresAt?: string; deviceId?: string; error?: string;
      };
      if (!enrollRes.ok || !enrolled.token) {
        ws.send(JSON.stringify({ type: "pair_error", error: enrolled.error ?? "Pairing failed." }));
        this.cleanupSocket(4003, "Pairing failed");
        return;
      }
      ws.send(JSON.stringify({
        type: "paired",
        deviceId: enrolled.deviceId,
        token: enrolled.token,
        tokenId: enrolled.tokenId,
        expiresAt: enrolled.expiresAt,
      }));
      return;
    }
    if (msg.type === "tools_list") {
      const requestId = typeof msg.requestId === "string" ? msg.requestId : "";
      const pending = this.pendingCalls.get(requestId);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pendingCalls.delete(requestId);
      const tools = Array.isArray(msg.tools) ? msg.tools : [];
      // The edge never advertises a tool it would refuse to forward.
      const allowed = tools.filter((tool) =>
        tool && typeof tool === "object" && VOM_RELAY_ALLOWLIST.has(String((tool as { name?: unknown }).name)));
      pending.resolve(jsonRpcOk(msg.rpcId as string | number | undefined, { tools: allowed }));
      return;
    }
    if (msg.type === "rpc_response") {
      const requestId = typeof msg.requestId === "string" ? msg.requestId : "";
      const pending = this.pendingCalls.get(requestId);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pendingCalls.delete(requestId);
      if (msg.error && typeof msg.error === "object") {
        const errObj = msg.error as { code?: number; message?: string };
        pending.resolve(jsonRpcError(msg.rpcId as string | number | undefined, errObj.code ?? -32000, errObj.message ?? "Tool failed"));
        return;
      }
      pending.resolve(jsonRpcOk(msg.rpcId as string | number | undefined, msg.result));
    }
  }

  private offline(rpcId: string | number | null | undefined): Response {
    return jsonRpcError(
      rpcId,
      -32000,
      "Your editing PC is offline. Open Premiere Pro and run 'scale-one-lab-mcp connect' on that PC, then try again.",
    );
  }

  private sendAndWait(
    rpcId: string | number | null | undefined,
    message: Record<string, unknown>,
    timeoutMs: number,
    timeoutMessage: string,
  ): Promise<Response> {
    const requestId = crypto.randomUUID();
    return new Promise<Response>((resolve) => {
      const timer = setTimeout(() => {
        this.pendingCalls.delete(requestId);
        resolve(jsonRpcError(rpcId, -32000, timeoutMessage));
      }, timeoutMs);
      this.pendingCalls.set(requestId, { timer, resolve });
      this.activeSocket!.send(JSON.stringify({ ...message, rpcId: rpcId ?? null, requestId }));
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const now = Date.now();

    if (url.pathname === "/disconnect" && request.method === "POST") {
      this.cleanupSocket(4001, "Credential revoked");
      return json({ disconnected: true });
    }

    if (url.pathname === "/list" && request.method === "POST") {
      const payload = await request.json() as { rpcId?: string | number | null };
      if (!this.activeSocket || this.enrolling) return this.offline(payload.rpcId);
      return this.sendAndWait(
        payload.rpcId,
        { type: "list_tools" },
        LIST_TIMEOUT_MS,
        "Your editing PC did not answer the tool list in time.",
      );
    }

    if (url.pathname === "/call" && request.method === "POST") {
      const payload = await request.json() as {
        rpcId?: string | number | null;
        idempotencyKey?: string;
        tool: string;
        arguments: Record<string, unknown>;
      };
      if (!VOM_RELAY_ALLOWLIST.has(payload.tool)) {
        return jsonRpcError(payload.rpcId, -32601, `Tool '${payload.tool}' is not permitted on the remote VOM relay.`);
      }

      for (const [key, cached] of this.idempotencyCache.entries()) {
        if (cached.expiresAt <= now) this.idempotencyCache.delete(key);
      }
      // Only an explicit Idempotency-Key replays a stored reply. JSON-RPC ids repeat
      // across sessions, so they must never be used as a replay key.
      const cacheKey = payload.idempotencyKey ? `${payload.tool}:${payload.idempotencyKey}` : "";
      const cachedHit = cacheKey ? this.idempotencyCache.get(cacheKey) : undefined;
      if (cachedHit) {
        return new Response(cachedHit.body, {
          status: cachedHit.status,
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
      }

      if (!this.activeSocket || this.enrolling) return this.offline(payload.rpcId);

      const response = await this.sendAndWait(
        payload.rpcId,
        { type: "rpc_request", tool: payload.tool, arguments: payload.arguments },
        CALL_TIMEOUT_MS,
        "Your editing PC did not finish in 30 s. Check Premiere, then ask again.",
      );
      const bodyText = await response.text();
      if (cacheKey) {
        this.idempotencyCache.set(cacheKey, {
          expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
          status: response.status,
          body: bodyText,
        });
      }
      return new Response(bodyText, {
        status: response.status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    if (url.pathname === "/agent/ws") {
      const pairConstructor = (globalThis as { WebSocketPair?: new () => [RelayWebSocket, RelayWebSocket] }).WebSocketPair;
      if (!pairConstructor) {
        return json({ error: "WebSocketPair unavailable in test runtime without upgrade." }, 501);
      }
      const [client, server] = new pairConstructor();
      const deviceId = url.searchParams.get("deviceId") ?? "";
      // The Worker sets this internal header only after it has checked the device is new.
      const enrolling = request.headers.get("x-relay-enrolling") === "1";
      server.accept();
      this.attachSocket(server, { deviceId, enrolling });
      return new Response(null, { status: 101, webSocket: client } as ResponseInit & { webSocket: unknown });
    }

    return json({ error: "Not found" }, 404);
  }
}
