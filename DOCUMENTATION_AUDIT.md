# Documentation Audit — Scale One Lab MCP

**Audit date:** 2026-12-04  
**Repository root:** `scaleonelab_mcp/`  
**Canonical public repository:** <https://github.com/royalkingg1223-gif/scaleonelabmcp>  
**Canonical branch:** `main`  
**Authoritative user document:** [`README.md`](README.md)  
**Release source of truth:** `release-metadata.json`, `package.json`, and [`docs/release-facts.md`](docs/release-facts.md)

## Executive summary

The repository is now organized around one authoritative English README. Detailed
technical material remains under `docs/`, while historical research, dated
recommendations, and validation receipts are retained but kept out of the
first-time-user path.

This pass found and corrected three classes of documentation risk:

1. **False publication signals.** The npm package is not published, GitHub
   Releases do not exist, and the MCP Registry listing is not live. The root
   README, setup guide, and quick starts now say that explicitly and lead with
   the source installation.
2. **Stale client configuration.** The portable setup guide used the old
   `premiere-pro` server key and a published-package command. It now uses the
   `scale-one-lab-mcp` server key and source-first commands.
3. **Stale repository references.** Active user documents now point at the
   single canonical repository, `royalkingg1223-gif/scaleonelabmcp`. Historical
   documents retain upstream provenance where that is legally or historically
   required.

Current inventory after consolidation:

| Area | Markdown files |
| --- | ---: |
| Root-level documents | 14 |
| Agent, plugin, and nested documentation | 21 |
| `docs/` core reference and workflow documents | 77 |
| `docs/industry/` research and validation | 5 |
| `docs/quickstart/` guides | 4 |
| `docs/recommendations/` proposals | 52 |
| **Total current Markdown files** | **173** |
| Removed localized root READMEs | 14 |
| **Original Markdown inventory** | **187** |

`docs/` also contains 13 supporting JSON/SVG assets, for 151 total files under
`docs/`. The 14 removed localized READMEs were stale translated summaries; their
technical content duplicated the root README and their publication claims were
false. They are recoverable from commit `e5f6cb2` if localization is restored
later.

## Audit scope and method

- Walked every Markdown file in the repository, excluding `node_modules/`,
  `dist/`, `.git/`, `coverage/`, and `artifacts/`.
- Read the root README, every nested README, every file under `docs/`, the
  portable setup guide, release notes, security/contribution documents, agent
  instruction stubs, plugin skills, and distribution notes.
- Treated `package.json`, `release-metadata.json`, and `docs/release-facts.md`
  as the source of truth for package name, executable name, version, counts,
  and publication status.
- Checked relative Markdown links with a repository-wide link scanner.
- Checked the actual `--print-client-config` output for Claude, Cursor, VS Code,
  and Codex.
- Cross-checked every documented environment variable against `src/`.
- Ran the documentation-sensitive test files listed under
  [Validation](#validation).

## Inventory

The tables below list every current documentation file and its purpose. Paths
are repository-relative. Line counts are from the audit date and will drift as
documents change.

<details>
<summary><strong>Root-level documents (14)</strong></summary>

| File | Lines | Purpose |
| --- | ---: | --- |
| `AGENTS.md` | 214 | Canonical repository instructions for coding agents |
| `CHANGELOG.md` | 1952 | Version history and preserved upstream provenance |
| `CLAUDE.md` | 2 | Claude Code instruction stub pointing to `AGENTS.md` |
| `CODE_OF_CONDUCT.md` | 74 | Contributor Covenant code of conduct |
| `CONTRIBUTING.md` | 172 | Contributor workflow and required checks |
| `CONVENTIONS.md` | 4 | Convention stub pointing to `AGENTS.md` |
| `GEMINI.md` | 2 | Gemini CLI instruction stub pointing to `AGENTS.md` |
| `PERFORMANCE.md` | 35 | Performance notes |
| `README.md` | 565 | Authoritative product, setup, client, tools, and support guide |
| `REBRANDING_AUDIT.md` | 400 | Historical rebranding record |
| `RESEARCH.md` | 620 | Dated API research and capability map |
| `scale-one-lab-mcp-setup-guide.md` | 275 | Portable setup and operating guide for AI assistants |
| `security_best_practices_report.md` | 175 | Repository security and performance review |
| `SECURITY.md` | 35 | Vulnerability reporting and trust model |

</details>

<details>
<summary><strong>Agent, plugin, and nested documentation (21)</strong></summary>

| File | Lines | Purpose |
| --- | ---: | --- |
| `.agents/analytics-tracking-plan.md` | 67 | Internal tracking plan |
| `.continue/rules/repo.md` | 6 | Continue instruction stub |
| `.github/copilot-instructions.md` | 6 | GitHub Copilot repository instructions |
| `.github/instructions/claims.instructions.md` | 8 | Claims instruction stub |
| `.github/instructions/extendscript.instructions.md` | 10 | ExtendScript instruction stub |
| `.github/instructions/mcp-tools.instructions.md` | 10 | MCP tool instruction stub |
| `.github/instructions/uxp.instructions.md` | 10 | UXP instruction stub |
| `.github/ISSUE_TEMPLATE/bug_report.md` | 43 | Bug report issue template |
| `.github/ISSUE_TEMPLATE/feature_request.md` | 38 | Feature request issue template |
| `.github/pull_request_template.md` | 44 | Pull request template |
| `.junie/guidelines.md` | 6 | Junie instruction stub |
| `.windsurf/rules/repo.md` | 10 | Windsurf instruction stub |
| `claude-desktop/README.md` | 62 | Claude Desktop `.mcpb` distribution notes |
| `claude-plugins/premiere-pro/skills/develop-premiere-pro-mcp/SKILL.md` | 91 | Claude plugin development skill |
| `claude-plugins/premiere-pro/skills/edit-premiere-project/SKILL.md` | 281 | Claude plugin editing skill |
| `fork/packs/README.md` | 16 | Signal Theory tool-list notes |
| `plugins/premiere-pro/skills/develop-premiere-pro-mcp/SKILL.md` | 91 | Codex plugin development skill copy |
| `plugins/premiere-pro/skills/edit-premiere-project/SKILL.md` | 281 | Codex plugin editing skill copy |
| `registry/README.md` | 28 | Official MCP Registry publication runbook |
| `uxp-plugin/DISTRIBUTION.md` | 95 | UXP `.ccx` distribution workflow |
| `uxp-plugin/README.md` | 150 | UXP bridge setup and capability notes |

</details>

<details>
<summary><strong><code>docs/</code> core reference and workflow documents (77)</strong></summary>

| File | Lines | Purpose |
| --- | ---: | --- |
| `docs/30-day-launch-plan.md` | 65 | Internal adoption plan |
| `docs/activation-measurement.md` | 45 | Activation measurement boundary |
| `docs/adobe-api-inventory.md` | 27 | Adobe Premiere API inventory guide |
| `docs/adobe-beta-aaf-export-options-drift.md` | 35 | Adobe beta AAFExportOptions drift record |
| `docs/adobe-beta-c2pa-drift.md` | 39 | Adobe beta C2PA drift record |
| `docs/adobe-beta-color-drift.md` | 13 | Adobe beta Color drift record |
| `docs/adobe-beta-frame-rate-drift.md` | 15 | Adobe beta FrameRate drift record |
| `docs/adobe-beta-guid-drift.md` | 14 | Adobe beta Guid drift record |
| `docs/adobe-beta-media-drift.md` | 28 | Adobe beta Media drift record |
| `docs/adobe-beta-media-manager-drift.md` | 31 | Adobe beta MediaManager drift record |
| `docs/adobe-beta-pointf-drift.md` | 13 | Adobe beta PointF drift record |
| `docs/adobe-beta-project-options-drift.md` | 31 | Adobe beta project-options drift record |
| `docs/adobe-beta-rectf-drift.md` | 12 | Adobe beta RectF drift record |
| `docs/adobe-beta-tick-time-drift.md` | 16 | Adobe beta TickTime drift record |
| `docs/adobe-beta-transcript-drift.md` | 31 | Adobe beta TranscriptStatic drift record |
| `docs/adobe-beta-transition-options-drift.md` | 16 | Adobe beta AddTransitionOptions drift record |
| `docs/adobe-beta-work-area-drift.md` | 36 | Adobe beta WorkAreaUtils drift record |
| `docs/adobe-marketplace-release-checklist.md` | 47 | Adobe Marketplace release checklist |
| `docs/adobe-marketplace-resubmission.md` | 51 | Adobe Marketplace resubmission runbook |
| `docs/adobe-uxp-26.3-coverage.md` | 455 | Adobe Premiere UXP 26.3 coverage |
| `docs/adobe-uxp-26.5-coverage.md` | 59 | Adobe Premiere UXP 26.5 coverage |
| `docs/after-effects-render-handoff.md` | 117 | Completed After Effects render to Premiere bin |
| `docs/ai-editorial-workflows.md` | 187 | Local-first AI editorial workflows |
| `docs/assistant-editor-workflows.md` | 44 | Reviewed assistant-editor workflows |
| `docs/captions.md` | 134 | Caption workflow and delivery standard |
| `docs/cep-reference-inventory.md` | 12 | CEP and Premiere scripting reference inventory |
| `docs/claims-registry.md` | 40 | Claims governance and evidence rules |
| `docs/claude-fable-5-1.md` | 133 | Claude Fable 5.1 client guidance |
| `docs/claude-opus-5-5.md` | 91 | Claude Opus 5.5 client guidance |
| `docs/client-configuration.md` | 58 | Exact-path client configuration helper |
| `docs/community-coverage.md` | 34 | Community coverage notes |
| `docs/cross-app-workflows.md` | 75 | Cross-application workflow planning |
| `docs/distribution-readiness.md` | 147 | Distribution readiness and owner gates |
| `docs/doctor-repair-plans.md` | 51 | Previewable local doctor repair plans |
| `docs/editor-requests.md` | 78 | Editor request research and dispositions |
| `docs/editorial-review-workflows.md` | 96 | Reviewed assistant editing |
| `docs/editorial-workflow-host-validation.md` | 82 | Editorial workflow licensed-host validation |
| `docs/extendscript-api-inventory.md` | 8 | Premiere ExtendScript API inventory |
| `docs/film-editorial-workflows.md` | 91 | Film editorial coverage and handoff |
| `docs/filmcraft-improvements.md` | 131 | Filmcraft-inspired improvements and evidence |
| `docs/gpt-6-astra.md` | 97 | GPT-6 Astra client guidance |
| `docs/gpt-6-sol-luna.md` | 96 | GPT-6 Sol and Luna client guidance |
| `docs/host-api-limitations.md` | 77 | Host and API limitation ledger |
| `docs/hosted-mcp-product-boundary.md` | 40 | Hosted HTTP product boundary |
| `docs/lecture-caption-workflow.md` | 100 | Guided lecture-caption workflow |
| `docs/licensed-host-sweep.md` | 74 | Licensed-host sweep record |
| `docs/mcp-2026-07-28-capabilities.md` | 90 | MCP 2026-07-28 capability report |
| `docs/mogrt-authoring.md` | 121 | Guarded After Effects MOGRT authoring |
| `docs/native-sdk-header-inventory.md` | 80 | Native SDK header-inventory receipt |
| `docs/next-improvement-pr-roadmap.md` | 134 | Improvement roadmap |
| `docs/posthog-events.md` | 127 | PostHog setup audit |
| `docs/premiere-doc-inventory.md` | 8 | Adobe Premiere UXP documentation inventory |
| `docs/premiere-surface-registry.md` | 106 | Premiere API and documentation surface registry |
| `docs/project-context-engine.md` | 74 | Revisioned project context engine |
| `docs/project-intake-host-validation.md` | 77 | Project Intake licensed-host validation |
| `docs/qualified-licensed-premiere-run-checklist.md` | 38 | Qualified licensed-Premiere run checklist |
| `docs/release-conventions.md` | 54 | Release naming and version conventions |
| `docs/release-facts.md` | 49 | Source-derived release metadata and publication status |
| `docs/supported-actions.md` | 603 | Generated catalog of registered tools |
| `docs/temporal-render-fixtures.md` | 71 | Repeatable temporal and interchange evidence |
| `docs/third-wave-uxp-workflows.md` | 298 | Third-wave stable UXP workflows |
| `docs/uxp-capability-foundation.md` | 49 | UXP capability probe and transport foundation |
| `docs/uxp-clone-workflows.md` | 46 | Guarded append-only track-item duplicates |
| `docs/uxp-copy-clips-workflows.md` | 85 | Copying clips between sequences |
| `docs/uxp-hybrid-addon-receipt.md` | 62 | UXP Hybrid addon-layout receipt |
| `docs/uxp-hybrid-benchmark.md` | 119 | UXP Hybrid benchmark and promotion gate |
| `docs/uxp-hybrid-ccx-receipt.md` | 133 | UXP Hybrid CCX archive receipt |
| `docs/uxp-js-api-inventory.md` | 10 | Adobe UXP JavaScript API inventory |
| `docs/uxp-next-ten-workflows.md` | 278 | Next ten stable UXP workflows |
| `docs/uxp-ripple-delete-workflows.md` | 49 | Guarded contiguous track-item ripple delete |
| `docs/uxp-slide-workflows.md` | 46 | Guarded track-item slides |
| `docs/uxp-slip-workflows.md` | 46 | Guarded track-item slips |
| `docs/uxp-stable-workflows.md` | 349 | Stable Premiere UXP workflow expansion |
| `docs/uxp-unique-identity-workflows.md` | 24 | Unique serializable identity inspection |
| `docs/uxp-unnest-workflows.md` | 62 | Clone-based unnest |
| `docs/verify-925-windows.md` | 8 | KAV-312 live Premiere 26.x verification note |
| `docs/workflow-proof-runbook.md` | 58 | Review and proof model for workflows |

</details>

<details>
<summary><strong><code>docs/industry/</code> research and validation (5)</strong></summary>

| File | Lines | Purpose |
| --- | ---: | --- |
| `docs/industry/feature-editor-workflow-plan-2026-09-08.md` | 154 | Feature editing research and implementation plan |
| `docs/industry/film-editor-workflow-research-plan-2026-09-06.md` | 289 | Film editor and assistant editor workflow plan |
| `docs/industry/host-validation-2026-08-22.md` | 61 | Project Intake host-validation record |
| `docs/industry/project-intake-workflow.md` | 558 | Project Intake Assistant contract |
| `docs/industry/security-and-design-partner-pilot.md` | 503 | Security and design-partner pilot proposal |

</details>

<details>
<summary><strong><code>docs/quickstart/</code> guides (4)</strong></summary>

| File | Lines | Purpose |
| --- | ---: | --- |
| `docs/quickstart/README.md` | 17 | Translation policy and locale index |
| `docs/quickstart/en.md` | 86 | Maintained English quick start |
| `docs/quickstart/es.md` | 91 | Machine-assisted Spanish quick start |
| `docs/quickstart/ja.md` | 84 | Machine-assisted Japanese quick start |

</details>

<details>
<summary><strong><code>docs/recommendations/</code> proposals (52)</strong></summary>

| File | Lines | Purpose |
| --- | ---: | --- |
| `docs/recommendations/2026-08-18/01-http-route-admission.md` | 26 | Recommendation 01: exact HTTP route admission |
| `docs/recommendations/2026-08-18/02-http-request-bounds.md` | 25 | Recommendation 02: bound HTTP requests and sockets |
| `docs/recommendations/2026-08-18/03-auth-scoped-throttling.md` | 25 | Recommendation 03: authorization-scoped throttling |
| `docs/recommendations/2026-08-18/04-operation-scheduler.md` | 26 | Recommendation 04: Premiere operation scheduler |
| `docs/recommendations/2026-08-18/05-mcp-tasks.md` | 27 | Recommendation 05: negotiated MCP Tasks |
| `docs/recommendations/2026-08-18/06-output-schemas.md` | 25 | Recommendation 06: strict tool output schemas |
| `docs/recommendations/2026-08-18/07-schema-fidelity.md` | 26 | Recommendation 07: JSON Schema constraint fidelity |
| `docs/recommendations/2026-08-18/08-artifact-resource-links.md` | 26 | Recommendation 08: contained artifact resource links |
| `docs/recommendations/2026-08-18/09-workflow-tool-packs.md` | 25 | Recommendation 09: workflow-scoped tool packs |
| `docs/recommendations/2026-08-18/10-cacheable-discovery.md` | 25 | Recommendation 10: cacheable discovery with invalidation |
| `docs/recommendations/2026-08-18/11-uxp-backpressure.md` | 25 | Recommendation 11: UXP bridge backpressure |
| `docs/recommendations/2026-08-18/12-uxp-auth-header.md` | 25 | Recommendation 12: remove UXP tokens from URLs |
| `docs/recommendations/2026-08-18/13-uxp-heartbeat.md` | 25 | Recommendation 13: UXP connection liveness |
| `docs/recommendations/2026-08-18/14-uxp-project-index.md` | 26 | Recommendation 14: revisioned in-panel project index |
| `docs/recommendations/2026-08-18/15-paginated-project-discovery.md` | 25 | Recommendation 15: paginated project discovery |
| `docs/recommendations/2026-08-18/16-context-delta-capture.md` | 25 | Recommendation 16: project-context delta capture |
| `docs/recommendations/2026-08-18/17-live-host-lab.md` | 25 | Recommendation 17: reproducible live-host compatibility lab |
| `docs/recommendations/2026-08-18/18-transcript-language-cache.md` | 26 | Recommendation 18: capability-aware transcript language cache |
| `docs/recommendations/2026-08-18/19-object-mask-audit.md` | 25 | Recommendation 19: bounded Object Mask audit |
| `docs/recommendations/2026-08-18/20-aaf-verification.md` | 27 | Recommendation 20: AAF artifact verification |
| `docs/recommendations/2026-08-18-round-2/21-stateless-mcp-migration.md` | 22 | Recommendation 21: stateless MCP 2026-07-28 migration |
| `docs/recommendations/2026-08-18-round-2/22-mrtr-confirmation.md` | 22 | Recommendation 22: MRTR confirmation for consequential edits |
| `docs/recommendations/2026-08-18-round-2/23-routing-header-integrity.md` | 22 | Recommendation 23: MCP routing-header integrity |
| `docs/recommendations/2026-08-18-round-2/24-request-capability-envelope.md` | 22 | Recommendation 24: per-request capability envelope |
| `docs/recommendations/2026-08-18-round-2/25-extension-negotiation.md` | 22 | Recommendation 25: formal MCP extension negotiation |
| `docs/recommendations/2026-08-18-round-2/26-request-scoped-observability.md` | 22 | Recommendation 26: request-scoped observability migration |
| `docs/recommendations/2026-08-18-round-2/27-protocol-deprecation-ledger.md` | 22 | Recommendation 27: protocol deprecation ledger |
| `docs/recommendations/2026-08-18-round-2/28-mcp-error-taxonomy.md` | 21 | Recommendation 28: MCP error taxonomy and allocation |
| `docs/recommendations/2026-08-18-round-2/29-uxp-api-era-adapter.md` | 22 | Recommendation 29: UXP API-era compatibility adapter |
| `docs/recommendations/2026-08-18-round-2/30-host-capability-attestation.md` | 22 | Recommendation 30: signed host capability attestation |
| `docs/recommendations/2026-08-18-round-2/31-adobe-sample-parity.md` | 21 | Recommendation 31: Adobe sample parity drift check |
| `docs/recommendations/2026-08-18-round-2/32-transaction-deadline-readback.md` | 22 | Recommendation 32: transaction deadline and readback budget |
| `docs/recommendations/2026-08-18-round-2/33-uxp-permission-minimization.md` | 22 | Recommendation 33: generated UXP permission minimization |
| `docs/recommendations/2026-08-18-round-2/34-filesystem-token-lifecycle.md` | 22 | Recommendation 34: UXP filesystem token lifecycle |
| `docs/recommendations/2026-08-18-round-2/35-bridge-protocol-versioning.md` | 22 | Recommendation 35: versioned UXP bridge protocol |
| `docs/recommendations/2026-08-18-round-2/36-context-retention-policy.md` | 21 | Recommendation 36: privacy-safe context retention policy |
| `docs/recommendations/2026-08-18-round-2/37-transcript-roundtrip-integrity.md` | 21 | Recommendation 37: transcript round-trip integrity |
| `docs/recommendations/2026-08-18-round-2/38-metadata-batch-planner.md` | 21 | Recommendation 38: metadata batch planner |
| `docs/recommendations/2026-08-18-round-2/39-sequence-sandbox-verification.md` | 21 | Recommendation 39: sequence-sandbox verification mode |
| `docs/recommendations/2026-08-18-round-2/40-export-reconciliation.md` | 22 | Recommendation 40: export artifact reconciliation |
| `docs/recommendations/2026-08-19-round-3/41-mcp-subscription-stream.md` | 22 | Recommendation 41: filtered MCP subscription stream |
| `docs/recommendations/2026-08-19-round-3/42-contextual-completions.md` | 22 | Recommendation 42: contextual prompt and resource completions |
| `docs/recommendations/2026-08-19-round-3/43-mrtr-roots-boundary.md` | 22 | Recommendation 43: MRTR roots as an explicit workspace boundary |
| `docs/recommendations/2026-08-19-round-3/44-resource-context-annotations.md` | 22 | Recommendation 44: resource annotations and context budgets |
| `docs/recommendations/2026-08-19-round-3/45-prompt-resource-injection-boundary.md` | 21 | Recommendation 45: prompt and resource injection boundary |
| `docs/recommendations/2026-08-19-round-3/46-mcp-end-to-end-ping.md` | 21 | Recommendation 46: layered MCP end-to-end ping |
| `docs/recommendations/2026-08-19-round-3/47-resource-uri-policy.md` | 22 | Recommendation 47: canonical MCP resource URI policy |
| `docs/recommendations/2026-08-19-round-3/48-c2pa-inspection-lab.md` | 22 | Recommendation 48: experimental C2PA inspection lab |
| `docs/recommendations/2026-08-19-round-3/49-external-launch-policy.md` | 22 | Recommendation 49: UXP external-launch policy |
| `docs/recommendations/2026-08-19-round-3/50-keyframe-semantic-verification.md` | 22 | Recommendation 50: keyframe semantic verification |
| `docs/recommendations/2026-08-28/01-silence-review-marker-plan.md` | 30 | Silence review marker plan |
| `docs/recommendations/2026-08-28/02-marker-anchored-review-frames.md` | 29 | Marker-anchored review frames |

</details>

### Supporting non-Markdown documentation assets

| File | Purpose |
| --- | --- |
| `docs/assets/scale-one-lab-mcp-workflow.svg` | Illustrated architecture diagram used by the README |
| `docs/claims-registry.json` | Machine-readable claims registry |
| `docs/filmcraft-improvements.json` | Filmcraft improvement evidence data |
| `docs/film-editorial-workflows.example.json` | Film editorial manifest example |
| `docs/licensed-host-report.template.json` | Licensed-host report template |
| `docs/licensed-host-sweep.matrix.json` | Licensed-host sweep matrix |
| `docs/licensed-host-sweep.schema.json` | Licensed-host sweep schema |
| `docs/licensed-host-sweep.template.json` | Licensed-host sweep template |
| `docs/project-intake-host-report.schema.json` | Project Intake report schema |
| `docs/project-intake-host-report.template.json` | Project Intake report template |
| `docs/quickstart/locales.json` | Quick-start locale manifest |
| `docs/temporal-render-fixtures.matrix.json` | Temporal render fixture matrix |
| `docs/workflow-proof-receipt.template.json` | Workflow proof receipt template |

## Removed localized root READMEs

The following files were removed during consolidation. They duplicated the root
README in translation, included stale npm-publication claims, and were not
linked from the authoritative README. They are recoverable from commit
`e5f6cb2` if a maintained localization program is restarted.

| Removed file | Language | Duplicate content | Reason removed |
| --- | --- | --- | --- |
| `README.ar.md` | Arabic | Translated summary, feature bullets, quick start | Claimed npm publication; stale install path |
| `README.de.md` | German | Translated summary, feature bullets, quick start | Claimed npm publication; stale install path |
| `README.es.md` | Spanish | Translated summary, feature bullets, quick start | Claimed npm publication; stale install path |
| `README.fr.md` | French | Translated summary, feature bullets, quick start | Claimed npm publication; stale install path |
| `README.hi.md` | Hindi | Translated summary, feature bullets, quick start | Claimed npm publication; stale install path |
| `README.id.md` | Indonesian | Translated summary, feature bullets, quick start | Claimed npm publication; stale install path |
| `README.it.md` | Italian | Translated summary, feature bullets, quick start | Claimed npm publication; stale install path |
| `README.ja.md` | Japanese | Translated summary, feature bullets, quick start | Claimed npm publication; stale install path |
| `README.ko.md` | Korean | Translated summary, feature bullets, quick start | Claimed npm publication; stale install path |
| `README.pt-BR.md` | Brazilian Portuguese | Translated summary, feature bullets, quick start | Claimed npm publication; stale install path |
| `README.ru.md` | Russian | Translated summary, feature bullets, quick start | Claimed npm publication; stale install path |
| `README.tr.md` | Turkish | Translated summary, feature bullets, quick start | Claimed npm publication; stale install path |
| `README.zh-CN.md` | Simplified Chinese | Translated summary, feature bullets, quick start | Claimed npm publication; stale install path |
| `README.zh-TW.md` | Traditional Chinese | Translated summary, feature bullets, quick start | Claimed npm publication; stale install path |

## Duplicate content

| Overlap | Files involved | Finding | Decision |
| --- | --- | --- | --- |
| Installation and first-run commands | `README.md`, `scale-one-lab-mcp-setup-guide.md`, `docs/quickstart/en.md`, `docs/quickstart/es.md`, `docs/quickstart/ja.md` | Same install, verification, and removal flow at different lengths | Root README is authoritative; setup guide is portable assistant context; quick starts are short source-first paths |
| Client configuration | `README.md`, `docs/client-configuration.md`, setup guide, model guidance docs | JSON/TOML entries repeat across documents | Root README has current examples; `docs/client-configuration.md` explains the exact-path helper and merge rules |
| Tool catalog | `README.md`, `docs/supported-actions.md` | README summarizes categories; catalog lists every registered action | Generated catalog is authoritative; README stays a summary |
| Release status and counts | `README.md`, `docs/release-facts.md`, `registry/README.md` | Counts and publication status appear in several places | `docs/release-facts.md` is the source-derived record; README links to it |
| UXP capability detail | `README.md`, `uxp-plugin/README.md`, `uxp-plugin/DISTRIBUTION.md`, `docs/uxp-*.md` | README gives the setup path; technical docs repeat capability boundaries | README summarizes; UXP docs remain the detailed contract |
| Safety and proof model | `README.md`, `docs/claims-registry.md`, `docs/host-api-limitations.md`, `docs/workflow-proof-runbook.md` | Verification language appears in multiple layers | Preserve all layers; each serves a different audience |
| Agent instructions | `AGENTS.md` plus `CLAUDE.md`, `GEMINI.md`, `CONVENTIONS.md`, `.github/copilot-instructions.md`, `.continue/rules/repo.md`, `.windsurf/rules/repo.md`, `.junie/guidelines.md` | Stubs intentionally point to one canonical file | Keep stubs thin; `AGENTS.md` remains canonical |
| Plugin skill copies | `claude-plugins/premiere-pro/skills/*`, `plugins/premiere-pro/skills/*` | Two distribution layouts contain the same two skills | Intentional duplicate; keep both copies synchronized |
| Historical proposals | `docs/recommendations/**` | Many small proposals overlap in theme | Retain as dated proposals; do not link them from the first-run path |
| Research and validation | `docs/industry/**`, `RESEARCH.md`, `docs/licensed-host-sweep.md` | Dated plans and evidence overlap with current product docs | Retain as historical evidence; current contracts live in active docs |
| Localized summaries | 14 removed `README.*.md` files | Translated duplicates of the root README | Removed; root README is the single authoritative document |

## Outdated information found and corrected

| File or area | Outdated information | Action taken |
| --- | --- | --- |
| `README.md` | npm badge implied a live package; old repository slug; wrong `MCP_OAUTH_PUBLIC_URL` name | Replaced with publication-pending badge, `scaleonelabmcp` URLs, and `MCP_PUBLIC_URL` |
| `README.md` | Release section could be read as a live release | Added explicit source-first release status and linked `docs/release-facts.md` |
| `scale-one-lab-mcp-setup-guide.md` | Used server key `premiere-pro`; said “Install the published package”; linked release downloads and `npx` commands without a publication caveat | Renamed file; switched to `scale-one-lab-mcp`; source-first setup; publication caveats |
| `docs/quickstart/en.md` | Told Claude Desktop users to install from the “current GitHub release” | Replaced with source-first install and post-publication release wording |
| `docs/quickstart/es.md` | Same stale release/global-npm path | Synchronized with the English source |
| `docs/quickstart/ja.md` | Same stale release/global-npm path | Synchronized with the English source |
| `README.*.md` (14 files) | Claimed the package was published on npm and used global npm commands | Removed; see [Removed localized root READMEs](#removed-localized-root-readmes) |
| `docs/client-configuration.md` | Referenced the unrelated `adobe-premiere-pro-mcp` package and an external repository link | Replaced with package/executable separation and current source links |
| `docs/host-api-limitations.md` | Linked old upstream issue URLs that are not part of this repository | Replaced with plain `upstream #...` provenance references |
| `docs/film-editorial-workflows.md` | Linked an old upstream research PR | Replaced with plain `upstream research PR #476` provenance |
| `docs/claude-opus-5-5.md` | Relative `README.md#cursor` link resolved to `docs/README.md` | Corrected to `../README.md#cursor` |
| `README.md` documentation map | Linked the old setup-guide filename | Updated to `scale-one-lab-mcp-setup-guide.md` |
| Repository metadata | Active package, manifests, workflows, and source URLs still used the old repository slug | Updated to `royalkingg1223-gif/scaleonelabmcp` in the working tree |
| `CHANGELOG.md` | Contains historical old npm commands, website URLs, and upstream issue links | Preserved intentionally as version history |
| `REBRANDING_AUDIT.md` | Historical rebranding record | Retained; target repository updated to the current canonical slug |
| `RESEARCH.md`, `docs/industry/**` | Dated upstream links and research context | Retained as historical provenance, not active onboarding |

## Information that must be preserved

- **License and attribution.** The MIT license and the original copyright notice
  must remain in [`LICENSE`](LICENSE). The upstream project attribution in the
  README and `CHANGELOG.md` is provenance, not an installation instruction.
- **Package and executable identity.** `@scaleonelab/scale-one-lab-mcp` is the
  npm package; `scale-one-lab-mcp` is the executable. Do not rename either
  without a coordinated release.
- **Adobe technical identifiers.** CEP/UXP/AE extension IDs, bridge protocol
  names, environment variable names, and local data paths remain unchanged for
  compatibility with existing installations.
- **Release facts.** `docs/release-facts.md` records version `1.32.0`, 453 core
  tools, 451 default-profile tools, 98 UXP additions, 549 tools with UXP, 72
  modules, 4 resources, 29 workflows, and the pending publication status.
- **Safety boundaries.** Mutating tools are capability-gated; UXP failures do
  not silently fall back to CEP or QE; `unsafe-script` stays opt-in; automated
  tests are not live-host proof.
- **CEP and UXP distinction.** CEP is the compatibility bridge; UXP is the
  capability-gated Premiere 25.6+ backend. Neither should be described as a
  universal replacement for the other.
- **After Effects optionality.** The AE connector is separate from the Premiere
  CEP panel and is required only for MOGRT and render-handoff workflows.
- **Support and security paths.** `SECURITY.md`, `CONTRIBUTING.md`,
  `CODE_OF_CONDUCT.md`, and the issue templates must remain available.
- **Historical evidence.** Dated research, host-validation records, drift
  reports, and recommendation proposals are retained for auditability even when
  they are not current user guidance.

## Recommended final documentation structure

```text
README.md                              authoritative product and setup guide
DOCUMENTATION_AUDIT.md                 this inventory and consolidation record
CHANGELOG.md                           version history; keep separate
CONTRIBUTING.md                        contributor workflow; keep separate
SECURITY.md                            vulnerability reporting
CODE_OF_CONDUCT.md                     community conduct
AGENTS.md                              canonical coding-agent instructions
scale-one-lab-mcp-setup-guide.md       portable assistant setup guide
docs/
  quickstart/                          short source-first quick starts
  client-configuration.md              exact-path client helper
  supported-actions.md                 generated tool catalog
  release-facts.md                     source-derived release record
  host-api-limitations.md              host and API boundaries
  claims-registry.md                   claims governance
  hosted-mcp-product-boundary.md       HTTP transport boundary
  workflow-proof-runbook.md            review and proof model
  uxp-*.md                             UXP capability and workflow detail
  mogrt-authoring.md                   After Effects MOGRT authoring
  after-effects-render-handoff.md      After Effects render handoff
  distribution-readiness.md            release and owner gates
  industry/                            historical research and validation
  recommendations/                     historical proposals
uxp-plugin/README.md                   UXP bridge detail
uxp-plugin/DISTRIBUTION.md             UXP `.ccx` distribution
claude-desktop/README.md               Claude Desktop bundle detail
registry/README.md                     MCP Registry publication runbook
plugins/ and claude-plugins/           client plugin skill copies
```

The first-run path should link only to `README.md`, `docs/quickstart/`,
`docs/client-configuration.md`, `docs/supported-actions.md`,
`docs/release-facts.md`, `docs/host-api-limitations.md`, and the UXP/AE setup
documents. Historical research and proposals remain in the repository but are
not part of the first-time-user path.

## Validation

### Relative links

Repository-wide relative Markdown link scan: **0 broken links** after the
`docs/claude-opus-5-5.md` fix and creation of this audit file.

### Documentation tests

```text
npx vitest run tests/release-metadata.test.ts tests/quickstart-locales.test.ts \
  tests/agent-instruction-stubs.test.ts tests/cep-install.test.ts \
  tests/claude-fable-5-1.test.ts tests/new-frontier-models.test.ts \
  tests/claims-registry.test.ts
```

Result: **7 test files passed, 27 tests passed.**

Additional checks:

- `npm run docs:quickstart:check` — structure and locale markers.
- `npm run check:release-metadata` — README counts, version pin, and catalog
  alignment.
- `npm run docs:supported-actions:check` — generated tool catalog is current.
- `npm run product-manifest:check` — public product manifest is current.

### Client configuration output

The actual `node dist/index.js --print-client-config` output was checked for
`claude`, `cursor`, `vscode`, and `codex`. The helper emits:

- `mcpServers` JSON for Claude and Cursor;
- a `servers` JSON entry with `"type": "stdio"` for VS Code;
- a `[mcp_servers.scale-one-lab-mcp]` TOML table for Codex.

### Environment variables

Documented names were cross-checked against `src/`: `PREMIERE_TEMP_DIR`,
`PREMIERE_TIMEOUT_MS`, `PREMIERE_MCP_CAPABILITIES`,
`PREMIERE_MCP_TOOL_PACKS`, `PREMIERE_MCP_TOOL_LIST`,
`PREMIERE_MCP_SCHEMA_PROFILE`, `PREMIERE_MCP_DEBUG`,
`PREMIERE_MCP_PROTOCOL_MODE`, `PREMIERE_UXP_TOKEN`, `PREMIERE_UXP_PORT`,
`PREMIERE_BRIDGE_MODE`, `AFTER_EFFECTS_MCP_TEMP_DIR`, `MCP_AUTH_TOKEN`,
`MCP_OAUTH_ISSUER`, `MCP_OAUTH_JWKS_URI`, `MCP_OAUTH_AUDIENCE`,
`MCP_PUBLIC_URL`, `POSTHOG_API_KEY`, and `POSTHOG_HOST`.

### Not verified

- Live Adobe Premiere Pro or After Effects behaviour. No licensed host was
  available in this pass.
- npm publication. `@scaleonelab/scale-one-lab-mcp` is prepared for publication
  but not live.
- GitHub Releases, Claude Desktop `.mcpb` assets, UXP `.ccx` assets, or MCP
  Registry listing.
- GitHub push or branch creation. The local remote still points at the old
  repository slug.
- Six Windows symlink tests previously failed with `EPERM` because Developer
  Mode and symlink privilege are absent. This is an environment limitation, not
  a documentation failure.

## Consolidation decisions

| Action | Files |
| --- | --- |
| Created | `DOCUMENTATION_AUDIT.md` |
| Rewritten | `README.md` |
| Renamed | `premiere-mcp-setup-guide.md` → `scale-one-lab-mcp-setup-guide.md` |
| Updated for source-first setup | `scale-one-lab-mcp-setup-guide.md`, `docs/quickstart/en.md`, `docs/quickstart/es.md`, `docs/quickstart/ja.md` |
| Updated for accuracy | `docs/client-configuration.md`, `docs/host-api-limitations.md`, `docs/film-editorial-workflows.md`, `docs/claude-opus-5-5.md` |
| Removed as stale duplicates | 14 `README.*.md` localized summaries |
| Retained unchanged | `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `LICENSE`, `AGENTS.md`, active `docs/` references, historical `docs/industry/` and `docs/recommendations/` |
| Concurrent metadata update retained | `package.json`, `public-product-manifest.json`, `registry/server.json`, plugin manifests, `.github` workflow/template URLs, `src/index.ts`, `cep-plugin/updater.cjs`, and related tests now point at `royalkingg1223-gif/scaleonelabmcp` |

## Approval gate

No documentation push or npm publication has been performed.

Before the single repository is pushed:

1. Approve these documentation changes.
2. Update the local `origin` remote from
   `https://github.com/royalkingg1223-gif/scale-one-lab-mcp.git` to
   `https://github.com/royalkingg1223-gif/scaleonelabmcp.git`.
3. Commit the documentation and metadata changes on `main`.
4. Push `main` to the new repository and verify the branch and README render.
5. Publish npm separately only after scope ownership and package availability
   are verified. Do not treat the source-derived version pin as publication
   evidence.
