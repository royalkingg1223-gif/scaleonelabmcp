---
name: vom-captions
description: Use when generating, validating, and adding safe-zone captions to an active Premiere Pro sequence with undo tracking
---

# VOM Captions

Produce standards-checked captions from verbatim speech timing, preview safe-zone fit before importing, and record exact undo steps.

## Preview Phase (Read-Only)

1. Run `verify_premiere_connection` and read active sequence dimensions and frame rate (`get_sequence_structure`).
2. Obtain verbatim transcript timing (`get_clip_transcript_uxp` or consent-gated `transcribe_audio`).
3. Call `plan_captions` with the target standard (`social_9x16`, `netflix_adult`, `bbc`, or `dcmp`), sequence frame rate/timebase ticks, and cut points.
4. Check `check_captions` and `check_caption_safe_zone`; summarize cue count, line splits, and any safe-area violations, then **wait for user confirmation**.

## Apply & Verify Phase

1. Apply via `create_caption_track` (or `add_caption_graphics` for burned-in styled tracks), supplying `expected_project_path` / `idempotency_key`.
2. Record returned `observed.undoSteps` (`multiple_undo` / `manage_track_state_uxp` handles reversals safely), read back captions (`read_sequence_captions`), and inform the user of any Premiere UI styling steps (`get_caption_style_guidance`).
