import type { RelayEnv } from "./cf-types.js";

// Edge copy of the `vom` pack in src/workflows/tool-packs.ts. The desktop
// enforces the same list; tests/tool-list-selection.test.ts keeps them equal.
export const VOM_TOOL_NAMES = [
  "add_audio_transition_to_clip",
  "add_caption_graphics",
  "add_markers_batch",
  "adjust_audio_levels",
  "analyze_loudness",
  "apply_edit_plan",
  "apply_extended_edit_plan",
  "auto_reframe_sequence",
  "capture_frame",
  "check_caption_safe_zone",
  "check_captions",
  "create_caption_track",
  "create_project_backup",
  "detect_silence",
  "export_sequence",
  "get_caption_style_guidance",
  "get_clip_transcript_uxp",
  "get_premiere_state",
  "get_sequence_structure",
  "list_markers",
  "manage_sequences_uxp",
  "manage_track_state_uxp",
  "multiple_undo",
  "normalize_loudness_file",
  "plan_captions",
  "plan_chapter_markers",
  "plan_filler_word_removal",
  "preview_edit_plan",
  "preview_extended_edit_plan",
  "rank_short_form_candidates",
  "read_sequence_captions",
  "review_broll_placements",
  "ripple_remove_timeline_ranges",
  "save_project",
  "set_clip_position",
  "transcribe_audio",
  "verify_premiere_connection",
  "verify_timeline_postconditions",
] as const;

export const VOM_RELAY_ALLOWLIST: ReadonlySet<string> = new Set(VOM_TOOL_NAMES);

export const UNSAFE_SCRIPT_TOOLS: ReadonlySet<string> = new Set([
  "execute_extendscript",
  "send_raw_script",
  "evaluate_expression",
]);

export const MAX_RELAY_BODY_BYTES = 131_072;

export async function sha256Hex(value: string): Promise<string> {
  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function constantTimeEqual(left: string, right: string): boolean {
  const leftBytes = new TextEncoder().encode(left);
  const rightBytes = new TextEncoder().encode(right);
  if (leftBytes.length !== rightBytes.length) {
    let dummy = 0;
    for (let i = 0; i < leftBytes.length; i++) {
      dummy |= leftBytes[i] ^ leftBytes[i];
    }
    return dummy === -1;
  }
  let diff = 0;
  for (let i = 0; i < leftBytes.length; i++) {
    diff |= leftBytes[i] ^ rightBytes[i];
  }
  return diff === 0;
}

export function generateDeviceToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  const base64url = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  return `slm_dev_${base64url}`;
}

function parseAuthority(rawHost: string): { hostname: string; full: string } | null {
  if (!rawHost || rawHost.length > 255 || /[\u0000-\u0020\u007f@/?#\\*]/.test(rawHost)) {
    return null;
  }
  try {
    const parsed = new URL(`https://${rawHost}/`);
    return { hostname: parsed.hostname.toLowerCase(), full: parsed.host.toLowerCase() };
  } catch {
    return null;
  }
}

function parseStrictOrigin(rawOrigin: string): string | null {
  if (
    !rawOrigin
    || rawOrigin.length > 512
    || rawOrigin.trim() !== rawOrigin
    || rawOrigin.toLowerCase() === "null"
    || rawOrigin.endsWith("/")
    || /[\u0000-\u0020\u007f@?#*]/.test(rawOrigin)
  ) {
    return null;
  }
  try {
    const parsed = new URL(rawOrigin);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:")
      || parsed.username
      || parsed.password
      || parsed.pathname !== "/"
      || parsed.search
      || parsed.hash
    ) {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function isAllowedRelayHost(request: Request, env: RelayEnv): boolean {
  const hostHeader = request.headers.get("host");
  if (!hostHeader) return false;
  const parsed = parseAuthority(hostHeader);
  if (!parsed) return false;

  const allowed = new Set<string>(["127.0.0.1", "localhost", "[::1]"]);
  if (typeof env.RELAY_PUBLIC_URL === "string" && env.RELAY_PUBLIC_URL.trim() !== "") {
    try {
      const publicUrl = new URL(env.RELAY_PUBLIC_URL);
      allowed.add(publicUrl.host.toLowerCase());
    } catch {
      return false;
    }
  }
  if (typeof env.RELAY_ALLOWED_HOSTS === "string" && env.RELAY_ALLOWED_HOSTS.trim() !== "") {
    for (const raw of env.RELAY_ALLOWED_HOSTS.split(",")) {
      const auth = parseAuthority(raw.trim());
      if (auth) allowed.add(auth.full);
    }
  }
  return allowed.has(parsed.full) || allowed.has(parsed.hostname);
}

export function isAllowedRelayOrigin(request: Request, env: RelayEnv): boolean {
  const originHeader = request.headers.get("origin");
  if (originHeader === null) return true;
  const parsed = parseStrictOrigin(originHeader);
  if (!parsed) return false;

  const allowed = new Set<string>();
  if (typeof env.RELAY_PUBLIC_URL === "string" && env.RELAY_PUBLIC_URL.trim() !== "") {
    try {
      allowed.add(new URL(env.RELAY_PUBLIC_URL).origin.toLowerCase());
    } catch {
      return false;
    }
  }
  if (typeof env.RELAY_ALLOWED_ORIGINS === "string" && env.RELAY_ALLOWED_ORIGINS.trim() !== "") {
    for (const raw of env.RELAY_ALLOWED_ORIGINS.split(",")) {
      const origin = parseStrictOrigin(raw.trim());
      if (origin) allowed.add(origin);
    }
  }
  return allowed.has(parsed);
}

export function applyRelaySecurityHeaders(headers: Headers): void {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Frame-Options", "DENY");
}

export class SlidingWindowRateLimiter {
  private readonly windows = new Map<string, number[]>();

  allow(key: string, nowMs: number, maxRequests: number, windowMs: number): boolean {
    const cutoff = nowMs - windowMs;
    const recent = (this.windows.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= maxRequests) {
      this.windows.set(key, recent);
      return false;
    }
    recent.push(nowMs);
    this.windows.set(key, recent);
    if (this.windows.size > 4096) {
      for (const [entryKey, timestamps] of this.windows.entries()) {
        if (timestamps.every((ts) => ts <= cutoff)) {
          this.windows.delete(entryKey);
        }
      }
    }
    return true;
  }
}
