import { randomBytes, randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import type { ScopedVomRunner } from "./scoped-tool-runner.js";

export interface RelayClientSocket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(event: "open" | "message" | "close" | "error", listener: (ev: any) => void): void;
}

export interface RelayPairedInfo {
  deviceId: string;
  token: string;
  tokenId?: string;
  expiresAt?: string;
}

export interface RelayAgentSessionOptions {
  relayUrl: string;
  deviceId?: string;
  agentSecret?: string;
  /** First run for this device: enroll it and receive a Grok token. */
  pairMode?: boolean;
  /** Team invite key, when the relay admin set RELAY_ENROLL_KEY. */
  enrollKey?: string;
  executor: Pick<ScopedVomRunner, "allowedTools" | "call" | "listTools">;
  createSocket?: (wsUrl: string, headers: Record<string, string>) => RelayClientSocket;
  onPaired?: (info: RelayPairedInfo) => void;
  onStatus?: (status: string) => void;
  onError?: (error: Error) => void;
  randomFn?: () => number;
}

const MIN_RECONNECT_MS = 1_000;
const MAX_RECONNECT_MS = 30_000;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** Close codes that mean "retrying will not help": stop and tell the user. */
export const FATAL_CLOSE_CODES: ReadonlyMap<number, string> = new Map([
  [4001, "revoked"],
  [4003, "pairing-failed"],
  [4400, "rejected"],
  [4401, "unauthorized"],
  [4403, "forbidden"],
  [4409, "already-paired"],
]);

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

/** https://relay.example.dev[/anything] -> https://relay.example.dev/mcp (the URL Grok calls). */
export function relayMcpUrl(relayUrl: string): string {
  const parsed = new URL(relayUrl.trim().replace(/^wss:/i, "https:").replace(/^ws:/i, "http:"));
  return `${parsed.protocol}//${parsed.host}/mcp`;
}

/** https://relay.example.dev -> https://relay.example.dev (HTTP base for revoke calls). */
export function relayHttpBase(relayUrl: string): string {
  const parsed = new URL(relayUrl.trim().replace(/^wss:/i, "https:").replace(/^ws:/i, "http:"));
  return `${parsed.protocol}//${parsed.host}`;
}

function toRelayWsBase(relayUrl: string): string {
  const normalized = relayUrl.trim().replace(/\/+$/, "");
  if (normalized.startsWith("https://")) return `wss://${normalized.slice("https://".length)}`;
  if (normalized.startsWith("http://")) return `ws://${normalized.slice("http://".length)}`;
  return normalized;
}

export function newDeviceId(): string {
  return `dev-${randomBytes(16).toString("hex")}`;
}

export function newAgentSecret(): string {
  return randomBytes(32).toString("hex");
}

/**
 * Real socket on the `ws` package. Node's built-in WebSocket cannot send headers
 * and is not on by default in Node 20, so the device secret would never arrive.
 * An HTTP refusal during the upgrade becomes close code 4000 + status (e.g. 4401).
 */
function defaultCreateSocket(wsUrl: string, headers: Record<string, string>): RelayClientSocket {
  const ws = new WebSocket(wsUrl, { headers, handshakeTimeout: 15_000 });
  const closeListeners: Array<(ev: any) => void> = [];
  let refusedStatus: number | null = null;
  ws.on("unexpected-response", (_req, res) => {
    refusedStatus = res.statusCode ?? 400;
    res.resume();
    ws.terminate();
  });
  ws.on("close", (code, reason) => {
    const ev = refusedStatus !== null
      ? { code: 4000 + Math.min(refusedStatus, 999), reason: `HTTP ${refusedStatus}` }
      : { code, reason: reason.toString() };
    for (const listener of closeListeners) listener(ev);
  });
  return {
    send: (data) => ws.send(data),
    close: (code, reason) => ws.close(code, reason),
    addEventListener: (event, listener) => {
      if (event === "close") closeListeners.push(listener);
      else if (event === "open") ws.on("open", () => listener({}));
      else if (event === "message") ws.on("message", (data) => listener({ data: data.toString() }));
      else ws.on("error", (error) => listener({ error }));
    },
  };
}

export class RelayAgentSession {
  readonly deviceId: string;
  readonly agentSecret: string;
  private readonly wsBase: string;
  private pairPending: boolean;
  private socket: RelayClientSocket | null = null;
  private stopped = false;
  private attempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly options: RelayAgentSessionOptions) {
    this.deviceId = options.deviceId ?? newDeviceId();
    this.agentSecret = options.agentSecret ?? newAgentSecret();
    this.pairPending = Boolean(options.pairMode);
    const base = new URL(validateRelayWebSocketUrl(toRelayWsBase(options.relayUrl)));
    base.pathname = "/agent/ws";
    base.search = "";
    base.hash = "";
    this.wsBase = base.toString();
  }

  /** The URL for the next dial. Pair mode is asked for only until pairing succeeds. */
  get wsUrl(): string {
    const url = new URL(this.wsBase);
    url.searchParams.set("deviceId", this.deviceId);
    if (this.pairPending) url.searchParams.set("mode", "pair");
    return url.toString();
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
    const factory = this.options.createSocket ?? defaultCreateSocket;
    // The secret travels only in a header, never in the URL (URLs end up in logs).
    const ws = factory(this.wsUrl, { "x-agent-secret": this.agentSecret });
    this.socket = ws;

    ws.addEventListener("open", () => {
      this.attempt = 0;
      this.options.onStatus?.("connected");
      if (this.pairPending) {
        ws.send(JSON.stringify({
          type: "pair_init",
          agentSecret: this.agentSecret,
          ...(this.options.enrollKey ? { enrollKey: this.options.enrollKey } : {}),
        }));
      }
    });
    ws.addEventListener("message", (event) => {
      void this.handleMessage(ws, String(event.data ?? ""));
    });
    ws.addEventListener("error", () => {
      this.options.onError?.(new Error("Relay connection error (will retry)."));
    });
    ws.addEventListener("close", (event) => {
      if (this.socket === ws) this.socket = null;
      const code = typeof event?.code === "number" ? event.code : 1006;
      const fatal = FATAL_CLOSE_CODES.get(code);
      if (this.stopped || fatal) {
        this.stopped = true;
        this.options.onStatus?.(fatal ?? "stopped");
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

  private reply(ws: RelayClientSocket, message: Record<string, unknown>): void {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // Socket closed mid-reply; the relay times the call out cleanly.
    }
  }

  private async handleMessage(ws: RelayClientSocket, raw: string): Promise<void> {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    if (msg.type === "ping") {
      this.reply(ws, { type: "pong", ts: msg.ts });
      return;
    }

    if (msg.type === "paired" && typeof msg.token === "string") {
      this.pairPending = false;
      this.options.onPaired?.({
        deviceId: this.deviceId,
        token: msg.token,
        tokenId: typeof msg.tokenId === "string" ? msg.tokenId : undefined,
        expiresAt: typeof msg.expiresAt === "string" ? msg.expiresAt : undefined,
      });
      return;
    }

    if (msg.type === "pair_error") {
      this.options.onError?.(new Error(`Pairing failed: ${String(msg.error ?? "unknown error")}`));
      this.stop();
      this.options.onStatus?.("pairing-failed");
      return;
    }

    const requestId = typeof msg.requestId === "string" ? msg.requestId : randomUUID();

    if (msg.type === "list_tools") {
      const tools = this.options.executor.listTools()
        .filter((tool) => this.options.executor.allowedTools.has(tool.name));
      this.reply(ws, { type: "tools_list", rpcId: msg.rpcId ?? null, requestId, tools });
      return;
    }

    if (msg.type === "rpc_request") {
      const tool = typeof msg.tool === "string" ? msg.tool : "";
      if (!this.options.executor.allowedTools.has(tool)) {
        this.reply(ws, {
          type: "rpc_response",
          rpcId: msg.rpcId ?? null,
          requestId,
          error: { code: -32601, message: `Tool '${tool}' is not permitted on this PC.` },
        });
        return;
      }
      const outcome = await this.options.executor.call(tool, msg.arguments ?? {}, {
        requestId,
        deviceId: this.deviceId,
        transport: "relay",
      });
      this.reply(ws, {
        type: "rpc_response",
        rpcId: msg.rpcId ?? null,
        requestId,
        result: {
          structuredContent: outcome.structuredContent,
          content: outcome.content,
          ...(outcome.ok ? {} : { isError: true }),
        },
      });
    }
  }
}
