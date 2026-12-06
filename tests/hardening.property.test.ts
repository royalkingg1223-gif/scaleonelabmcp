import { runInNewContext } from "node:vm";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { frameRateFromTimebaseTicks, PREMIERE_TICKS_PER_SECOND } from "../src/ai/caption-plan.js";
import { CaptionTranscriptError, parseTimecode } from "../src/ai/caption-transcript.js";
import { parseTimecodeToken, secondsToTimecode } from "../src/ai/client-notes.js";
import { escapeForExtendScript } from "../src/bridge/script-builder.js";
import {
  isAllowedHttpHost,
  isAllowedHttpOrigin,
  readHttpHostOriginAllowlist,
} from "../src/http-admission.js";

describe("Hardening property-based tests", () => {
  it("escapeForExtendScript round-trips arbitrary non-surrogate strings in JS/ES3 and strips raw control separators", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 0, maxLength: 200 }), (value) => {
        const escaped = escapeForExtendScript(value);
        // Must never contain raw line terminators, unescaped control chars, or line/paragraph separators.
        expect(escaped).not.toMatch(/[\u0000-\u001f\u2028\u2029]/);
        const evaluated = runInNewContext(`"${escaped}"`) as string;
        expect(evaluated).toBe(value);
      }),
      { numRuns: 1000 },
    );
  });

  it("escapeForExtendScript safely escapes lone surrogates without raw separators or syntax errors", () => {
    const loneSurrogate = fc.integer({ min: 0xd800, max: 0xdfff }).map((code) => String.fromCharCode(code));
    fc.assert(
      fc.property(
        fc.array(fc.oneof(fc.string({ maxLength: 10 }), loneSurrogate), { maxLength: 12 }).map((parts) => parts.join("")),
        (value) => {
          const escaped = escapeForExtendScript(value);
          expect(escaped).not.toMatch(/[\u0000-\u001f\u2028\u2029]/);
          expect(() => runInNewContext(`"${escaped}"`)).not.toThrow();
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("timecode format/parse round-trips within one frame and rejects out-of-range fields", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(24, 25, 30, 50, 60),
        fc.integer({ min: 0, max: 359_999 * 60 }),
        (fps, frameIndex) => {
          const seconds = frameIndex / fps;
          if (seconds >= 360_000) return;
          const formatted = secondsToTimecode(seconds, fps);
          const parsed = parseTimecodeToken(formatted, fps, "frames");
          expect(parsed).not.toBeNull();
          expect(Math.abs((parsed as number) - seconds)).toBeLessThanOrEqual(1 / fps + 1e-6);
        },
      ),
      { numRuns: 1000 },
    );

    fc.assert(
      fc.property(
        fc.constantFrom(24, 25, 30, 50, 60),
        fc.integer({ min: 0, max: 99 }),
        fc.integer({ min: 60, max: 999 }),
        fc.integer({ min: 0, max: 59 }),
        (fps, hours, badMinutes, seconds) => {
          const token = `${String(hours).padStart(2, "0")}:${String(badMinutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}:00`;
          expect(parseTimecodeToken(token, fps, "frames")).toBeNull();
        },
      ),
      { numRuns: 1000 },
    );

    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1000 }),
        (badOffset) => {
          expect(() => parseTimecode(`-${badOffset}.5`)).toThrow(CaptionTranscriptError);
        },
      ),
      { numRuns: 1000 },
    );

    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: PREMIERE_TICKS_PER_SECOND }),
        (ticksPerFrame) => {
          const fps = frameRateFromTimebaseTicks(ticksPerFrame);
          expect(Number.isFinite(fps)).toBe(true);
          expect(fps).toBeGreaterThan(0);
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("Host allow-list accepts valid loopback hosts across ports and rejects suffix/prefix/userinfo spoofing", () => {
    const allowlist = readHttpHostOriginAllowlist({}, 3000, "127.0.0.1");
    const localhostCase = fc
      .tuple(
        fc.constantFrom("l", "L"),
        fc.constantFrom("o", "O"),
        fc.constantFrom("c", "C"),
        fc.constantFrom("a", "A"),
        fc.constantFrom("l", "L"),
        fc.constantFrom("h", "H"),
        fc.constantFrom("o", "O"),
        fc.constantFrom("s", "S"),
        fc.constantFrom("t", "T"),
      )
      .map((chars) => chars.join(""));

    fc.assert(
      fc.property(
        fc.oneof(fc.constant("127.0.0.1"), fc.constant("[::1]"), localhostCase),
        fc.option(fc.integer({ min: 1, max: 65535 }), { nil: undefined }),
        (host, port) => {
          const header = port === undefined ? host : `${host}:${port}`;
          expect(isAllowedHttpHost(header, allowlist)).toBe(true);
        },
      ),
      { numRuns: 1000 },
    );

    const dnsLabel = fc.stringMatching(/^[a-z0-9-]{1,16}$/);
    fc.assert(
      fc.property(
        fc.constantFrom("127.0.0.1", "localhost"),
        dnsLabel,
        (base, label) => {
          expect(isAllowedHttpHost(`${base}.${label}.example`, allowlist)).toBe(false);
          expect(isAllowedHttpHost(`${label}.${base}`, allowlist)).toBe(false);
          expect(isAllowedHttpHost(`${label}@${base}`, allowlist)).toBe(false);
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("Origin allow-list rejects non-loopback domains, non-http schemes, credentials, and paths", () => {
    const allowlist = readHttpHostOriginAllowlist({}, 3000, "127.0.0.1");
    const label = fc.stringMatching(/^[a-z0-9]{1,12}$/);
    fc.assert(
      fc.property(
        fc.constantFrom("http", "https"),
        label,
        fc.constantFrom("com", "example", "net", "org"),
        fc.option(fc.integer({ min: 1, max: 65535 }), { nil: undefined }),
        (scheme, domain, tld, port) => {
          const origin = `${scheme}://${domain}.${tld}${port ? `:${port}` : ""}`;
          expect(isAllowedHttpOrigin(origin, allowlist)).toBe(false);
        },
      ),
      { numRuns: 1000 },
    );

    fc.assert(
      fc.property(
        fc.constantFrom("ws", "ftp", "file", "javascript", "data"),
        label,
        (scheme, rest) => {
          expect(isAllowedHttpOrigin(`${scheme}://localhost/${rest}`, allowlist)).toBe(false);
        },
      ),
      { numRuns: 1000 },
    );
  });
});
