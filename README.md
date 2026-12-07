<div align="center">

# Scale One Lab MCP

<!-- mcp-name: com.scaleonelab/premiere-pro -->

**AI-powered Adobe Premiere Pro automation through the Model Context Protocol.**

[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-20.19%2B-black.svg)](https://nodejs.org)
[![MCP](https://img.shields.io/badge/MCP-2026--07--28-black.svg)](https://modelcontextprotocol.io/specification/2026-07-28)
[![npm](https://img.shields.io/badge/npm-publication%20pending-black.svg)](#installation-through-npm)
[![GitHub](https://img.shields.io/badge/GitHub-scaleonelabmcp-black.svg)](https://github.com/royalkingg1223-gif/scaleonelabmcp)

[Install](#1-install-on-the-editing-pc) · [Agent plugins](#2-install-the-plugin-for-your-agent) · [Grok bot](#grok-bot-details) · [Prompts](#3-prompt-it) · [Security](#security-in-one-minute) · [Full reference](#what-is-scale-one-lab-mcp) · [License](#license-and-attribution)

</div>

![Scale One Lab MCP workflow illustration](docs/assets/scale-one-lab-mcp-workflow.svg)

*This is an illustrated architecture diagram, not a Premiere panel screenshot or licensed-host proof.*

> **Release status:** Version 1.32.0 is prepared for the initial Scale One Lab MCP publication. The npm package, GitHub Releases, and MCP Registry listing are not live yet. Use the source installation below until the package is published. See [`docs/release-facts.md`](docs/release-facts.md) for the source-derived release record.

**One plugin = an MCP server + editing skills.** It lets an AI agent edit in Adobe Premiere Pro on your PC: Grok bots in the cloud, and coding agents like Claude Code, Codex, Antigravity, Gemini CLI, OpenCode and Cursor on the same PC. You type a prompt or a slash command, the agent plans the edit, shows you a preview, and applies it after you say yes.

| Editor | Status |
| --- | --- |
| Adobe Premiere Pro (Windows, macOS) | Works. CEP panel for 2020–2026, UXP panel for 25.6+. |
| DaVinci Resolve, CapCut | Early adapters (`setup --editor resolve\|capcut`). Not yet tested against the live apps. |

## Quick start

### 1. Install on the editing PC

You need [Node.js LTS](https://nodejs.org) (20.19 or newer) and [Git](https://git-scm.com). Close Premiere first.

**Windows** (PowerShell):

```powershell
git clone https://github.com/royalkingg1223-gif/scaleonelabmcp.git
cd scaleonelabmcp
powershell -ExecutionPolicy Bypass -File scripts\setup-editor-pc.ps1
```

**macOS** (Terminal):

```bash
git clone https://github.com/royalkingg1223-gif/scaleonelabmcp.git
cd scaleonelabmcp
npm ci && npm run build && npm run install-cep && npm install -g .
```

Then open Premiere Pro and **Window → Extensions → Scale One Lab MCP**. Keep that panel open while an agent works.

Optional: install [FFmpeg](https://ffmpeg.org) for loudness and silence detection (`winget install Gyan.FFmpeg` or `brew install ffmpeg`).

### 2. Install the plugin for your agent

One command per agent. Each one adds the MCP server, the 7 skills (`/vom-short` and friends) and the safety rules, then you restart the agent. Run it again any time; it updates in place.

| Agent | Command | What you get |
| --- | --- | --- |
| **Grok Bot** (desktop app on this PC) | `scale-one-lab-mcp install grok` | Saves the bot instructions to `~/scale-one-lab-grok-instructions.txt`. Grok Bot runs `scale-one-lab-mcp call` on the PC, like Claude Code. No URL, no token |
| Grok on the web (grok.com) | `scale-one-lab-mcp install grok --relay https://<your-team-relay>` | Pairs this PC with the team relay, prints the **Server URL** + **Token**, stays connected |
| **OpenCode** | `scale-one-lab-mcp install opencode` | MCP server + skills + `/vom-*` slash commands |
| **Antigravity** (IDE and `agy` CLI) | `scale-one-lab-mcp install antigravity` | Plugin `scale-one-lab`: MCP server + skills + rules. Remove with `agy plugin uninstall scale-one-lab` |
| Claude Code | `scale-one-lab-mcp install claude` | MCP server + skills |
| Codex | `scale-one-lab-mcp install codex` | MCP server + skills |
| Cursor, Windsurf, VS Code, Gemini CLI | `scale-one-lab-mcp --print-client-config claude` | A JSON entry to paste under `mcpServers` |

Add `--dry-run` to see what would change first. On Windows, `scripts\setup-editor-pc.ps1 -Client opencode` (or `antigravity`, `claude`, `codex`) runs step 1 and this step together.

**Antigravity without the repo:** `agy plugin install https://github.com/royalkingg1223-gif/scaleonelabmcp/tree/main/plugins/vom-commands` installs the same plugin straight from GitHub. It starts the server with `npx`, so Node.js is still needed.

#### Grok bot details

**Grok Bot desktop app (simplest).** Grok Bot can run commands on your PC, so it drives Premiere through the `scale-one-lab-mcp` command, the same way Claude Code does:

1. Run `scale-one-lab-mcp install grok`.
2. In Grok Bot settings, turn on **Let Grok Bot open files and run tasks on your computer**.
3. Paste the text of `~/scale-one-lab-grok-instructions.txt` into Grok Bot's instructions.
4. Open Premiere and the Scale One Lab MCP panel, then ask Grok Bot: "check my Premiere connection".

Grok Bot can only reach the 38 VOM editing tools this way: `call` blocks raw scripting tools. Grok Bot's auto-review and approval prompts still apply to each command.

**Grok on the web (grok.com connectors).** That Grok runs in the cloud, so it reaches your PC through a small relay that your team deploys once. Your PC only dials out: no open ports, no static IP.

1. **Admin, once:** deploy the relay in [`relay/`](relay/) to Cloudflare and share its URL. Steps: [docs/grok-bot.md](docs/grok-bot.md#1-admin-deploy-the-relay-once-per-team-about-10-minutes).
2. **Editor, once:** with Premiere open, run the `install grok --relay ...` line above.
3. **In Grok:** add a remote MCP server with the printed URL and the header `Authorization: Bearer <Token>`. Paste the saved instructions file into the bot's instructions.
4. **Every day:** run `scale-one-lab-mcp connect` and keep the window open.

Full guide, revoking, and limits: [docs/grok-bot.md](docs/grok-bot.md).

### 3. Prompt it

Start every session with: **"Check the Premiere connection."**

| Slash command / skill | What it does |
| --- | --- |
| `vom-short` | Finds the best ≤90 s moment, cuts it on word boundaries, reframes to 9:16, adds captions, checks loudness. |
| `vom-split-90s` | Splits a long sequence into sentence-bounded parts under 90 s. |
| `vom-jcut` | Adds J-cuts: audio leads the picture by 0.25–1 s with 40 ms crossfades. |
| `vom-captions` | Plans, styles and places captions inside the Reels/Shorts safe zone. |
| `vom-loudness` | Measures and fixes loudness to −14 LUFS / −1 dBTP. |
| `vom-broll-markers` | Drops B-roll markers on the words that match. |

Plain prompts work too:

- "Remove the filler words and long pauses from the active sequence. Show me the list first."
- "Make a 60-second Short from 12:04 to 13:10 with captions."
- "Normalize the dialogue to −14 LUFS and tell me the before and after."

The agent always previews, backs up the project before big edits, and reads the timeline back after each change. Undo with Ctrl+Z in Premiere.

### Security in one minute

- Raw script tools (`execute_extendscript`, `send_raw_script`, `evaluate_expression`) are off by default and are **always** blocked for Grok, at the relay and on the PC.
- Grok can only call the 38 editing tools in the [`vom` pack](fork/packs/vom.txt).
- The relay stores tokens and PC secrets only as hashes. A paired PC cannot be taken over by re-pairing its id.
- Tokens last 90 days. Revoke any time: `scale-one-lab-mcp devices revoke <deviceId>`. `connect --pair` issues a new token and kills the old one.
- Every remote call is logged on the PC (tool name, time, result; no prompts, media names or paths).

### Common problems

| Problem | Fix |
| --- | --- |
| "Your editing PC is offline" in Grok | Open Premiere and run `scale-one-lab-mcp connect` on that PC. |
| "Relay refused this PC" | Run `scale-one-lab-mcp connect --pair` for a new token, then update it in Grok. |
| Agent can't see Premiere | Open **Window → Extensions → Scale One Lab MCP** in Premiere, then ask the agent to check the connection again. |
| Panel missing in Premiere | Close Premiere, run `scale-one-lab-mcp --install-cep`, reopen. Run `scale-one-lab-mcp doctor` for a full check. |

---

*Everything below is the full reference.*

## What is Scale One Lab MCP?

Scale One Lab MCP is a local, MIT-licensed [Model Context Protocol](https://modelcontextprotocol.io) server that gives compatible AI clients structured control over supported Adobe Premiere Pro workflows. The server runs on your machine and talks to Premiere through a local CEP panel, an optional authenticated UXP panel, or an optional After Effects CEP connector.

The project is built around reviewable edits rather than blind automation:

- Mutating tools are capability-gated and validated before they reach Premiere.
- Edits return readback receipts and distinguish committed, verified, and unverified outcomes.
- Planning tools create reviewable plans before compound edits are applied.
- Failed UXP mutations are not silently replayed through CEP or the undocumented QE DOM.
- Automated tests prove package behaviour; they are not live-host proof.

The current source registers **453 core tools** across 72 modules, 4 MCP resources, and 35 guided workflows. **451** are exposed under the default authority profile, plus **98 capability-gated tools** when a compatible authenticated UXP panel is connected. That produces **549** tools with a connected UXP bridge. The exact catalog is generated in [`docs/supported-actions.md`](docs/supported-actions.md).

### Latest release: 1.32.0

Version 1.32.0 is prepared for the initial Scale One Lab MCP publication. See [`docs/release-facts.md`](docs/release-facts.md) for the source-derived release manifest. Publication status is never inferred from repository files; verify the npm package page before claiming a release is live.

### Compatibility with existing installations

Scale One Lab MCP is a rebranded distribution of the MIT-licensed upstream project. The Adobe CEP/UXP extension identifiers, bridge protocols, environment variable names, and local data paths are intentionally unchanged so existing installations keep working. The original MIT notice and copyright are preserved in [`LICENSE`](LICENSE).

## Key features

- **Project inspection:** project metadata, sequence structure, bins, media, markers, selection, and read-only health checks.
- **Timeline editing:** insert, move, trim, split, ripple delete, linked-clip handling, transitions, track management, and structural readback.
- **Effects and colour:** effect discovery, application, parameters, keyframes, and Lumetri-related workflows with documented host limits.
- **Audio and captions:** audio levels, fades, loudness analysis, transcript planning, caption import, caption QA, and delivery checks.
- **Review and planning:** revision-bound project context, editorial plans, preview/apply confirmation tokens, timeline QA, and review handoff.
- **Delivery:** export presets, export verification, frame review, and FFmpeg-backed local media analysis.
- **After Effects:** guarded MOGRT authoring, batch and library workflows, and a completed-render handoff into Premiere.
- **Transports:** local stdio, plus an operator-managed authenticated Streamable HTTP endpoint with OAuth or bearer-token support.
- **Discovery control:** tool packs and compact schemas reduce client context while keeping authority checks authoritative.

Unsupported operations refuse with a named reason instead of pretending to succeed. Some advanced tools rely on documented UXP APIs or experimental QE DOM surfaces; the tool description and result state the boundary.

## Supported platforms and requirements

| Requirement | Details |
| --- | --- |
| Operating system | Windows or macOS for the Adobe CEP and UXP connectors. The MCP server and Premiere must run on the same computer for the supported local setup. |
| Node.js | 20.19 or newer. Node.js 24 is recommended for development. |
| npm | Ships with Node.js. |
| Premiere Pro | 2020–2026 for the CEP bridge. Premiere Pro 25.6+ for UXP workflows. |
| After Effects | Optional. Required only for the MOGRT studio and render handoff. |
| FFmpeg | Optional but required for loudness, QC, frame analysis, `trim_clip` and `slip_edit` source bounds, and the `detect_silence` dependency. Install with `brew install ffmpeg` on macOS or `winget install Gyan.FFmpeg` on Windows. |

Adobe applications are not bundled. Scale One Lab MCP is independent and is not affiliated with, endorsed by, or certified by Adobe.

## Architecture overview

```text
AI client
  │ stdio MCP or authenticated Streamable HTTP
  ▼
Scale One Lab MCP server (TypeScript / Node.js)
  ├─ CEP file bridge ──► cep-plugin ──► ExtendScript / QE DOM ──► Premiere Pro
  ├─ authenticated WebSocket ──► uxp-plugin ──► documented Premiere UXP APIs
  └─ After Effects CEP bridge ──► after-effects-cep-plugin ──► After Effects
```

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

See [`docs/hosted-mcp-product-boundary.md`](docs/hosted-mcp-product-boundary.md) for the HTTP boundary and [`docs/project-context-engine.md`](docs/project-context-engine.md) for revisioned project context.

## Installation through npm

The npm package is prepared but not yet published. Check availability first:

```bash
npm view scaleonelabmcp version
```

After the 1.32.0 package is published, install it globally:

```bash
npm install -g scaleonelabmcp@1.32.0
```

Verify the installation:

```bash
scale-one-lab-mcp --version
scale-one-lab-mcp --help
```

To run without a global install after publication:

```bash
npx -y scaleonelabmcp@1.32.0 --version
```

Every client example below also works with a local source build. Replace the `npx` command with the absolute-path entry printed by `--print-client-config`.

## Installation from source

Use this path until the npm package is published, or when you want to run the current source tree.

```bash
git clone https://github.com/royalkingg1223-gif/scaleonelabmcp.git
cd scaleonelabmcp
npm ci
npm run build
```

From this checkout, install the Premiere CEP connector:

```bash
npm run install-cep
```

Print a client configuration entry that points at this exact checkout:

```bash
node dist/index.js --print-client-config claude
node dist/index.js --print-client-config cursor
node dist/index.js --print-client-config vscode
node dist/index.js --print-client-config codex
```

Each command prints one mergeable JSON or TOML entry. It does not write files, read your existing configuration, or contact Premiere. The output contains local absolute paths; keep it local and regenerate it if you move the checkout.

## Premiere Pro CEP installation

Fully quit Premiere Pro before installing, updating, or removing the CEP connector.

From a global npm installation:

```bash
scale-one-lab-mcp --install-cep
```

From a source checkout:

```bash
npm run install-cep
```

To use the prepared release pin after publication:

```bash
npx -y scaleonelabmcp@1.32.0 --install-cep
```

Restart Premiere and open **Window → Extensions → Scale One Lab MCP**.

Useful commands:

```bash
scale-one-lab-mcp --diagnose-cep
scale-one-lab-mcp --uninstall-cep
```

On Windows, local unsigned development builds may require the CSXS `PlayerDebugMode` registry value. The installer prints the exact requirement when it applies. macOS follows the same CEP debug-key model.

<details>
<summary>Manual CEP installation (Windows)</summary>

1. Copy the `cep-plugin` folder to `%APPDATA%\Adobe\CEP\extensions\MCPBridgeCEP`.
2. Open Registry Editor and set these **String (`REG_SZ`)** values to `1` (not DWORD):
   - `HKEY_CURRENT_USER\Software\Adobe\CSXS.12\PlayerDebugMode`
   - Repeat for CSXS.9 through CSXS.14.
3. Restart Premiere Pro and open **Window → Extensions → Scale One Lab MCP**.

</details>

The CEP bridge is the compatibility path. It supports older Premiere hosts and operations that do not yet have a documented UXP route.

## Premiere Pro UXP installation

UXP is an optional, capability-gated backend for Premiere Pro 25.6 and newer. It does not replace the CEP connector for older hosts or CEP-only operations.

1. Set `PREMIERE_UXP_TOKEN` to a unique secret of at least 16 characters in the MCP client environment.
2. Load `uxp-plugin/manifest.json` with the UXP Developer Tool during development, or build the direct CCX package:

   ```bash
   node scripts/build-uxp-ccx.mjs
   ```

   The artifact is written to `artifacts/scale-one-lab-mcp-uxp-<version>-direct.ccx`. Install it through Adobe Creative Cloud Desktop on a supported host.
3. Open **Window → UXP Plugins → Scale One Lab MCP** in Premiere and enter the same token under **Bridge token**.
4. Run `verify_premiere_connection` before any edit.

Do not reuse the token across unrelated deployments. A failed UXP mutation is reported as failed; it is not retried through CEP.

The UXP panel uses an approved workspace folder for path-based commands. Proxy, relink, preset, interchange, AAF, frame-export, and Source Monitor paths must stay inside that folder. See [`uxp-plugin/README.md`](uxp-plugin/README.md) and [`uxp-plugin/DISTRIBUTION.md`](uxp-plugin/DISTRIBUTION.md).

## Client configuration

The server is local-first. Use the published `npx` command after release, or the absolute-path helper for this checkout.

### Claude Desktop

Open **Settings → Developer → Edit Config** and merge this into the `mcpServers` object:

```json
{
  "mcpServers": {
    "scale-one-lab-mcp": {
      "command": "npx",
      "args": ["-y", "scaleonelabmcp@1.32.0"],
      "env": {
        "PREMIERE_UXP_TOKEN": ""
      }
    }
  }
}
```

Leave `PREMIERE_UXP_TOKEN` empty for CEP-only use. Set it to the same 16+ character value configured in the UXP panel to enable UXP tools. For a source checkout, use the `claude` output from `--print-client-config` instead of the `npx` command.

### Cursor

Open Cursor's MCP settings and add this entry, or merge it into the local `mcpServers` configuration:

```json
{
  "mcpServers": {
    "scale-one-lab-mcp": {
      "command": "npx",
      "args": ["-y", "scaleonelabmcp@1.32.0"]
    }
  }
}
```

### VS Code

Run **MCP: Open User Configuration** and add this entry under `servers`:

```json
{
  "servers": {
    "scale-one-lab-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "scaleonelabmcp@1.32.0"]
    }
  }
}
```

### Windsurf

Open Windsurf's MCP settings and add a stdio server using the same `mcpServers` shape:

```json
{
  "mcpServers": {
    "scale-one-lab-mcp": {
      "command": "npx",
      "args": ["-y", "scaleonelabmcp@1.32.0"]
    }
  }
}
```

Windsurf is not a `--print-client-config` target in this repository. Use the client's MCP settings UI or its documented `mcp_config.json` location, and keep the server name `scale-one-lab-mcp`.

### Codex

Merge this table into your local Codex `config.toml`:

```toml
[mcp_servers.scale-one-lab-mcp]
command = "npx"
args = ["-y", "scaleonelabmcp@1.32.0"]
```

For a source checkout, use the `codex` output from `--print-client-config`, which invokes the current Node executable and `dist/index.js` by absolute path.

### Claude Code

Add the server from the command line:

```bash
claude mcp add scale-one-lab-mcp -- npx -y scaleonelabmcp@1.32.0
```

For a source checkout, use the absolute-path entry from `--print-client-config claude` with `claude mcp add`.

### Model-specific guidance

These guides describe client-side model selection. The server does not run an Anthropic or OpenAI model itself.

#### Claude Fable 5.1

Use Claude Fable 5.1 (`claude-fable-5-1`) in a compatible client when your account has access. Keep Premiere mutations serialized and preview before apply. See [`docs/claude-fable-5-1.md`](docs/claude-fable-5-1.md) for connection order and privacy boundaries.

#### GPT-6 Sol and GPT-6 Luna

Use `codex --model gpt-6-sol` for multi-step agentic edits or `codex --model gpt-6-luna` for focused, high-volume inspection passes when your account has access. Both call the same MCP tools under the same authority, preview, and readback rules. See [`docs/gpt-6-sol-luna.md`](docs/gpt-6-sol-luna.md).

#### Claude Opus 5.5

Use Claude Opus 5.5 (`claude-opus-5-5`) in Claude Code, Claude Desktop, or Cursor when your account has access. Model selection stays in the client. See [`docs/claude-opus-5-5.md`](docs/claude-opus-5-5.md).

## First connection verification

1. Open Premiere and load a disposable project with an active sequence.
2. Open the connector panel: **Window → Extensions → Scale One Lab MCP** for CEP, or **Window → UXP Plugins → Scale One Lab MCP** for UXP.
3. Run the local doctor:

   ```bash
   scale-one-lab-mcp --doctor
   ```

4. In the MCP client, ask:

   > Run `verify_premiere_connection`. Make no changes.

5. Ask for `get_capabilities` to see the selected bridge, authority profile, tool packs, and host limits.

A green panel, a successful client start, and a green package test suite are setup signals only. They do not prove that a Premiere edit was made, saved, or is editorially correct.

## First safe editing workflow

1. Save a duplicate project or create a small test sequence.
2. Describe the desired result and the boundaries: which clips, what must not change, and whether an export is allowed.
3. Ask for inspection and a concrete plan before any mutation.
4. Review the target items, intended actions, confirmation boundary, and recovery path.
5. Explicitly approve the scoped plan.
6. Ask for a post-action readback and review the result in Premiere before continuing.

Example request:

```text
Inspect the active sequence and propose a non-destructive rough-cut plan for
the selected interview clips. Do not edit, export, upload, or publish anything.
Show the exact clips and timeline ranges you would affect, then wait for my
approval.
```

Use `Undo` on the disposable sequence to confirm the fixture returns to its previous state. Do not enable `unsafe-script` to work around a missing typed tool.

## Available MCP tools and feature categories

The generated catalog in [`docs/supported-actions.md`](docs/supported-actions.md) lists every registered action, its authority profile, action modes, and a description. Major capability groups include:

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

The catalog is versioned by source and may include unreleased work. A listed tool does not prove that a specific Premiere build supports every host API. Use the authenticated UXP capability handshake and per-call preflight as the final authority.

The server publishes four MCP resources and 35 guided workflow prompts. Resources provide client-facing instructions, project context, and Adobe API inventory guidance. Workflows are reviewable prompts, not autonomous actions. See [`docs/ai-editorial-workflows.md`](docs/ai-editorial-workflows.md) and [`docs/workflow-proof-runbook.md`](docs/workflow-proof-runbook.md).

## Configuration and environment variables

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
| `MCP_OAUTH_ISSUER`, `MCP_OAUTH_JWKS_URI`, `MCP_OAUTH_AUDIENCE`, `MCP_PUBLIC_URL` | OAuth resource-server configuration for HTTP. `MCP_OAUTH_AUDIENCE` must equal `MCP_PUBLIC_URL` plus `/mcp`. |
| `POSTHOG_API_KEY`, `POSTHOG_HOST` | Optional opt-in operational telemetry. No project data is sent. |

The `PREMIERE_MCP_*` names are stable integration contracts retained from the upstream project so existing client configurations keep working.

The default authority profile is `inspect,edit,export,filesystem`. `execute_extendscript`, `send_raw_script`, and `evaluate_expression` remain disabled unless `PREMIERE_MCP_CAPABILITIES` explicitly includes `unsafe-script`. Use `get_capabilities` to inspect the active profile and tool packs.

### HTTP transport (self-hosting)

The local stdio server is the product. The HTTP transport is for operators who deliberately expose an authenticated MCP endpoint:

```bash
MCP_AUTH_TOKEN="replace-with-a-long-random-secret" npm run start:http
```

Production deployments must use a high-entropy token or OAuth. The server refuses to start without an authentication configuration when it binds a non-local address. See [`docs/hosted-mcp-product-boundary.md`](docs/hosted-mcp-product-boundary.md).

## After Effects integration

After Effects support is optional. The dedicated CEP connector provides guarded MOGRT authoring, batch and library workflows, and a completed-render handoff into Premiere.

Fully quit After Effects, then install the connector:

```bash
scale-one-lab-mcp --install-after-effects-cep
```

From a source checkout:

```bash
npm run build
node dist/index.js --install-after-effects-cep
```

Restart After Effects and open **Window → Extensions → Scale One Lab MCP for After Effects**.

Useful commands:

```bash
scale-one-lab-mcp --diagnose-after-effects-cep
scale-one-lab-mcp --uninstall-after-effects-cep
```

The AE connector is separate from the Premiere CEP panel. Automated tests validate the package contract; live After Effects rendering and MOGRT behavior require a supported host and are not claimed here. See [`docs/mogrt-authoring.md`](docs/mogrt-authoring.md) and [`docs/after-effects-render-handoff.md`](docs/after-effects-render-handoff.md).

## Troubleshooting

Run the local doctor first:

```bash
scale-one-lab-mcp --doctor
scale-one-lab-mcp --doctor --json
scale-one-lab-mcp --doctor --plan-fixes
scale-one-lab-mcp --support-bundle
```

Common checks:

1. **Server starts but no Premiere connection:** confirm the CEP panel is open in Premiere, the bridge directory matches, and `verify_premiere_connection` passes. Run `scale-one-lab-mcp --diagnose-cep`.
2. **UXP panel is not listed:** confirm Premiere 25.6+, the panel is installed, `PREMIERE_UXP_TOKEN` is at least 16 characters, and the client and panel use the same token.
3. **Tools are missing:** inspect `PREMIERE_MCP_TOOL_PACKS`, `PREMIERE_MCP_TOOL_LIST`, and `PREMIERE_MCP_CAPABILITIES`. `get_capabilities` explains what is registered and why.
4. **A mutating tool refuses:** read the result's reason and boundary. Do not enable `unsafe-script` to work around a missing typed tool.
5. **Exports fail:** verify the project is saved, the sequence is active, the preset path exists, and the output directory is writable.
6. **Agent chat is unavailable:** it is experimental and off by default. The panel requires a signed-in supported CLI tool. It has not been verified inside Premiere in this release.

Include the support bundle and the exact tool result when reporting an issue. Remove local paths and project names before posting. See [`docs/host-api-limitations.md`](docs/host-api-limitations.md) for known host and API boundaries.

## Updating and uninstalling

### Global npm installation

```bash
scale-one-lab-mcp --check-update
scale-one-lab-mcp --update
```

Fully quit Premiere before `--update`. The command refreshes the installed package and the per-user CEP connector. It does not change MCP client configuration or project files.

Uninstall the connector first, then the package:

```bash
scale-one-lab-mcp --uninstall-cep
scale-one-lab-mcp --uninstall-after-effects-cep
npm uninstall -g scaleonelabmcp
```

Remove the `scale-one-lab-mcp` entry from your MCP client configuration separately.

### Source checkout

```bash
npm run check-update:source
npm run update:source
```

The source updater refuses a dirty, locally ahead, or non-fast-forward checkout. It rebuilds and refreshes the connector after a fast-forward update.

## Development and contribution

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

Tests mock the Adobe host. A green suite proves package behaviour, schemas, routing, bounds, and documented readback contracts. It does not prove live Premiere behaviour. Live verification requires a supported host and the matching connector.

This repository is the single canonical source for Scale One Lab MCP. Use the `main` branch. Read [`CONTRIBUTING.md`](CONTRIBUTING.md), [`AGENTS.md`](AGENTS.md), and [`SECURITY.md`](SECURITY.md) before changing tools, generated inventories, or release metadata. Keep tool schemas, authority, tests, and the generated catalog synchronized. Report the exact checks you ran and whether live Adobe verification happened.

## Documentation map

| Document | Purpose |
| --- | --- |
| [`docs/quickstart/README.md`](docs/quickstart/README.md) | Short quick start and machine-assisted translations. |
| [`docs/client-configuration.md`](docs/client-configuration.md) | Exact-path client configuration helper and merge rules. |
| [`docs/supported-actions.md`](docs/supported-actions.md) | Generated catalog of every registered tool. |
| [`docs/release-facts.md`](docs/release-facts.md) | Source-derived release metadata and publication status. |
| [`docs/host-api-limitations.md`](docs/host-api-limitations.md) | Known host and API boundaries. |
| [`docs/uxp-capability-foundation.md`](docs/uxp-capability-foundation.md) | UXP capability probe and transport foundation. |
| [`docs/uxp-stable-workflows.md`](docs/uxp-stable-workflows.md) | Stable UXP workflow matrix. |
| [`docs/mogrt-authoring.md`](docs/mogrt-authoring.md) | Guarded After Effects MOGRT authoring. |
| [`docs/after-effects-render-handoff.md`](docs/after-effects-render-handoff.md) | Completed After Effects render handoff. |
| [`docs/workflow-proof-runbook.md`](docs/workflow-proof-runbook.md) | Review and proof model for workflows. |
| [`docs/hosted-mcp-product-boundary.md`](docs/hosted-mcp-product-boundary.md) | HTTP transport product boundary. |
| [`docs/claims-registry.md`](docs/claims-registry.md) | Claims governance and evidence rules. |
| [`scale-one-lab-mcp-setup-guide.md`](scale-one-lab-mcp-setup-guide.md) | Portable setup and operating guide for AI assistants. |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Contributor workflow and checks. |
| [`SECURITY.md`](SECURITY.md) | Vulnerability reporting and trust model. |
| [`CHANGELOG.md`](CHANGELOG.md) | Version history and preserved upstream provenance. |

## License and attribution

MIT License. See [`LICENSE`](LICENSE).

Original project: [`leancoderkavy/premiere-pro-mcp`](https://github.com/leancoderkavy/premiere-pro-mcp), copyright (c) 2025 the upstream contributors. The original MIT notice and copyright are preserved in [`LICENSE`](LICENSE). Scale One Lab additions and rebranding are copyright (c) 2026 Scale One Lab.

Adobe, Premiere Pro, and After Effects are trademarks of Adobe Inc. This project is independent and is not affiliated with or endorsed by Adobe.
