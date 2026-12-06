---
description: Measure sequence loudness and normalize to -14 LUFS / -1 dBTP with smooth transitions
---

Run the `vom-loudness` workflow on the active Premiere Pro sequence via Scale One Lab MCP tools. Goal / extra constraints: $ARGUMENTS

Requirements:
1. Run `verify_premiere_connection` and inspect audio tracks (`get_sequence_structure`).
2. Measure baseline integrated LUFS, LRA, and true peak dBTP (`analyze_loudness`), and compute exact dB delta toward `-14 LUFS / -1 dBTP`. Never guess gain adjustments.
3. Show the baseline metrics, proposed gain/normalization target, and any harsh cut needing a 40 ms crossfade; WAIT for confirmation before mutating.
4. After confirmation: normalize (`normalize_loudness_file` / `adjust_audio_levels`), add 40 ms audio transitions (`add_audio_transition_to_clip`) where needed, and **re-measure with `analyze_loudness`** to prove final `-14 LUFS / -1 dBTP` compliance.
