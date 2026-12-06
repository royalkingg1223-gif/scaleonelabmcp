---
name: vom-short
description: Use when turning a talking-head or source sequence into a tight vertical 9:16 Short capped at 90 seconds with captions, logo placement, crossfades, and -14 LUFS / -1 dBTP loudness
---

# VOM Short

Preview and build a vertical **9:16 Short (<= 90 s)** trimmed cleanly to speech bounds with Reels safe-zone captions, top-right logo placement, 40 ms crossfades, and streaming-standard loudness.

## Preview Phase (Read-Only)

1. Run `verify_premiere_connection` and `get_sequence_structure` to lock the source sequence ID, fps, and clip geometry.
2. Obtain word timings (`get_clip_transcript_uxp` or `transcribe_audio` only after upload consent).
3. Run `rank_short_form_candidates` with max duration `90` seconds so the cut opens cleanly on the first spoken word and ends cleanly after the last spoken word.
4. Plan tight filler/dead-air cleanup conservatively (`detect_silence`, `plan_filler_word_removal`) without clipping natural breaths or rhetorical pauses.
5. Plan vertical framing (`9:16`), Reels safe-zone captions (`plan_captions` with `"social_9x16"` + `check_caption_safe_zone`), top-right logo placement, and measure baseline audio with `analyze_loudness`.
6. Present the preview timeline ranges, caption layout, logo placement, and LUFS measurement to the user and **wait for explicit confirmation**.

## Apply & Verify Phase

1. Create a safety backup (`create_project_backup`).
2. Apply sequence framing (`auto_reframe_sequence`), cuts (`apply_edit_plan` / `ripple_remove_timeline_ranges`), 40 ms audio transitions (`add_audio_transition_to_clip`), caption track (`create_caption_track`), top-right logo placement (`set_clip_position`), and normalize audio to `-14 LUFS / -1 dBTP` (`normalize_loudness_file` / `adjust_audio_levels`).
3. Verify structure (`get_sequence_structure`), re-measure audio (`analyze_loudness`), inspect a rendered review frame (`capture_frame`), save (`save_project`), and export only if requested (`export_sequence`).
