---
description: Generate, validate, and apply safe-zone captions with undo tracking
---

Run the `vom-captions` workflow on the active Premiere Pro sequence via Scale One Lab MCP tools. Goal / extra constraints: $ARGUMENTS

Requirements:
1. Run `verify_premiere_connection` and read active sequence dimensions and fps (`get_sequence_structure`).
2. Read verbatim transcript timings (`get_clip_transcript_uxp` or consent-gated `transcribe_audio`), plan cues (`plan_captions` defaulting to `"social_9x16"` unless another preset is requested), and validate (`check_captions`, `check_caption_safe_zone`).
3. Summarize cue count, line splits, and safe-zone warnings, and WAIT for confirmation before mutating.
4. After confirmation: apply (`create_caption_track` or `add_caption_graphics`), report `observed.undoSteps`, read back captions (`read_sequence_captions`), and share `get_caption_style_guidance`.
