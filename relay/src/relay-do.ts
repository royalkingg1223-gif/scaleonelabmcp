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
  generatePairingCode,
  sha256Hex,
} from "./security.js";

export const HEARTBEAT_INTERVAL_MS = 15_000;
export const PONG_TIMEOUT_MS = 5_000;
export const CALL_TIMEOUT_MS = 30_000;
export const IDEMPOTENCY_TTL_MS = 60_000;
const MAX_PAIR_ATTEMPTS = 5;

interface PairingRecord {
  deviceId: string;
  agentSecretHash: string;
  expiresAt: number;
  failedAttempts: number;
  consumed: boolean;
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

export class PairingDirectoryDO {
  constructor(
    private readonly state: RelayDurableObjectState,
    private readonly getEnv: () => RelayEnv,
  ) {}

  private ttlMs(key: "PAIR_TTL_SECONDS" | "TOKEN_TTL_SECONDS", fallbackSeconds: number): number {
    const raw = this.getEnv()[key];
    const parsed = typeof raw === "string" ? Number(raw) : fallbackSeconds;
    if (!Number.isFinite(parsed) || parsed <= 0) return fallbackSeconds * 1000;
    return parsed * 1000;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const now = Date.now();

    if (url.pathname === "/pair/start" && request.method === "POST") {
      const body = await request.json() as { deviceId?: string; agentSecret?: string };
      const deviceId = typeof body.deviceId === "string" ? body.deviceId.trim() : "";
      const agentSecret = typeof body.agentSecret === "string" ? body.agentSecret : "";
      if (!deviceId || agentSecret.length < 16) {
        return new Response(JSON.stringify({ error: "Invalid deviceId or agentSecret." }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }

      const agentSecretHash = await sha256Hex(agentSecret);
      await this.state.storage.put(`agent:${deviceId}`, { agentSecretHash });

      const code = generatePairingCode();
      const codeHash = await sha256Hex(code);
      const expiresAt = now + this.ttlMs("PAIR_TTL_SECONDS", 600);
      const record: PairingRecord = {
        deviceId,
        agentSecretHash,
        expiresAt,
        failedAttempts: 0,
        consumed: false,
      };
      await this.state.storage.put(`pair:${codeHash}`, record);
      return new Response(JSON.stringify({ code, expiresAt: new Date(expiresAt).toISOString(), deviceId }), {
        status: 200,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    if (url.pathname === "/pair/claim" && request.method === "POST") {
      const body = await request.json().catch(() => ({})) as { code?: string };
      const code = typeof body.code === "string" ? body.code.trim() : "";
      if (!/^\d{6}$/.test(code)) {
        await this.recordFailedPairAttempt();
        return new Response(JSON.stringify({ error: "Invalid pairing code format." }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }

      const codeHash = await sha256Hex(code);
      const record = await this.state.storage.get<PairingRecord>(`pair:${codeHash}`);
      if (!record || record.consumed || record.expiresAt <= now || record.failedAttempts >= MAX_PAIR_ATTEMPTS) {
        await this.recordFailedPairAttempt();
        return new Response(JSON.stringify({ error: "Pairing code is invalid, expired, or locked." }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }

      record.consumed = true;
      await this.state.storage.put(`pair:${codeHash}`, record);

      const token = generateDeviceToken();
      const tokenHash = await sha256Hex(token);
      const tokenId = tokenHash.slice(0, 12);
      const expiresAt = now + this.ttlMs("TOKEN_TTL_SECONDS", 86_400);
      const tokenRecord: TokenRecord = {
        deviceId: record.deviceId,
        tokenId,
        agentSecretHash: record.agentSecretHash,
        createdAt: now,
        expiresAt,
        revoked: false,
      };
      await this.state.storage.put(`token:${tokenHash}`, tokenRecord);
      const deviceTokens = (await this.state.storage.get<string[]>(`device_tokens:${record.deviceId}`)) ?? [];
      deviceTokens.push(tokenHash);
      await this.state.storage.put(`device_tokens:${record.deviceId}`, deviceTokens);

      const publicBase = typeof this.getEnv().RELAY_PUBLIC_URL === "string" && this.getEnv().RELAY_PUBLIC_URL
        ? String(this.getEnv().RELAY_PUBLIC_URL).replace(/\/+$/, "")
        : url.origin;

      return new Response(
        JSON.stringify({
          deviceId: record.deviceId,
          tokenId,
          token,
          expiresAt: new Date(expiresAt).toISOString(),
          mcpUrl: `${publicBase}/mcp`,
        }),
        { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
      );
    }

    if (url.pathname === "/verify-token" && request.method === "POST") {
      const body = await request.json().catch(() => ({})) as { token?: string };
      const token = typeof body.token === "string" ? body.token : "";
      if (!token) {
        return new Response(JSON.stringify({ valid: false }), { status: 401 });
      }
      const tokenHash = await sha256Hex(token);
      const record = await this.state.storage.get<TokenRecord>(`token:${tokenHash}`);
      if (!record || record.revoked || record.expiresAt <= now) {
        return new Response(JSON.stringify({ valid: false }), { status: 401 });
      }
      return new Response(JSON.stringify({ valid: true, deviceId: record.deviceId, tokenId: record.tokenId }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (url.pathname === "/verify-agent" && request.method === "POST") {
      const body = await request.json().catch(() => ({})) as { deviceId?: string; agentSecret?: string };
      const deviceId = typeof body.deviceId === "string" ? body.deviceId : "";
      const agentSecret = typeof body.agentSecret === "string" ? body.agentSecret : "";
      const stored = await this.state.storage.get<{ agentSecretHash: string }>(`agent:${deviceId}`);
      if (!stored || !agentSecret) {
        return new Response(JSON.stringify({ valid: false }), { status: 401 });
      }
      const candidateHash = await sha256Hex(agentSecret);
      if (!constantTimeEqual(stored.agentSecretHash, candidateHash)) {
        return new Response(JSON.stringify({ valid: false }), { status: 401 });
      }
      return new Response(JSON.stringify({ valid: true, deviceId }), { status: 200 });
    }

    if (url.pathname === "/revoke" && request.method === "POST") {
      const body = await request.json().catch(() => ({})) as { deviceId?: string };
      const deviceId = typeof body.deviceId === "string" ? body.deviceId.trim() : "";
      if (!deviceId) {
        return new Response(JSON.stringify({ error: "deviceId required." }), { status: 400 });
      }
      const hashes = (await this.state.storage.get<string[]>(`device_tokens:${deviceId}`)) ?? [];
      for (const hash of hashes) {
        const record = await this.state.storage.get<TokenRecord>(`token:${hash}`);
        if (record) {
          record.revoked = true;
          await this.state.storage.put(`token:${hash}`, record);
        }
      }
      return new Response(JSON.stringify({ revoked: true, deviceId }), {
        status: 200,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
  }

  private async recordFailedPairAttempt(): Promise<void> {
    const entries = await this.state.storage.list<PairingRecord>({ prefix: "pair:" });
    for (const [key, record] of entries.entries()) {
      if (!record.consumed) {
        record.failedAttempts += 1;
        await this.state.storage.put(key, record);
      }
    }
  }
}

export class DeviceBridgeDO {
  private activeSocket: RelayWebSocket | null = null;
  private connectedDeviceId: string | null = null;
  private pendingCalls = new Map<string, PendingRpcCall>();
  private idempotencyCache = new Map<string, CachedCallResult>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly state: RelayDurableObjectState,
    private readonly getEnv: () => RelayEnv,
  ) {}

  attachSocket(ws: RelayWebSocket, auth: { deviceId: string; agentSecret?: string }): void {
    this.cleanupSocket(1001, "Replaced by newer connection");
    this.activeSocket = ws;
    this.connectedDeviceId = auth.deviceId;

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
    if (existing) {
      try {
        existing.close(code, reason);
      } catch {
        // Ignore already-closed sockets
      }
    }
    for (const [reqId, pending] of this.pendingCalls.entries()) {
      clearTimeout(pending.timer);
      pending.resolve(jsonRpcError(null, -32000, "Desktop agent disconnected before reply."));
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
      const deviceId = typeof msg.deviceId === "string" ? msg.deviceId : this.connectedDeviceId ?? "";
      const agentSecret = typeof msg.agentSecret === "string" ? msg.agentSecret : "";
      const dir = this.getEnv().PAIRING_DIRECTORY.get(this.getEnv().PAIRING_DIRECTORY.idFromName("global"));
      const pairRes = await dir.fetch("https://relay.internal/pair/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId, agentSecret }),
      });
      const pairData = await pairRes.json() as { code?: string; expiresAt?: string; error?: string };
      if (!pairRes.ok) {
        ws.send(JSON.stringify({ type: "pair_error", error: pairData.error ?? "Pairing failed." }));
        return;
      }
      ws.send(JSON.stringify({
        type: "pairing_code",
        deviceId,
        code: pairData.code,
        expiresAt: pairData.expiresAt,
      }));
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

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const now = Date.now();

    if (url.pathname === "/disconnect" && request.method === "POST") {
      this.cleanupSocket(4001, "Credential revoked");
      return new Response(JSON.stringify({ disconnected: true }), { status: 200 });
    }

    if (url.pathname === "/call" && request.method === "POST") {
      const payload = await request.json() as {
        rpcId?: string | number | null;
        requestId: string;
        tool: string;
        arguments: Record<string, unknown>;
      };
      if (!VOM_RELAY_ALLOWLIST.has(payload.tool)) {
        return jsonRpcError(payload.rpcId, -32601, `Tool '${payload.tool}' is not permitted on the remote VOM relay.`);
      }

      for (const [key, cached] of this.idempotencyCache.entries()) {
        if (cached.expiresAt <= now) {
          this.idempotencyCache.delete(key);
        }
      }
      const cachedHit = this.idempotencyCache.get(payload.requestId);
      if (cachedHit && cachedHit.expiresAt > now) {
        return new Response(cachedHit.body, {
          status: cachedHit.status,
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
      }

      if (!this.activeSocket) {
        return jsonRpcError(payload.rpcId, -32000, "Desktop Premiere bridge is offline. Run 'scale-one-lab-mcp connect' on your computer.");
      }

      return await new Promise<Response>((resolve) => {
        const timer = setTimeout(() => {
          this.pendingCalls.delete(payload.requestId);
          resolve(jsonRpcError(payload.rpcId, -32000, "Relay call timed out waiting for desktop Premiere bridge."));
        }, CALL_TIMEOUT_MS);

        this.pendingCalls.set(payload.requestId, {
          timer,
          resolve: (rawResponse) => {
            void rawResponse.text().then((bodyText) => {
              this.idempotencyCache.set(payload.requestId, {
                expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
                status: rawResponse.status,
                body: bodyText,
              });
              resolve(new Response(bodyText, {
                status: rawResponse.status,
                headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
              }));
            });
          },
        });

        this.activeSocket!.send(JSON.stringify({
          type: "rpc_request",
          rpcId: payload.rpcId ?? null,
          requestId: payload.requestId,
          tool: payload.tool,
          arguments: payload.arguments,
        }));
      });
    }

    if (url.pathname === "/agent/ws") {
      const pairConstructor = (globalThis as { WebSocketPair?: new () => [RelayWebSocket, RelayWebSocket] }).WebSocketPair;
      if (!pairConstructor) {
        return new Response(JSON.stringify({ error: "WebSocketPair unavailable in test runtime without upgrade." }), { status: 501 });
      }
      const [client, server] = new pairConstructor();
      const deviceId = url.searchParams.get("deviceId") ?? "default";
      server.accept();
      this.attachSocket(server, { deviceId });
      return new Response(null, { status: 101, webSocket: client } as ResponseInit & { webSocket: unknown });
    }

    return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
  }
}
