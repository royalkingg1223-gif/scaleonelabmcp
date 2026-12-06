import type { RelayEnv } from "./cf-types.js";
import {
  handleStaticRelayRpc,
  jsonRpcError,
  validateRemoteToolCall,
  type JsonRpcRequest,
} from "./protocol.js";
import { DEVICE_ID_PATTERN, DeviceBridgeDO, PairingDirectoryDO } from "./relay-do.js";
import {
  MAX_RELAY_BODY_BYTES,
  SlidingWindowRateLimiter,
  applyRelaySecurityHeaders,
  isAllowedRelayHost,
  isAllowedRelayOrigin,
} from "./security.js";

export { DeviceBridgeDO, PairingDirectoryDO };

const rateLimiter = new SlidingWindowRateLimiter();

function directoryStub(env: RelayEnv) {
  return env.PAIRING_DIRECTORY.get(env.PAIRING_DIRECTORY.idFromName("global"));
}

function bridgeStub(env: RelayEnv, deviceId: string) {
  return env.DEVICE_BRIDGE.get(env.DEVICE_BRIDGE.idFromName(deviceId));
}

function jsonResponse(body: unknown, status: number, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

async function readBoundedJson(request: Request): Promise<{ ok: true; text: string } | { ok: false; response: Response }> {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_RELAY_BODY_BYTES) {
    return { ok: false, response: jsonResponse({ error: "Request body too large" }, 413) };
  }
  return { ok: true, text: raw };
}

function finalizeResponse(response: Response): Response {
  // A 101 WebSocket upgrade response must pass through untouched.
  if (response.status === 101) return response;
  const headers = new Headers(response.headers);
  applyRelaySecurityHeaders(headers);
  return new Response(response.body, { status: response.status, headers });
}

async function postDirectory(env: RelayEnv, path: string, body: unknown): Promise<Response> {
  return directoryStub(env).fetch(`https://relay.internal${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function verifiedDeviceForBearer(request: Request, env: RelayEnv): Promise<string | null> {
  const authHeader = request.headers.get("authorization") ?? "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!bearer) return null;
  const verifyRes = await postDirectory(env, "/verify-token", { token: bearer });
  if (!verifyRes.ok) return null;
  return (await verifyRes.json() as { deviceId: string }).deviceId;
}

export default {
  async fetch(request: Request, env: RelayEnv): Promise<Response> {
    if (!isAllowedRelayHost(request, env) || !isAllowedRelayOrigin(request, env)) {
      return finalizeResponse(jsonResponse({ error: "Forbidden" }, 403));
    }

    const url = new URL(request.url);
    const clientIp = request.headers.get("cf-connecting-ip") ?? "local";
    const nowMs = Date.now();

    if (url.pathname === "/health" && request.method === "GET") {
      return finalizeResponse(jsonResponse({ ok: true, service: "scale-one-lab-premiere-relay" }, 200));
    }

    // Desktop agent dials out here. Normal mode needs the device secret header.
    // Pair mode is only allowed for a brand-new device id, so nobody can take over a paired PC.
    if (url.pathname === "/agent/ws") {
      if ((request.headers.get("upgrade") ?? "").toLowerCase() !== "websocket") {
        return finalizeResponse(jsonResponse({ error: "Expected WebSocket upgrade" }, 426));
      }
      const deviceId = url.searchParams.get("deviceId") ?? "";
      if (!DEVICE_ID_PATTERN.test(deviceId)) {
        return finalizeResponse(jsonResponse({ error: "Invalid deviceId" }, 400));
      }
      const agentSecret = request.headers.get("x-agent-secret") ?? "";
      const forwardHeaders = new Headers(request.headers);
      forwardHeaders.delete("x-relay-enrolling");

      const verifyAgent = agentSecret
        ? await postDirectory(env, "/verify-agent", { deviceId, agentSecret })
        : null;
      if (!verifyAgent?.ok) {
        if (url.searchParams.get("mode") !== "pair") {
          return finalizeResponse(jsonResponse({ error: "Unauthorized agent. Run 'scale-one-lab-mcp connect --pair' again." }, 401));
        }
        if (!rateLimiter.allow(`pair:${clientIp}`, nowMs, 10, 60_000)) {
          return finalizeResponse(jsonResponse({ error: "Rate limit exceeded" }, 429));
        }
        const status = await (await postDirectory(env, "/agent-status", { deviceId })).json() as { registered?: boolean };
        if (status.registered) {
          return finalizeResponse(jsonResponse({ error: "Device is already paired." }, 409));
        }
        forwardHeaders.set("x-relay-enrolling", "1");
      }
      return bridgeStub(env, deviceId).fetch(new Request(request, { headers: forwardHeaders }));
    }

    if (url.pathname === "/devices/revoke" && request.method === "POST") {
      const bodyResult = await readBoundedJson(request);
      if (!bodyResult.ok) return finalizeResponse(bodyResult.response);
      let bodyJson: { deviceId?: string; agentSecret?: string };
      try {
        bodyJson = JSON.parse(bodyResult.text) as { deviceId?: string; agentSecret?: string };
      } catch {
        return finalizeResponse(jsonResponse({ error: "Invalid JSON" }, 400));
      }

      let authorizedDeviceId = await verifiedDeviceForBearer(request, env) ?? "";
      if (!authorizedDeviceId && bodyJson.deviceId && bodyJson.agentSecret) {
        const agentRes = await postDirectory(env, "/verify-agent", {
          deviceId: bodyJson.deviceId,
          agentSecret: bodyJson.agentSecret,
        });
        if (agentRes.ok) authorizedDeviceId = bodyJson.deviceId;
      }
      if (!authorizedDeviceId || (bodyJson.deviceId && bodyJson.deviceId !== authorizedDeviceId)) {
        return finalizeResponse(jsonResponse({ error: "Unauthorized" }, 401));
      }

      await postDirectory(env, "/revoke", { deviceId: authorizedDeviceId });
      await bridgeStub(env, authorizedDeviceId).fetch("https://relay.internal/disconnect", { method: "POST" });
      return finalizeResponse(jsonResponse({ revoked: true, deviceId: authorizedDeviceId }, 200));
    }

    if (url.pathname === "/mcp") {
      // Stateless Streamable HTTP: POST only, no server-initiated SSE stream.
      if (request.method !== "POST") {
        return finalizeResponse(jsonResponse({ error: "Method not allowed" }, 405, { Allow: "POST" }));
      }
      const deviceId = await verifiedDeviceForBearer(request, env);
      if (!deviceId) {
        return finalizeResponse(jsonResponse({ error: "Missing, invalid or revoked token" }, 401, {
          "WWW-Authenticate": "Bearer",
        }));
      }
      if (!rateLimiter.allow(`mcp-device:${deviceId}`, nowMs, 120, 60_000)) {
        return finalizeResponse(jsonResponse({ error: "Device rate limit exceeded" }, 429));
      }

      const bodyResult = await readBoundedJson(request);
      if (!bodyResult.ok) return finalizeResponse(bodyResult.response);

      let rpc: JsonRpcRequest;
      try {
        rpc = JSON.parse(bodyResult.text) as JsonRpcRequest;
      } catch {
        return finalizeResponse(jsonRpcError(null, -32700, "Invalid JSON-RPC payload.", 400));
      }
      if (!rpc || typeof rpc !== "object" || Array.isArray(rpc) || typeof rpc.method !== "string") {
        return finalizeResponse(jsonRpcError(null, -32600, "Expected one JSON-RPC request object.", 400));
      }

      const staticResponse = handleStaticRelayRpc(rpc);
      if (staticResponse) return finalizeResponse(staticResponse);

      if (rpc.method === "tools/list") {
        return finalizeResponse(await bridgeStub(env, deviceId).fetch("https://relay.internal/list", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rpcId: rpc.id ?? null }),
        }));
      }

      if (rpc.method === "tools/call") {
        const validated = validateRemoteToolCall(rpc);
        if (!validated.ok) return finalizeResponse(validated.response);
        const idempotencyKey = request.headers.get("idempotency-key")?.trim().slice(0, 128) || undefined;
        return finalizeResponse(await bridgeStub(env, deviceId).fetch("https://relay.internal/call", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rpcId: rpc.id ?? null,
            idempotencyKey,
            tool: validated.name,
            arguments: validated.args,
          }),
        }));
      }

      return finalizeResponse(jsonRpcError(rpc.id, -32601, `Method '${rpc.method}' is not supported.`));
    }

    return finalizeResponse(jsonResponse({ error: "Not found" }, 404));
  },
};
