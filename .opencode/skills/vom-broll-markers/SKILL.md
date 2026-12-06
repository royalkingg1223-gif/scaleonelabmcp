---
name: vom-broll-markers
description: Use when scanning dialogue for visual B-roll cues, previewing placement candidates, and dropping verified sequence markers
---

# VOM B-Roll Markers

Identify optimal B-roll insertion beats from transcript topics and scene cuts, preview marker candidates first, and verify placed markers by readback.

## Preview Phase (Read-Only)

1. Run `verify_premiere_connection` and read active sequence structure (`get_sequence_structure`) plus existing markers (`list_markers`).
2. Inspect transcript beats (`get_clip_transcript_uxp` or consent-gated `transcribe_audio`) and review candidate spots (`review_broll_placements` / `plan_chapter_markers`).
3. Present the proposed marker table (timestamp, label, reason, colour) and **wait for confirmation**.

## Apply & Verify Phase

1. Call `add_markers_batch` with only approved markers on the target `sequenceId`.
2. Re-query `list_markers` immediately after mutation to verify exact marker count, timestamps, and labels, then report the readback receipt.
