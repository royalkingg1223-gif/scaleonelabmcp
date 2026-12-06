---
description: Scan dialogue beats for B-roll cues, preview candidates, and drop verified markers
---

Run the `vom-broll-markers` workflow on the active Premiere Pro sequence via Scale One Lab MCP tools. Goal / extra constraints: $ARGUMENTS

Requirements:
1. Run `verify_premiere_connection`, `get_sequence_structure`, and `list_markers`.
2. Inspect transcript beats (`get_clip_transcript_uxp` or consent-gated `transcribe_audio`) and score visual B-roll spots (`review_broll_placements` / `plan_chapter_markers`).
3. Present the proposed marker table (timestamp, label, reason, colour) and WAIT for confirmation before mutating.
4. After confirmation: call `add_markers_batch` for approved markers and immediately verify placed timestamps and labels via `list_markers`.
