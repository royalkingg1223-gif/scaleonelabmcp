# Connect a Grok bot to Premiere Pro

> **Using the Grok Bot desktop app?** You don't need anything on this page. Run
> `scale-one-lab-mcp install grok`, turn on "Let Grok Bot open files and run tasks on your
> computer" in Grok Bot settings, and paste the saved instructions file into the bot. Grok Bot
> then runs `scale-one-lab-mcp call` on your PC, like Claude Code. This page is for Grok on the
> web, which can't run anything on your PC.

Grok on the web runs in the cloud. Premiere runs on your editing PC. Grok can only call an
MCP server at a **public HTTPS URL with a bearer token** ([xAI remote MCP docs](https://docs.x.ai/docs/guides/tools/remote-mcp-tools)).
So the PC never opens a port. It dials **out** to a small relay, and Grok calls the relay.

```text
Grok bot ──HTTPS + token──► Relay (Cloudflare Worker) ◄──outbound WebSocket── Editing PC ──► Premiere Pro
```

- The PC only accepts a fixed list of 38 editing tools. Raw scripting tools are blocked at the relay **and** on the PC.
- Each PC gets its own token. Revoking it cuts Grok off at once.
- Tokens and PC secrets are stored on the relay as hashes only.

## 1. Admin: deploy the relay (once per team, about 10 minutes)

You need a free Cloudflare account.

```bash
cd relay
npm install
npx wrangler login
npx wrangler deploy
```

Wrangler prints a URL like `https://scale-one-lab-relay.<you>.workers.dev`.

1. Put that URL in `relay/wrangler.toml` as `RELAY_PUBLIC_URL`, then run `npx wrangler deploy` again.
2. Recommended: set a team enroll key so strangers can't register PCs on your relay:

   ```bash
   npx wrangler secret put RELAY_ENROLL_KEY
   ```

3. Send editors the relay URL (and the enroll key, if you set one).

Check it: open `https://<your-relay>/health` in a browser. It should say `"ok": true`.

## 2. Editor: link the PC (once)

Finish the [main install](../README.md#1-install-on-the-editing-pc) first. Then, with Premiere open:

```powershell
scale-one-lab-mcp install grok --relay https://<your-relay> --key <team-key>
```

Leave out `--key` if your admin didn't set one. It pairs the PC, saves the bot instructions to `~/scale-one-lab-grok-instructions.txt` (the same text as section 4), and prints:

```text
Paired. Add this MCP server to your Grok bot ...
  Server URL : https://<your-relay>/mcp
  Token      : slm_dev_...
```

Keep that window open while you work. Next time just run:

```powershell
scale-one-lab-mcp connect
```

Lost the token? `scale-one-lab-mcp connect --show-token`.

## 3. Add it to Grok

In your Grok bot's tools / connectors settings, add a remote MCP server:

| Field | Value |
| --- | --- |
| Server URL | `https://<your-relay>/mcp` |
| Authorization | `Bearer slm_dev_...` (your token) |
| Label | `premiere` |

Using the xAI API directly instead of the bot app:

```json
{
  "type": "mcp",
  "server_url": "https://<your-relay>/mcp",
  "server_label": "premiere",
  "authorization": "Bearer slm_dev_..."
}
```

Then paste the block below into the bot's instructions.

## 4. Paste this into the Grok bot's instructions

```text
You edit video in Adobe Premiere Pro on the user's PC through the "premiere" MCP tools.

ALWAYS
- Start with verify_premiere_connection, then get_premiere_state.
- Preview first. Show the plan (timestamps, cuts, captions, levels) and wait for "yes" before changing anything.
- Before a multi-step edit, run create_project_backup.
- After every edit, read the timeline back (get_sequence_structure, list_markers, analyze_loudness)
  and say "verified", "committed but unverified", or "failed". Never claim success without readback.
- If a tool says the PC is offline, ask the user to open Premiere and run: scale-one-lab-mcp connect

HOUSE STYLE (Voice of Mogasala)
- Start on the first spoken word. Let the last word finish fully.
- Max 90 seconds per Reel or Short.
- Captions inside the Instagram Reels safe zone (check_caption_safe_zone, platform instagram_reels). VOM captions are in Tenglish.
- Keep speaker headroom when reframing to 9:16.
- B-roll only on the matching words. Loudness -14 LUFS, true peak -1 dBTP.
- 40 ms audio crossfades on every audio cut.

ONE-SHOT COMMANDS (when the user types one of these words)
- vom-short: rank_short_form_candidates -> preview the best 90 s window -> after OK: create_project_backup,
  cut with preview_edit_plan/apply_edit_plan, auto_reframe_sequence to 9:16, captions (plan_captions ->
  create_caption_track), analyze_loudness, save_project.
- vom-split-90s: detect_silence + transcript -> propose sentence-bounded parts under 90 s -> after OK:
  backup, add_markers_batch at each split, export_sequence per part.
- vom-jcut: preview_extended_edit_plan with audio leading video by 0.25-1.0 s -> after OK:
  apply_extended_edit_plan, add_audio_transition_to_clip (40 ms), verify_timeline_postconditions.
- vom-captions: get_caption_style_guidance -> plan_captions -> check_captions + check_caption_safe_zone ->
  after OK: create_caption_track or add_caption_graphics.
- vom-loudness: analyze_loudness -> propose gain -> after OK: adjust_audio_levels -> analyze_loudness again.
- vom-broll-markers: transcript + detect_silence -> review_broll_placements -> after OK: add_markers_batch.
```

## Stop or revoke

- Stop: close the `connect` window (Grok then gets "your editing PC is offline").
- Revoke a token: `scale-one-lab-mcp devices list`, then `scale-one-lab-mcp devices revoke <deviceId>`.
- New token (old one dies): `scale-one-lab-mcp connect --pair`.

## Limits

- Grok's edits are as good as the tools: they run the same verified tool code as local agents.
- A Grok call times out after 30 s. Long jobs (big exports, transcription) should be started and then checked.
- Tested: the relay, pairing, token checks and tool calls end to end on a local relay (`wrangler dev`) with the real CLI.
  Not yet tested: a live Grok bot against a deployed relay. Do that once after deploy and tell us what breaks.
