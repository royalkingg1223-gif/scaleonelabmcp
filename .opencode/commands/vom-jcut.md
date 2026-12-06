---
description: Preview and add J-cut audio leads before visual cuts with 40 ms crossfades
---

Run the `vom-jcut` workflow on the active Premiere Pro sequence via Scale One Lab MCP tools. Goal / extra constraints: $ARGUMENTS

Requirements:
1. Run `verify_premiere_connection` and inspect track geometry + clip handles (`get_sequence_structure`).
2. Identify visual cut boundaries with clean head handles so incoming audio leads by 0.25-1.0 s without colliding with preceding dialogue, then build a preview (`preview_extended_edit_plan`).
3. Present the preview table (clip IDs, audio offset deltas, 40 ms crossfades) and WAIT for confirmation before mutating.
4. After confirmation: `create_project_backup`, execute `apply_extended_edit_plan`, add 40 ms (`0.04s`) Constant Power audio crossfades (`add_audio_transition_to_clip`), verify with `verify_timeline_postconditions` and `get_sequence_structure`, and `save_project`.
