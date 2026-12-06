---
description: Split a long Premiere Pro sequence into sentence-bounded clips <= 90 s each
---

Run the `vom-split-90s` workflow on the active Premiere Pro sequence via Scale One Lab MCP tools. Goal / extra constraints: $ARGUMENTS

Requirements:
1. Run `verify_premiere_connection` and `get_sequence_structure` first.
2. Read transcript timings (`get_clip_transcript_uxp` or consent-gated `transcribe_audio`), detect natural pauses (`detect_silence`), and score sentence-bounded segments <= 90 s (`rank_short_form_candidates`, `plan_chapter_markers`) without cutting mid-word.
3. Show the preview table (`start`, `end`, duration, opening/closing line) and WAIT for confirmation before mutating.
4. After confirmation: `create_project_backup`, preview/apply split edits (`preview_edit_plan` -> `apply_edit_plan`) or markers (`add_markers_batch`), add 40 ms (`0.04s`) audio crossfades at cuts (`add_audio_transition_to_clip`), and verify resulting clip durations via `get_sequence_structure`.
