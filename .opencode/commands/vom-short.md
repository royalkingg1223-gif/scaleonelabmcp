---
description: Preview and build a vertical 9:16 Short (<= 90 s) with safe-zone captions, top-right logo placement, 40 ms crossfades, and -14 LUFS loudness
---

Run the `vom-short` workflow against the active Premiere Pro sequence using connected Scale One Lab MCP tools. Goal / extra constraints: $ARGUMENTS

Requirements:
1. Run `verify_premiere_connection` and `get_sequence_structure` first.
2. Preview only before changing anything: inspect transcript timing (`get_clip_transcript_uxp` or consent-gated `transcribe_audio`), pick the strongest <= 90 s segment (`rank_short_form_candidates`), conservatively plan filler/dead-air cleanup (`detect_silence`, `plan_filler_word_removal`), check 9:16 Reels safe-zone captions (`plan_captions` with `"social_9x16"` + `check_caption_safe_zone`), plan top-right logo placement, and measure baseline audio (`analyze_loudness`).
3. Show the preview timeline ranges, caption layout, logo coordinates, and measured LUFS to the user and WAIT for confirmation before mutating.
4. After confirmation: `create_project_backup`, apply framing/cuts, add 40 ms (`0.04s`) Constant Power crossfades on audio cuts (`add_audio_transition_to_clip`), normalize to `-14 LUFS / -1 dBTP`, save, and verify final state via `get_sequence_structure`, `analyze_loudness`, and `capture_frame`.
