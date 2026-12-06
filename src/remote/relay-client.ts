import { randomBytes, randomUUID } from "node:crypto";
import type { ScopedVomRunner } from "./scoped-tool-runner.js";

export interface RelayClientSocket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(event: "open" | "message" | "close" | "error", listener: (ev: any) => void): void;
}

export interface RelayAgentSessionOptions {
  relayUrl: string;
  deviceId?: string;
  agentSecret?: string;
  pairMode?: boolean;
  executor: Pick<ScopedVomRunner, "allowedTools" | "call">;
  createSocket?: (wsUrl: string, headers: Record<string, string>) => RelayClientSocket;
  onPairingCode?: (code: string, expiresAt: string) => void;
  onStatus?: (status: string) => void;
  onError?: (error: Error) => void;
  randomFn?: () => number;
}

const MIN_RECONNECT_MS = 1_000;
const MAX_RECONNECT_MS = 30_000;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

export function computeReconnectDelayMs(attempt: number, randomFn: () => number = Math.random): number {
  const safeAttempt = Math.max(0, Math.min(16, Math.floor(attempt)));
  const cap = Math.min(MAX_RECONNECT_MS, MIN_RECONNECT_MS * 2 ** safeAttempt);
  const ratio = Math.max(0, Math.min(1, randomFn()));
  return Math.round(cap * ratio);
}

export function validateRelayWebSocketUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Relay URL must be a valid WebSocket URL starting with wss://.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Relay URL must not embed credentials.");
  }
  if (parsed.protocol === "wss:") {
    return parsed.toString();
  }
  if (parsed.protocol === "ws:" && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    return parsed.toString();
  }
  throw new Error("Relay URL must use wss:// (ws:// is allowed only for loopback addresses).");
}

function toRelayWsBase(relayUrl: string): string {
  const normalized = relayUrl.trim().replace(/\/+$/, "");
  if (normalized.startsWith("https://")) {
    return `wss://${normalized.slice("https://".length)}`;
  }
  if (normalized.startsWith("http://")) {
    return `ws://${normalized.slice("http://".length)}`;
  }
  return normalized;
}

function defaultCreateSocket(wsUrl: string): RelayClientSocket {
  const WebSocketCtor = (globalThis as { WebSocket?: new (url: string) => RelayClientSocket }).WebSocket;
  if (!WebSocketCtor) {
    throw new Error("WebSocket client is unavailable in this Node runtime.");
  }
  return new WebSocketCtor(wsUrl);
}

export class RelayAgentSession {
  readonly deviceId: string;
  readonly agentSecret: string;
  private readonly wsUrl: string;
  private socket: RelayClientSocket | null = null;
  private stopped = false;
  private attempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly options: RelayAgentSessionOptions) {
    this.deviceId = options.deviceId ?? `dev-${randomUUID().slice(0, 8)}`;
    this.agentSecret = options.agentSecret ?? randomBytes(24).toString("hex");
    const base = validateRelayWebSocketUrl(toRelayWsBase(options.relayUrl));
    const url = new URL(base);
    if (!url.pathname || url.pathname === "/") {
      url.pathname = "/agent/ws";
    }
    url.searchParams.set("deviceId", this.deviceId);
    if (options.pairMode) {
      url.searchParams.set("mode", "pair");
    }
    this.wsUrl = url.toString();
  }

  start(): void {
    this.stopped = false;
    this.connectOnce();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      try {
        this.socket.close(1000, "Client shutdown");
      } catch {
        // Ignore close errors
      }
      this.socket = null;
    }
  }

  private connectOnce(): void {
    if (this.stopped) return;
    const factory = this.options.createSocket ?? ((url) => defaultCreateSocket(url));
    const ws = factory(this.wsUrl, { "x-agent-secret": this.agentSecret });
    this.socket = ws;

    ws.addEventListener("open", () => {
      this.attempt = 0;
      this.options.onStatus?.("connected");
      if (this.options.pairMode) {
        ws.send(JSON.stringify({
          type: "pair_init",
          deviceId: this.deviceId,
          agentSecret: this.agentSecret,
        }));
      }
    });

    ws.addEventListener("message", (event) => {
      void this.handleMessage(ws, String(event.data ?? ""));
    });

    ws.addEventListener("error", () => {
      this.options.onError?.(new Error("Relay WebSocket transport error."));
    });

    ws.addEventListener("close", (event) => {
      if (this.socket === ws) {
        this.socket = null;
      }
      const code = typeof event?.code === "number" ? event.code : 1006;
      if (this.stopped || code === 4001) {
        this.options.onStatus?.(code === 4001 ? "revoked" : "stopped");
        return;
      }
      const delayMs = computeReconnectDelayMs(this.attempt++, this.options.randomFn);
      this.options.onStatus?.(`reconnecting:${delayMs}ms`);
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        this.connectOnce();
      }, delayMs);
    });
  }

  private async handleMessage(ws: RelayClientSocket, raw: string): Promise<void> {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    if (msg.type === "ping") {
      ws.send(JSON.stringify({ type: "pong", ts: msg.ts }));
      return;
    }

    if (msg.type === "pairing_code" && typeof msg.code === "string") {
      this.options.onPairingCode?.(msg.code, String(msg.expiresAt ?? ""));
      return;
    }

    if (msg.type === "rpc_request") {
      const requestId = typeof msg.requestId === "string" ? msg.requestId : randomUUID();
      const tool = typeof msg.tool === "string" ? msg.tool : "";
      if (!this.options.executor.allowedTools.has(tool)) {
        ws.send(JSON.stringify({
          type: "rpc_response",
          rpcId: msg.rpcId ?? null,
          requestId,
          error: { code: -32601, message: `Tool '${tool}' is not permitted on local VOM relay listener.` },
        }));
        return;
      }
      const outcome = await this.options.executor.call(tool, msg.arguments ?? {}, {
        requestId,
        deviceId: this.deviceId,
        transport: "relay",
      });
      if (!outcome.ok) {
        ws.send(JSON.stringify({
          type: "rpc_response",
          rpcId: msg.rpcId ?? null,
          requestId,
          result: {
            resultType: "complete",
            structuredContent: outcome.structuredContent,
            content: outcome.content,
            isError: true,
          },
        }));
        return;
      }
      ws.send(JSON.stringify({
        type: "rpc_response",
        rpcId: msg.rpcId ?? null,
        requestId,
        result: {
          resultType: "complete",
          structuredContent: outcome.structuredContent,
          content: outcome.content,
        },
      }));
    }
  }
}
