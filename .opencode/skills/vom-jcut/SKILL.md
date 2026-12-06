---
name: vom-jcut
description: Use when adding J-cut audio leads before visual cuts with 40 ms crossfades while preserving spoken dialogue continuity
---

# VOM J-Cut

Introduce natural audio lead-ins (**J-cuts**) across scene or B-roll cut boundaries while preventing audio pops and clipped breaths.

## Preview Phase (Read-Only)

1. Connect (`verify_premiere_connection`) and inspect timeline tracks and clip handles (`get_sequence_structure`).
2. Identify visual cut boundaries and check available head handles so incoming audio leads by 0.25–1.0 s cleanly without colliding with preceding speech.
3. Build a preview via `preview_extended_edit_plan` showing exact clip IDs, audio offset deltas, and 40 ms (`0.04s`) crossfade placements (`add_audio_transition_to_clip`).
4. Present the preview table and **wait for user confirmation**.

## Apply & Verify Phase

1. Back up the project (`create_project_backup`).
2. Execute the approved extended edit plan (`apply_extended_edit_plan`) and add 40 ms Constant Power audio crossfades (`add_audio_transition_to_clip`) on every modified audio junction.
3. Verify affected video/audio bounds (`verify_timeline_postconditions` and `get_sequence_structure`) and save (`save_project`).
