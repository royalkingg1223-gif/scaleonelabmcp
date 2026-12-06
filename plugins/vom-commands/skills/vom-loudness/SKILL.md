---
name: vom-loudness
description: Use when measuring sequence audio levels and normalizing delivery output to -14 LUFS and -1 dBTP with smooth transitions
---

# VOM Loudness

Measure audio before touching gain, normalize precisely to **`-14 LUFS` / `-1 dBTP`**, prevent clicks at cuts, and re-measure to prove tolerance.

## Preview Phase (Read-Only)

1. Run `verify_premiere_connection` and inspect audio tracks (`get_sequence_structure`).
2. Run `analyze_loudness` to measure baseline integrated LUFS, LRA, and true peak (dBTP). Never guess gain adjustments.
3. Compute the exact dB adjustment delta toward `-14 LUFS / -1 dBTP` and identify harsh edit boundaries needing 40 ms crossfades.
4. Show the baseline metrics and proposed gain/normalization settings to the user and **wait for confirmation**.

## Apply & Verify Phase

1. Apply normalization or gain adjustments (`normalize_loudness_file` / `adjust_audio_levels`) and 40 ms crossfades on boundaries (`add_audio_transition_to_clip`) when appropriate.
2. **Mandatory self re-measure:** re-run `analyze_loudness` on the resulting media/output and report verified LUFS and dBTP before finishing.
