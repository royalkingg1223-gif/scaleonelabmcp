# VOM One-Shot Commands Rules

Follow these safety and editorial rules whenever executing `vom-short`, `vom-split-90s`, `vom-jcut`, `vom-captions`, `vom-loudness`, or `vom-broll-markers`:

1. **Connection Gate:** Call `verify_premiere_connection` first to verify bridge readiness and active sequence identity.
2. **Preview First, Confirm Before Applying:** Generate and show a bounded preview plan (`plan_*` / `preview_*`) with timestamps, cuts, safe-zone estimates, or measured LUFS deltas. Wait for explicit confirmation before mutating Premiere or exporting.
3. **AudioEditor Guardrails:** Keep natural breathing and speaker cadence intact; use 40 ms (`0.04s`) crossfades on audio cut boundaries to prevent gate/splice clicks; normalize delivery loudness to `-14 LUFS / -1 dBTP` and re-measure with `analyze_loudness` afterwards.
4. **Backup & Readback:** Create a backup before compound timeline cuts (`create_project_backup`), attach `idempotency_key` to mutations, and verify final state with fresh readback (`get_sequence_structure`, `list_markers`, `analyze_loudness`) before claiming success.
