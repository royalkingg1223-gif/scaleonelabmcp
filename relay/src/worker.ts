import type { RelayEnv } from "./cf-types.js";
import {
  handleStaticRelayRpc,
  jsonRpcError,
  validateRemoteToolCall,
  type JsonRpcRequest,
} from "./protocol.js";
import { DeviceBridgeDO, PairingDirectoryDO } from "./relay-do.js";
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

async function readBoundedJson(request: Request): Promise<{ ok: true; text: string } | { ok: false; response: Response }> {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_RELAY_BODY_BYTES) {
    return {
      ok: false,
      response: new Response(JSON.stringify({ error: "Request body too large" }), {
        status: 413,
        headers: { "Content-Type": "application/json" },
      }),
    };
  }
  return { ok: true, text: raw };
}

function finalizeResponse(response: Response): Response {
  const headers = new Headers(response.headers);
  applyRelaySecurityHeaders(headers);
  return new Response(response.body, { status: response.status, headers });
}

export default {
  async fetch(request: Request, env: RelayEnv): Promise<Response> {
    if (!isAllowedRelayHost(request, env)) {
      return finalizeResponse(new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      }));
    }
    if (!isAllowedRelayOrigin(request, env)) {
      return finalizeResponse(new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      }));
    }

    const url = new URL(request.url);
    const clientIp = request.headers.get("cf-connecting-ip") ?? "local";
    const nowMs = Date.now();

    if (url.pathname === "/health" && request.method === "GET") {
      return finalizeResponse(new Response(JSON.stringify({
        ok: true,
        service: "scale-one-lab-pairing-relay",
        protocolRevision: "2026-07-28",
      }), { status: 200, headers: { "Content-Type": "application/json" } }));
    }

    if (url.pathname === "/pair/start" && request.method === "POST") {
      if (!rateLimiter.allow(`pair-start:${clientIp}`, nowMs, 20, 60_000)) {
        return finalizeResponse(new Response(JSON.stringify({ error: "Rate limit exceeded" }), { status: 429 }));
      }
      const bodyResult = await readBoundedJson(request);
      if (!bodyResult.ok) return finalizeResponse(bodyResult.response);
      return finalizeResponse(await directoryStub(env).fetch("https://relay.internal/pair/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyResult.text,
      }));
    }

    if (url.pathname === "/pair/claim" && request.method === "POST") {
      if (!rateLimiter.allow(`pair-claim:${clientIp}`, nowMs, 15, 60_000)) {
        return finalizeResponse(new Response(JSON.stringify({ error: "Rate limit exceeded" }), { status: 429 }));
      }
      const bodyResult = await readBoundedJson(request);
      if (!bodyResult.ok) return finalizeResponse(bodyResult.response);
      return finalizeResponse(await directoryStub(env).fetch("https://relay.internal/pair/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyResult.text,
      }));
    }

    if (url.pathname === "/devices/revoke" && request.method === "POST") {
      const bodyResult = await readBoundedJson(request);
      if (!bodyResult.ok) return finalizeResponse(bodyResult.response);
      let bodyJson: { deviceId?: string; agentSecret?: string };
      try {
        bodyJson = JSON.parse(bodyResult.text) as { deviceId?: string; agentSecret?: string };
      } catch {
        return finalizeResponse(new Response(JSON.stringify({ error: "Invalid JSON" }), { status: 400 }));
      }
      const authHeader = request.headers.get("authorization") ?? "";
      const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

      let authorizedDeviceId = "";
      if (bearer) {
        const verifyRes = await directoryStub(env).fetch("https://relay.internal/verify-token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: bearer }),
        });
        if (verifyRes.ok) {
          const verified = await verifyRes.json() as { deviceId: string };
          authorizedDeviceId = verified.deviceId;
        }
      } else if (bodyJson.deviceId && bodyJson.agentSecret) {
        const agentRes = await directoryStub(env).fetch("https://relay.internal/verify-agent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deviceId: bodyJson.deviceId, agentSecret: bodyJson.agentSecret }),
        });
        if (agentRes.ok) {
          authorizedDeviceId = bodyJson.deviceId;
        }
      }

      if (!authorizedDeviceId || (bodyJson.deviceId && bodyJson.deviceId !== authorizedDeviceId)) {
        return finalizeResponse(new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }));
      }

      await directoryStub(env).fetch("https://relay.internal/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: authorizedDeviceId }),
      });
      await bridgeStub(env, authorizedDeviceId).fetch("https://relay.internal/disconnect", {
        method: "POST",
      });
      return finalizeResponse(new Response(JSON.stringify({ revoked: true, deviceId: authorizedDeviceId }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }));
    }

    if (url.pathname === "/agent/ws") {
      if ((request.headers.get("upgrade") ?? "").toLowerCase() !== "websocket") {
        return finalizeResponse(new Response(JSON.stringify({ error: "Expected WebSocket upgrade" }), { status: 426 }));
      }
      const deviceId = url.searchParams.get("deviceId") ?? "";
      const agentSecret = request.headers.get("x-agent-secret") ?? url.searchParams.get("agentSecret") ?? "";
      if (!deviceId) {
        return finalizeResponse(new Response(JSON.stringify({ error: "deviceId required" }), { status: 400 }));
      }
      const verifyAgent = await directoryStub(env).fetch("https://relay.internal/verify-agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId, agentSecret }),
      });
      const mode = url.searchParams.get("mode");
      if (!verifyAgent.ok && mode !== "pair") {
        return finalizeResponse(new Response(JSON.stringify({ error: "Unauthorized agent" }), { status: 401 }));
      }
      return bridgeStub(env, deviceId).fetch(request);
    }

    if (url.pathname === "/mcp" && request.method === "POST") {
      const authHeader = request.headers.get("authorization") ?? "";
      const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!bearer) {
        return finalizeResponse(new Response(JSON.stringify({ error: "Missing bearer token" }), { status: 401 }));
      }
      const verifyRes = await directoryStub(env).fetch("https://relay.internal/verify-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: bearer }),
      });
      if (!verifyRes.ok) {
        return finalizeResponse(new Response(JSON.stringify({ error: "Invalid or revoked token" }), { status: 401 }));
      }
      const verified = await verifyRes.json() as { deviceId: string };
      if (!rateLimiter.allow(`mcp-device:${verified.deviceId}`, nowMs, 120, 60_000)) {
        return finalizeResponse(new Response(JSON.stringify({ error: "Device rate limit exceeded" }), { status: 429 }));
      }

      const bodyResult = await readBoundedJson(request);
      if (!bodyResult.ok) return finalizeResponse(bodyResult.response);

      let rpc: JsonRpcRequest;
      try {
        rpc = JSON.parse(bodyResult.text) as JsonRpcRequest;
      } catch {
        return finalizeResponse(jsonRpcError(null, -32700, "Invalid JSON-RPC payload.", 400));
      }

      const staticResponse = handleStaticRelayRpc(rpc);
      if (staticResponse) return finalizeResponse(staticResponse);

      if (rpc.method === "tools/call") {
        const validated = validateRemoteToolCall(rpc);
        if (!validated.ok) return finalizeResponse(validated.response);
        const headerIdem = request.headers.get("idempotency-key")?.trim();
        const requestId = headerIdem || `rpc:${String(rpc.id ?? "")}:${validated.name}`;
        const callRes = await bridgeStub(env, verified.deviceId).fetch("https://relay.internal/call", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rpcId: rpc.id ?? null,
            requestId,
            tool: validated.name,
            arguments: validated.args,
          }),
        });
        return finalizeResponse(callRes);
      }

      return finalizeResponse(jsonRpcError(rpc.id, -32601, `Method '${rpc.method}' is not supported.`));
    }

    return finalizeResponse(new Response(JSON.stringify({ error: "Not found" }), { status: 404 }));
  },
};
