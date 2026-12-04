<div align="center">

# Scale One Lab MCP

<!-- mcp-name: com.scaleonelab/premiere-pro -->

**Languages:** English · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Русский](README.ru.md) · [العربية](README.ar.md) · [हिन्दी](README.hi.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md) · [Bahasa Indonesia](README.id.md)

**AI-powered Adobe Premiere Pro automation through the Model Context Protocol.**

[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-20.19%2B-black.svg)](https://nodejs.org)
[![MCP](https://img.shields.io/badge/MCP-2026--07--28-black.svg)](https://modelcontextprotocol.io/specification/2026-07-28)
[![npm](https://img.shields.io/npm/v/@scaleonelab%2Fscale-one-lab-mcp.svg?color=black)](https://www.npmjs.com/package/@scaleonelab/scale-one-lab-mcp)
[![GitHub](https://img.shields.io/badge/GitHub-scale--one--lab--mcp-black.svg)](https://github.com/royalkingg1223-gif/scale-one-lab-mcp)

[Overview](#overview) · [Install](#installation) · [MCP clients](#mcp-client-configuration) · [Adobe setup](#adobe-premiere-pro-setup) · [Tools](#available-mcp-tools) · [Troubleshooting](#troubleshooting) · [Development](#development) · [Attribution](#license-and-original-attribution)

</div>

![Scale One Lab MCP workflow illustration](docs/assets/scale-one-lab-mcp-workflow.svg)

*This is an illustrated architecture diagram, not a Premiere panel screenshot or licensed-host proof.*

## Overview

Scale One Lab MCP is a local, MIT-licensed [Model Context Protocol](https://modelcontextprotocol.io)
server that gives compatible AI clients structured control over supported Adobe
Premiere Pro workflows. The server runs on your machine and talks to Premiere
through a local CEP panel, an optional authenticated UXP panel, or an optional
After Effects CEP connector.

The project is designed around reviewable edits rather than blind automation:

- Every mutating tool is capability-gated and validated before it reaches Premiere.
- Edits return readback receipts and distinguish committed, verified, and
  unverified outcomes.
- Planning tools create reviewable plans before compound edits are applied.
- Failed UXP mutations are not silently replayed through CEP or the undocumented
  QE DOM.
- Automated tests prove package behaviour; they are not live-host proof.

The current source registers **453 core tools** across 72 modules, 4 MCP
resources, and 29 guided workflows. **451** are exposed under the default
authority profile, plus **98 capability-gated tools** when a compatible
authenticated UXP panel is connected. That produces **549** tools with a
connected UXP bridge. The exact catalog is generated in
[`docs/supported-actions.md`](docs/supported-actions.md).

### Latest release: 1.32.0

Version 1.32.0 is prepared for the initial Scale One Lab MCP publication. See
[`docs/release-facts.md`](docs/release-facts.md) for the source-derived release
manifest. Publication status is never inferred from repository files; verify
the npm package page before claiming a release is live.

### What is preserved from the upstream project

This repository is a rebranded distribution of the MIT-licensed
[`premiere-pro-mcp`](https://github.com/leancoderkavy/premiere-pro-mcp) project.
The Adobe CEP/UXP extension identifiers, bridge protocols, environment variable
names, and local data paths are intentionally unchanged for compatibility with
existing installations. See [Attribution](#license-and-original-attribution).

## Features

- **Project inspection:** project metadata, sequence structure, bins, media,
  markers, selection, and read-only health checks.
- **Timeline editing:** insert, move, trim, split, ripple delete, linked-clip
  handling, transitions, track management, and structural readback.
- **Effects and colour:** effect discovery, application, parameters,
  keyframes, Lumetri-related workflows with documented host limits.
- **Audio and captions:** audio levels, fades, loudness analysis, transcript
  planning, caption import, caption QA, and delivery checks.
- **Review and planning:** revision-bound project context, editorial plans,
  preview/apply confirmation tokens, timeline QA, and review handoff.
- **Delivery:** export presets, export verification, frame review, and
  FFmpeg-backed local media analysis.
- **After Effects:** guarded MOGRT authoring, batch/library workflows, and a
  completed-render handoff into Premiere.
- **Transports:** local stdio, plus an operator-managed authenticated
  Streamable HTTP endpoint with OAuth or bearer-token support.
- **Discovery control:** tool packs and compact schemas reduce client context
  while keeping authority checks authoritative.

Unsupported operations refuse with a named reason instead of pretending to
succeed. Some advanced tools rely on documented UXP APIs or experimental QE DOM
surfaces; the tool description and result state the boundary.

## Architecture

```text
AI client
  │ stdio MCP or authenticated Streamable HTTP
  ▼
Scale One Lab MCP server (TypeScript / Node.js)
  ├─ CEP file bridge ──► cep-plugin ──► ExtendScript / QE DOM ──► Premiere Pro
  ├─ authenticated WebSocket ──► uxp-plugin ──► documented Premiere UXP APIs
  └─ After Effects CEP bridge ──► after-effects-cep-plugin ──► After Effects
```

Core entry points:

| Path | Purpose |
| --- | --- |
| `src/index.ts` | stdio CLI entry point and installer commands |
| `src/http-server.ts` | operator-managed HTTP transport |
| `src/server.ts` | MCP server, tool registration, resources, prompts |
| `src/tools/` | capability modules |
| `src/bridge/` | CEP, UXP, and After Effects transports |
| `cep-plugin/` | Premiere CEP panel and ExtendScript host |
| `uxp-plugin/` | Premiere 25.6+ UXP panel |
| `after-effects-cep-plugin/` | After Effects connector |
| `docs/supported-actions.md` | generated tool catalog |
| `tests/` | Vitest unit and contract tests |

See [`docs/hosted-mcp-product-boundary.md`](docs/hosted-mcp-product-boundary.md)
for the HTTP boundary and [`docs/project-context-engine.md`](docs/project-context-engine.md)
for revisioned project context.

## Prerequisites

- **Node.js 20.19 or newer.** Node.js 24 is recommended for development.
- **npm** (ships with Node.js).
- **Adobe Premiere Pro 2020–2026** on Windows or macOS for the CEP bridge.
- **Adobe Premiere Pro 25.6+** for UXP workflows.
- **Adobe After Effects** only if you use the MOGRT studio or render handoff.
- **FFmpeg with `ffprobe` on `PATH`** for local loudness, QC, frame analysis,
  `trim_clip`/`slip_edit` source bounds, and the optional `detect_silence`
  dependency. Install with `brew install ffmpeg` on macOS or
  `winget install Gyan.FFmpeg` on Windows.

Adobe applications are not bundled. Scale One Lab MCP is independent and is
not affiliated with, endorsed by, or certified by Adobe.

## Installation

### From npm

```bash
npm install -g @scaleonelab/scale-one-lab-mcp
```

Verify the installation:

```bash
scale-one-lab-mcp --version
scale-one-lab-mcp --help
```

### Run without a global install

```bash
npx -y @scaleonelab/scale-one-lab-mcp --version
```

Every MCP client example below uses `npx` so it works without a global install.
For a pinned setup, replace `@latest` with an exact version.

Localized quick starts: [`docs/quickstart/README.md`](docs/quickstart/README.md)
(English source plus machine-assisted translations).

### Install the Premiere CEP connector

Fully quit Premiere Pro, then run the installer from a global install:

```bash
scale-one-lab-mcp --install-cep
```

Or run the prepared release pin without a global install:

```bash
npx -y @scaleonelab/scale-one-lab-mcp@1.32.0 --install-cep
```

The pinned command resolves after the 1.32.0 package is published. From a source
checkout, run `npm run build` and then `npm run install-cep`.

Restart Premiere and open **Window → Extensions → Scale One Lab MCP**.

Useful installer commands:

```bash
scale-one-lab-mcp --diagnose-cep
scale-one-lab-mcp --uninstall-cep
scale-one-lab-mcp --install-after-effects-cep
scale-one-lab-mcp --diagnose-after-effects-cep
scale-one-lab-mcp --uninstall-after-effects-cep
```

On Windows, local unsigned development builds may require the CSXS
`PlayerDebugMode` registry value. The installer prints the exact requirement
when it applies. macOS follows the same CEP debug-key model.

<details>
<summary>Manual CEP installation (Windows)</summary>

1. Copy the `cep-plugin` folder to
   `%APPDATA%\Adobe\CEP\extensions\MCPBridgeCEP`.
2. Open Registry Editor and set these **String (`REG_SZ`)** values to `1`
   (not DWORD):
   - `HKEY_CURRENT_USER\Software\Adobe\CSXS.12\PlayerDebugMode`
   - Repeat for CSXS.9 through CSXS.14.
3. Restart Premiere Pro and open **Window → Extensions → Scale One Lab MCP**.

</details>

### UXP setup (optional, Premiere 25.6+)

The CEP bridge is the compatibility path. UXP is an additional,
capability-gated backend:

1. Set `PREMIERE_UXP_TOKEN` to a unique secret of at least 16 characters in the
   MCP client environment.
2. Load or install the UXP panel from `uxp-plugin/` with the UXP Developer Tool,
   or use the packaged CCX artifact produced by the release workflow.
3. Open **Window → UXP Plugins → Scale One Lab MCP** in Premiere and enter the
   same token.
4. Run `verify_premiere_connection` before any edit.

Do not use the same token across unrelated deployments. A failed UXP mutation
is reported as failed; it is not retried through CEP.

## MCP client configuration

The server is local-first. Point your MCP client at the `npx` command below,
or use the absolute-path helper for a source checkout or non-global install:

```bash
scale-one-lab-mcp --print-client-config claude
scale-one-lab-mcp --print-client-config cursor
scale-one-lab-mcp --print-client-config vscode
scale-one-lab-mcp --print-client-config codex
```

Each command prints one mergeable configuration entry. It does not write files,
read your existing configuration, or contact Premiere.

### Claude Desktop

Add this to the Claude Desktop developer configuration:

```json
{
  "mcpServers": {
    "scale-one-lab-mcp": {
      "command": "npx",
      "args": ["-y", "@scaleonelab/scale-one-lab-mcp@latest"],
      "env": {
        "PREMIERE_UXP_TOKEN": ""
      }
    }
  }
}
```

Leave `PREMIERE_UXP_TOKEN` empty to use CEP only. Set it to the same 16+
character value configured in the UXP panel to enable UXP tools.

### Claude Code

```bash
claude mcp add scale-one-lab-mcp -- npx -y @scaleonelab/scale-one-lab-mcp@latest
```

### Cursor

Add this to Cursor's MCP configuration:

```json
{
  "mcpServers": {
    "scale-one-lab-mcp": {
      "command": "npx",
      "args": ["-y", "@scaleonelab/scale-one-lab-mcp@latest"]
    }
  }
}
```

### VS Code

Add this to the user MCP configuration opened with **MCP: Open User Configuration**:

```json
{
  "servers": {
    "scale-one-lab-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@scaleonelab/scale-one-lab-mcp@latest"]
    }
  }
}
```

### Codex

```toml
[mcp_servers.scale-one-lab-mcp]
command = "npx"
args = ["-y", "@scaleonelab/scale-one-lab-mcp@latest"]
```

After saving, restart the client, open a disposable Premiere project, and run:

> Safely check my Premiere connection with `verify_premiere_connection`. Make no changes.

Client configuration proves only that the client can start the process. It does
not prove Premiere is connected or that a tool will work on your host.

### Claude Fable 5.1

Use Claude Fable 5.1 (`claude-fable-5-1`) in a compatible client when your
account has access. Model selection stays in the client; this server does not
run an Anthropic model. Keep Premiere mutations serialized and preview before
apply. See [`docs/claude-fable-5-1.md`](docs/claude-fable-5-1.md) for connection
order and privacy boundaries.

### GPT-6 Sol and GPT-6 Luna

Use `codex --model gpt-6-sol` for multi-step agentic edits or
`codex --model gpt-6-luna` for focused, high-volume inspection passes when your
account has access. Both call the same MCP tools under the same authority,
preview, and readback rules. See
[`docs/gpt-6-sol-luna.md`](docs/gpt-6-sol-luna.md).

### Claude Opus 5.5

Use Claude Opus 5.5 (`claude-opus-5-5`) in Claude Code, Claude Desktop, or Cursor
when your account has access. Model selection stays in the client; this server
does not run an Anthropic model. See
[`docs/claude-opus-5-5.md`](docs/claude-opus-5-5.md).

## Adobe Premiere Pro setup

1. Install the connector with `scale-one-lab-mcp --install-cep`.
2. Fully restart Premiere Pro.
3. Open **Window → Extensions → Scale One Lab MCP**. For UXP, open
   **Window → UXP Plugins → Scale One Lab MCP**.
4. Confirm the panel reports a connected bridge.
5. In the MCP client, run the read-only `verify_premiere_connection` tool.
6. Work on a copy of the project until you have verified the exact tools and
   host behaviour you rely on.

The CEP and UXP panels must run on the same machine as the MCP server unless you
deliberately configure a shared bridge directory. The default bridge directory is
private to your user account.

## Usage examples

Start with read-only inspection:

```text
Inspect my open Premiere project. Summarize the active sequence, tracks, clip
counts, markers, and any obvious structural problems. Make no changes.
```

Plan a bounded edit before applying it:

```text
Create an editorial plan that removes silence longer than 800 ms from the
dialogue track, but only preview it. Do not modify the timeline.
```

Apply a previously previewed plan:

```text
Apply the plan I just previewed. Revalidate the project and sequence identities
first, and stop if anything changed.
```

Verify delivery:

```text
Export the active sequence with my saved H.264 preset, then verify the output
file and run the local delivery QC checks. Report exactly what was verified.
```

The server exposes the authoritative tool list through MCP `tools/list`. Use
`get_capabilities` to inspect authority, packs, backends, and host limits.

## Available MCP tools

The generated catalog in [`docs/supported-actions.md`](docs/supported-actions.md)
lists every registered action, its authority profile, action modes, and a
description. Major capability groups include:

| Group | Examples |
| --- | --- |
| Discovery and health | `ping`, `get_capabilities`, `verify_premiere_connection`, `get_project_info` |
| Project and media | `create_project`, `import_media`, `create_bin`, `move_project_items`, `consolidate_project` |
| Timeline | `add_to_timeline`, `move_clip`, `trim_clip`, `split_clip`, `ripple_delete`, `add_transition` |
| Effects and keyframes | `apply_effect`, `set_effect_property`, `add_keyframe`, `apply_lut` (documented refusal on CEP) |
| Audio | `adjust_audio_levels`, `add_audio_transition`, `analyze_loudness`, `detect_silence` |
| Captions and transcripts | `create_caption_track`, `transcribe_audio`, `create_caption_plan`, `export_captions` |
| Review and planning | `create_editorial_plan`, `preview_edit_plan`, `apply_edit_plan`, `audit_timeline_health` |
| Delivery | `export_sequence`, `verify_export`, `analyze_video_qc`, `export_frame` |
| After Effects | `create_mogrt`, `batch_create_mogrt`, `preview_after_effects_render_handoff` |

The catalog is versioned by source and may include unreleased work. A listed
tool does not prove that a specific Premiere build supports every host API. Use
the authenticated UXP capability handshake and per-call preflight as the final
authority.

## MCP resources and workflows

The server publishes four MCP resources and 29 guided workflow prompts. The
resources provide client-facing instructions, project context, and Adobe API
inventory guidance. Workflows are reviewable prompts, not autonomous actions.

See [`docs/ai-editorial-workflows.md`](docs/ai-editorial-workflows.md) and
[`docs/workflow-proof-runbook.md`](docs/workflow-proof-runbook.md) for the
review and proof model.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `PREMIERE_TEMP_DIR` | Shared CEP bridge directory. Default: OS temp + `premiere-mcp-bridge`. |
| `PREMIERE_TIMEOUT_MS` | Host command timeout in milliseconds. Default: `30000`. |
| `PREMIERE_MCP_CAPABILITIES` | Authority profile, for example `inspect,edit,export,filesystem`. |
| `PREMIERE_MCP_TOOL_PACKS` | Discovery packs: `full`, `essential`, `inspection`, `delivery`, `captions`. |
| `PREMIERE_MCP_TOOL_LIST` | Comma-separated explicit tool names, unioned with the selected packs. |
| `PREMIERE_MCP_SCHEMA_PROFILE` | `full` (default) or `compact`. |
| `PREMIERE_MCP_DEBUG` | Set to `1`/`true` for verbose stderr diagnostics. |
| `PREMIERE_MCP_PROTOCOL_MODE` | `auto` (default) or `legacy` for clients that cannot complete modern negotiation. |
| `PREMIERE_UXP_TOKEN` | Enables the authenticated UXP bridge. Minimum 16 characters. |
| `PREMIERE_UXP_PORT` | UXP loopback WebSocket port. Default: `7777`. |
| `PREMIERE_BRIDGE_MODE` | `auto` (connected UXP, otherwise CEP) or `cep`. |
| `AFTER_EFFECTS_MCP_TEMP_DIR` | Shared After Effects bridge directory. |
| `MCP_AUTH_TOKEN` | Required bearer token for the operator-managed HTTP transport. |
| `MCP_OAUTH_ISSUER`, `MCP_OAUTH_JWKS_URI`, `MCP_OAUTH_AUDIENCE`, `MCP_OAUTH_PUBLIC_URL` | OAuth resource-server configuration for HTTP. |
| `POSTHOG_API_KEY`, `POSTHOG_HOST` | Optional opt-in operational telemetry. No project data is sent. |

The `PREMIERE_MCP_*` names are stable integration contracts. They were retained
from the upstream project so existing client configurations keep working.

## HTTP transport (self-hosting)

The local stdio server is the product. The HTTP transport is for operators who
deliberately expose an authenticated MCP endpoint:

```bash
MCP_AUTH_TOKEN="replace-with-a-long-random-secret" npm run start:http
```

Production deployments must use a high-entropy token or OAuth. The server
refuses to start without an authentication configuration when it binds a
non-local address. See [`docs/hosted-mcp-product-boundary.md`](docs/hosted-mcp-product-boundary.md).

The original upstream Fly.io deployment and website are not part of this
repository. Use the included `Dockerfile` or your own process manager.

## Troubleshooting

Run the local doctor first:

```bash
scale-one-lab-mcp --doctor
scale-one-lab-mcp --doctor --json
scale-one-lab-mcp --doctor --plan-fixes
scale-one-lab-mcp --support-bundle
```

Common checks:

1. **Server starts but no Premiere connection:** confirm the CEP panel is open
   in Premiere, the bridge directory matches, and `verify_premiere_connection`
   passes. Run `scale-one-lab-mcp --diagnose-cep`.
2. **UXP panel is not listed:** confirm Premiere 25.6+, the panel is installed,
   `PREMIERE_UXP_TOKEN` is at least 16 characters, and the client and panel use
   the same token.
3. **Tools are missing:** inspect `PREMIERE_MCP_TOOL_PACKS`,
   `PREMIERE_MCP_TOOL_LIST`, and `PREMIERE_MCP_CAPABILITIES`. `get_capabilities`
   explains what is registered and why.
4. **A mutating tool refuses:** read the result's reason and boundary. Do not
   enable `unsafe-script` to work around a missing typed tool.
5. **Exports fail:** verify the project is saved, the sequence is active, the
   preset path exists, and the output directory is writable.
6. **Agent chat is unavailable:** it is experimental and off by default. The
   panel requires a signed-in supported CLI tool. It has not been verified
   inside Premiere in this release.

Include the support bundle and the exact tool result when reporting an issue.
Remove local paths and project names before posting.

## Development

```bash
npm ci
npm run build
npm test
```

Full validation:

```bash
npm run check
npm run pack:check
```

Useful commands:

| Task | Command |
| --- | --- |
| Watch TypeScript | `npm run dev` |
| Lint UXP plugin | `npm run lint` |
| Coverage | `npm run test:coverage` |
| Generated tool catalog | `npm run docs:supported-actions` |
| Adobe inventories | `npm run adobe:api-inventory` and related `:check` scripts |
| Package dry run | `npm pack --dry-run` |
| npm publish dry run | `npm run publish:npm:dry-run` |
| HTTP server | `npm run start:http` |

Tests mock the Adobe host. A green suite proves package behaviour, schemas,
routing, bounds, and documented readback contracts. It does not prove live
Premiere behaviour. Live verification requires a supported host and the
matching connector.

### Project layout

```text
src/                    TypeScript server and tool modules
cep-plugin/             Premiere CEP panel
uxp-plugin/             Premiere UXP panel
after-effects-cep-plugin/  After Effects connector
docs/                   Generated inventories and workflow guidance
tests/                  Vitest suite
scripts/                Build, inventory, installer, release helpers
registry/               MCP Registry manifest
```

## Contributing

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) and
[`AGENTS.md`](AGENTS.md) before changing tools or generated inventories. Keep
tool schemas, authority, tests, and the generated catalog synchronized. Report
the exact checks you ran and whether live Adobe verification happened.

Security issues should follow [`SECURITY.md`](SECURITY.md), not a public issue.

## License and original attribution

MIT License. See [`LICENSE`](LICENSE).

Original project: [`leancoderkavy/premiere-pro-mcp`](https://github.com/leancoderkavy/premiere-pro-mcp),
copyright (c) 2025 the upstream contributors. The original MIT notice and
copyright are preserved in [`LICENSE`](LICENSE). Scale One Lab additions and
rebranding are copyright (c) 2026 Scale One Lab.

Adobe, Premiere Pro, and After Effects are trademarks of Adobe Inc. This project
is independent and is not affiliated with or endorsed by Adobe.
