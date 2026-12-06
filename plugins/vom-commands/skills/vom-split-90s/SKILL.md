---
name: vom-split-90s
description: Use when splitting a long recorded sequence into natural sentence-bounded clips under 90 seconds each for Reels or Shorts
---

# VOM Split 90s

Slice long-form footage into coherent clips of at most **90 seconds**, breaking strictly on complete thoughts and natural pauses.

## Preview Phase (Read-Only)

1. Verify connection (`verify_premiere_connection`) and inspect the active sequence (`get_sequence_structure`).
2. Load transcript evidence (`get_clip_transcript_uxp` or consent-gated `transcribe_audio`) and pause boundaries (`detect_silence`).
3. Score cut candidates with `rank_short_form_candidates` and `plan_chapter_markers` targeting `<= 90 s` segments that never cut mid-word or mid-sentence.
4. Present the proposed segment table (`start`, `end`, duration, opening/closing phrase) and **wait for confirmation**.

## Apply & Verify Phase

1. Create a backup (`create_project_backup`).
2. Prepare split plans (`preview_edit_plan` -> `apply_edit_plan` or duplicate derived sequences via `manage_sequences_uxp`) and drop sequence markers (`add_markers_batch`).
3. Add 40 ms audio fade handles at boundary cuts (`add_audio_transition_to_clip`), verify resulting clip durations (`get_sequence_structure`), and export approved segments (`export_sequence`).
