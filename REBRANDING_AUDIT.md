# Rebranding Audit — Scale One Lab MCP

Date: 2026-12-04
Repository root: `scaleonelab_mcp/`
Upstream project: <https://github.com/leancoderkavy/premiere-pro-mcp>
Target identity: Scale One Lab MCP
Target repository: <https://github.com/royalkingg1223-gif/scale-one-lab-mcp>

## 1. Current project architecture

This is a mature TypeScript MCP server for Adobe Premiere Pro. It is not a
template or a thin wrapper.

```text
MCP client (stdio or authenticated HTTP)
  -> Node/TypeScript server (src/server.ts, src/index.ts, src/http-server.ts)
     -> CEP file bridge (src/bridge/file-bridge.ts)
        -> cep-plugin (CEP panel, ExtendScript/QE DOM)
     -> authenticated UXP WebSocket bridge (src/bridge/uxp-websocket-bridge.ts)
        -> uxp-plugin (Premiere 25.6+ UXP panel)
     -> After Effects CEP bridge (src/bridge/after-effects-bridge.ts)
        -> after-effects-cep-plugin (MOGRT studio)
```

Key entry points and subsystems:

| Area | Location |
| --- | --- |
| npm/CLI entry | `dist/index.js` from `src/index.ts` |
| HTTP transport entry | `dist/http-server.js` from `src/http-server.ts` |
| MCP server creation and tool registration | `src/server.ts` |
| Tool modules | `src/tools/` (72 modules) |
| AI planning, captions, editorial workflows | `src/ai/`, `src/workflows/` |
| CEP bridge and ExtendScript generation | `src/bridge/`, `cep-plugin/` |
| UXP bridge | `src/bridge/uxp-websocket-bridge.ts`, `uxp-plugin/` |
| After Effects connector | `src/bridge/after-effects-*.ts`, `after-effects-cep-plugin/` |
| Security and capability gates | `src/security/` |
| Generated inventories | `src/resources/*.json`, `docs/*inventory.md` |
| Tests | `tests/` (Vitest, mocked hosts; no live Adobe host required) |
| Packaging and release scripts | `scripts/`, `.github/workflows/` |

Build and packaging:

- `npm run build` runs generated-inventory checks, `tsc`, and copies
  `adobe-uxp-coverage.json` into `dist/resources/`.
- `npm run check` runs lint, layer checks, inventory drift checks, build,
  product-manifest validation, branding validation, registry validation,
  quickstart checks, and the full unit test suite.
- `npm pack`, `scripts/verify-npm-package.mjs`, and `npm run pack:check`
  validate the tarball and an isolated install.
- The published package includes `dist/`, CEP/UXP/AE plugin assets, selected
  docs, scripts, and `public-product-manifest.json` via the `files` allowlist.

Pre-rebrand canonical metadata:

| Field | Value |
| --- | --- |
| npm package | `premiere-pro-mcp` |
| CLI binary | `premiere-pro-mcp` |
| MCP name | `io.github.leancoderkavy/premiere-pro` |
| Display name | `MCP for Adobe Premiere Pro` |
| Version | `1.32.0` |
| License | MIT |
| Core tools | 453 (451 default profile) |
| UXP additions | 98 (549 default profile with UXP) |
| Tools modules / resources / workflows | 72 / 4 / 29 |
| Supported Premiere versions | 2020–2026 |
| UXP minimum | 25.6.0 |

Post-rebrand canonical metadata:

| Field | Value |
| --- | --- |
| npm package | `@scaleonelab/scale-one-lab-mcp` |
| CLI binary | `scale-one-lab-mcp` |
| MCP name | `com.scaleonelab/premiere-pro` |
| Display name | `Scale One Lab MCP` |
| Version | `1.32.0` (prepared, not published) |
| License | MIT with the original notice preserved |
| Repository | <https://github.com/royalkingg1223-gif/scale-one-lab-mcp> |
| Core tools | 453 (451 default profile) |
| UXP additions | 98 (549 default profile with UXP) |
| Tools modules / resources / workflows | 72 / 4 / 29 |
| Supported Premiere versions | 2020–2026 |
| UXP minimum | 25.6.0 |

Git state before rebranding:

- Branch: `main`
- One existing commit: `4984a4d Initial release - Scale One Lab MCP`
- No configured Git remote.
- Working tree clean.
- Git user name is already `Scale One Lab`; email is the placeholder
  `YOUR_GITHUB_EMAIL`.
- The GitHub CLI/token identity available from the earlier repository setup is
  `royalkingg1223-gif`. The empty repository
  `royalkingg1223-gif/premiere-pro-mcp` exists from that setup. It must not be
  confused with the original upstream repository.

## 2. Original identifiers discovered

Tracked-file occurrence counts before editing (excluding generated inventories
where noted):

| Identifier | Files |
| --- | --- |
| `premiere-pro-mcp` | 145 |
| `leancoderkavy` | 52 |
| `premiere-pro-mcp.com` | 39 |
| `MCP for Adobe Premiere Pro` | 36 |
| `io.github.leancoderkavy` | 8 |
| `buymeacoffee.com/leancoderkavy` | 4 |
| `premiere-pro-leancoderkavy` (client config key) | 2 |

Major surfaces carrying the old identity:

- `package.json`, `package-lock.json`, `release-metadata.json`
- `README.md` (116 KB marketing-oriented document), 15 localized READMEs
- `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, `AGENTS.md`, `RESEARCH.md`
- `src/index.ts` (CLI help, debug prefix, update commands)
- `src/server.ts` (MCP server name and extension capability key)
- `src/client-config.ts` (generated client keys)
- `src/http-server.ts` (public website redirect and health service name)
- `src/telemetry.ts` (service tag; PostHog key is environment-only)
- `cep-plugin/CSXS/manifest.xml`, `cep-plugin/index.html`,
  `cep-plugin/updater.cjs`
- `uxp-plugin/manifest.json`, `uxp-plugin/index.html`
- `after-effects-cep-plugin/CSXS/manifest.xml`, `.../index.html`
- `claude-desktop/manifest.json`, `claude-desktop/README.md`
- `.claude-plugin/marketplace.json`, `.agents/plugins/marketplace.json`
- `.claude-plugin`/`plugins` skill and plugin metadata
- `.github/workflows/*`, issue templates, `FUNDING.yml`
- `registry/server.json`, `public-product-manifest.json`
- `scripts/publish-npm.mjs`, `verify-npm-package.mjs`,
  `validate-mcp-registry-metadata.mjs`, `generate-public-product-manifest.mjs`,
  `build-claude-desktop.mjs`, `build-uxp-ccx.mjs`, installer/uninstaller scripts
- `docs/` current setup, claims, release, and Marketplace documents
- Tests that assert branding, package names, registry identity, client config
  keys, updater URLs, and release metadata

## 3. Files requiring modification

### Identity and packaging

- `package.json` — name, `mcpName`, description, bin, repository, homepage,
  bugs, author, keywords, funding, metadata.
- `package-lock.json` — regenerate with npm after `package.json` changes.
- `release-metadata.json` — version alignment remains; no count changes.
- `public-product-manifest.json` and its generator.
- `registry/server.json` and registry validation/preflight scripts.
- `README.md` — full replacement.
- `CHANGELOG.md` — add a rebranding entry; preserve history.
- `LICENSE` — add Scale One Lab copyright; preserve the original notice.
- `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `AGENTS.md`,
  `RESEARCH.md`, `PERFORMANCE.md`, `premiere-mcp-setup-guide.md`.
- Localized `README.*.md` files — update current install commands, links, and
  display name without fabricating new translations.
- `.npmignore`, `.gitignore`, `.gitattributes`, `tsconfig.json` — inspect; only
  change if required.

### Runtime and CLI

- `src/index.ts` — CLI name, help text, debug prefix, self-update command,
  fallback package metadata, repository URL.
- `src/client-config.ts` — config keys and usage text.
- `src/server.ts` — MCP server name and `com.scaleonelab/premiere-pro`
  extension capability key.
- `src/http-server.ts` — health service name, removal of the original
  author's website/fly.dev redirect.
- `src/telemetry.ts` — service tag and debug prefix (no hard-coded PostHog
  key exists; telemetry remains opt-in via `POSTHOG_API_KEY`).
- `src/update.ts` — user agent.
- User-facing strings in diagnostics and tools where they name the product.
- `scripts/update-source.mjs` — repository name in error messages.
- `scripts/check-quickstart-locales.mjs` — schema ID only if the test contract
  is intentionally migrated; otherwise preserve.

### Adobe plugins and distribution surfaces

- `cep-plugin/CSXS/manifest.xml` — bundle/display name and menu label only.
  Extension IDs remain `com.mcp.premiere.bridge*`.
- `cep-plugin/index.html`, `styles.css` — UI title and visible branding.
- `cep-plugin/updater.cjs` — npm package name, GitHub release URLs.
- `uxp-plugin/manifest.json` — display name and panel label only. The UXP
  manifest `id` remains `com.ppmcp.premiere.uxp`.
- `uxp-plugin/index.html`, `styles.css` — visible branding.
- `after-effects-cep-plugin/CSXS/manifest.xml` — display name only. Extension
  IDs remain `com.mcp.aftereffects.bridge*`.
- `after-effects-cep-plugin/index.html` — visible branding.
- `claude-desktop/manifest.json`, `claude-desktop/README.md`.
- `.claude-plugin/marketplace.json`, `.agents/plugins/marketplace.json`,
  plugin `.mcp.json` files, plugin/skill metadata.
- Installer scripts in `installer/`, `scripts/install-cep.*`,
  `scripts/uninstall-cep.*`.
- Artifact names for MCPB, UXP CCX, and npm pack checks. CEP asset
  `MCPBridgeCEP.zxp` can remain because it is a technical asset name.

### CI/CD, GitHub, npm

- `.github/workflows/npm-publish.yml` — package name, remove upstream website
  dispatch, keep provenance and verification.
- `.github/workflows/mcp-registry-publish.yml` — repository guard and
  registry identity.
- `.github/workflows/cross-platform.yml`, `cep-release.yml`,
  `claude-desktop-bundle.yml`, `connector-installers.yml`,
  `copilot-setup-steps.yml`, `release-names.yml`, `uxp-package.yml` — artifact
  names and repository references.
- `.github/workflows/fly-deploy.yml` and `fly.toml` — remove original
  author's deployment target; HTTP server remains documented for self-hosting.
- `.github/ISSUE_TEMPLATE/*`, `.github/pull_request_template.md`,
  `.github/FUNDING.yml`, `.github/copilot-instructions.md`,
  `.github/instructions/*`.
- `.buildkite/pipeline.yml` — remove the original Fly.io deploy stage; keep
  build/test.
- `.cursor/`, `.continue/`, `.junie/`, `.windsurf/`, `.agents/` guidance.

### Tests that legitimately change with branding

- `tests/release-metadata.test.ts`
- `tests/release-package.test.ts`
- `tests/client-config.test.ts`
- `tests/cep-updater.test.ts`
- `tests/codex-plugin.test.ts`
- `tests/claims-registry.test.ts`
- `tests/entrypoints-unit.test.ts`
- `tests/mcp-registry-preflight.test.ts`
- `tests/agent-instruction-stubs.test.ts`
- `tests/plugin-launch-pin-capabilities.test.ts`
- `tests/update*.test.ts`
- `tests/diagnostics.test.ts`
- `tests/quickstart-locales.test.ts`
- Fixture and helper files that pin the published package name/version.

Tests are updated only where the expected brand identity changed. Functional
expectations, tool schemas, security gates, and host-behaviour contracts remain
untouched.

## 4. Identifiers that must NOT change blindly

These are technical contracts or integration IDs:

- CEP bundle/extension IDs:
  `com.mcp.premiere.bridge`, `com.mcp.premiere.bridge.panel`,
  `com.mcp.premiere.bridge.headless`
- After Effects CEP IDs: `com.mcp.aftereffects.bridge*`
- UXP manifest ID: `com.ppmcp.premiere.uxp`
- CEP/UXP menu-command IDs and panel entrypoint IDs
- Environment variable names: `PREMIERE_MCP_*`, `PREMIERE_TEMP_DIR`,
  `PREMIERE_TIMEOUT_MS`, `AFTER_EFFECTS_MCP_TEMP_DIR`, `MCP_*`
- Bridge temp directories: `premiere-mcp-bridge`,
  `after-effects-mcp-bridge`
- Local app-data paths used for context/title caches:
  `premiere-pro-mcp` under `%LOCALAPPDATA%`, `Application Support`, and
  `~/.local/state`
- Technical JSON `schemaVersion` strings and schema `$id` URLs (for example
  `premiere-pro-mcp.doctor.v1`, `premiere-pro-mcp.caption-plan`,
  `premiere-pro-mcp.licensed-host-sweep.v1`) remain stable. The product-level
  public manifest schema is rebranded to
  `scale-one-lab-mcp.public-product.v1`; the competitive scorecard schema is
  rebranded as well.
- Generated Adobe API inventory content and documented Adobe API names
- Historical issue/PR links and old changelog entries (provenance)
- Original MIT copyright notice
- The technical connector asset name `MCPBridgeCEP.zxp`
- npm dependency names and Adobe package names

Renaming these would break existing installations, stored context, client
configurations, JSON consumers, or upstream provenance. They are documented as
deliberately retained.

## 5. Potential breaking changes

1. **New npm package identity.** Existing `premiere-pro-mcp` installations
   will not auto-update to `@scaleonelab/scale-one-lab-mcp`.
2. **New CLI name.** Existing scripts invoking `premiere-pro-mcp` must switch
   to `scale-one-lab-mcp`.
3. **New MCP server/extension name.** Clients that key on
   `io.github.leancoderkavy/premiere-pro` see
   `com.scaleonelab/premiere-pro`.
4. **New generated client-config keys.** Newly generated Claude/Cursor/VS
   Code/Codex entries use `scale-one-lab-mcp` instead of
   `premiere-pro-leancoderkavy`.
5. **MCP Registry namespace.** `com.scaleonelab` requires domain ownership /
   publisher verification before the official registry accepts a new listing.
   Local metadata can be prepared, but publication is not claimed.
6. **npm scope.** `@scaleonelab` must exist and the publisher must be a member.
   Package-name availability can be checked without authentication; ownership
   cannot be proven in this environment.
7. **Updater endpoints.** The CEP updater will point at the new repository and
   npm package. Until a release exists there, update checks will report no
   update or fail gracefully.
8. **Removed upstream deployment.** Fly.io deployment to
   `premiere-pro-mcp.fly.dev` and the upstream website redirect are removed.
   The HTTP transport remains available for self-hosting.
9. **Removed upstream website links.** Marketing-site URLs are replaced with
   repository docs. Claims that depended on the upstream site are not carried
   over.
10. **Published-version pins.** Plugin/client pins move to the new package at
    `1.32.0`. npm publication is still pending, so pins resolve only after the
    first publish.

## 6. Build and publishing risks

- A full `npm install` and `npm run build` were run for this audit. `dist/` is
  generated and gitignored.
- Node.js 24.19.0 and npm 11.17.0 are installed; package engines require
  Node.js 20.19+.
- Inventories and generated docs are check-enforced. Rebranding must not edit
  generated inventory content.
- `npm run check` is broad and may take several minutes. Failures must be
  reported, not hidden.
- `npm pack` and isolated install verify executable packaging; Windows path
  length and file locking can affect these checks.
- No Adobe Premiere Pro, After Effects, CEP, or UXP host is available here.
  Live host behaviour cannot be verified and will be reported as unverified.
- The MCP Registry publisher workflow needs OIDC and namespace verification;
  it cannot be exercised locally.
- The npm publish workflow needs `NPM_TOKEN`/trusted publishing and a GitHub
  release; no publish will be performed.
- The private key/certificate for signed CEP packaging is not present; signed
  ZXP generation is a CI/manual release step and cannot be verified locally.
- The original GitHub Actions intentionally pin third-party actions by SHA;
  those pins are preserved.

## 7. Features that must be preserved

- All 453 registered core MCP tools and the 451-tool default profile.
- All 98 authenticated UXP tools and the 549-tool connected surface.
- 72 tool modules, 4 MCP resources, and 29 guided workflows.
- CEP/ExtendScript bridge, UXP bridge, and After Effects MOGRT connector.
- Capability authority profiles, confirmation tokens, idempotency, session
  guards, readback/verification receipts, and refusal semantics.
- stdio and authenticated Streamable HTTP transports.
- Diagnostics, doctor repair plans, support bundle, CEP installer commands,
  and client-config generation.
- Generated Adobe inventories and drift checks.
- npm packaging allowlist and isolated-install verification.
- Windows/macOS CI matrix, coverage thresholds, lint, layer boundaries.
- MIT license and original copyright attribution.
- All existing tests except assertions that encoded the old brand.

## 8. Validation results

Environment: Windows, Node.js 24.19.0, npm 11.17.0, no Adobe host.

| Check | Result |
| --- | --- |
| `npm install --no-audit --no-fund` | Passed, 189 packages |
| `npm run build` | Passed; Adobe inventory 976 symbols from 26.3.0; UXP inventory 3406 symbols from 7.3.1; `tsc` passed |
| Targeted rebrand tests (16 files) | Passed, 160/160 |
| Full `npm test` | 403 files; 10,660 passed, 20 skipped, 6 failed |
| `npm run lint` | Passed |
| `npm run check:layers` | Passed |
| Adobe inventories and drift checks | Passed |
| `product-manifest:check` | Passed |
| `validate:marketplace-branding` | Passed, 6 surfaces |
| `validate:mcp-registry-metadata` | Passed for `com.scaleonelab/premiere-pro@1.32.0` |
| `docs:supported-actions:check` | Passed |
| `docs:quickstart:check` | Passed, 2 translations |
| `cep:reference-inventory:check` | Passed, 2532 files |
| `npm run pack:check` | Passed; isolated CLI install verified |
| `npm pack --dry-run` | 645 files, 2.0 MB packed, 10.5 MB unpacked |
| CLI `--help`, `--version` | Exit 0; version `1.32.0` |
| `npm view @scaleonelab/scale-one-lab-mcp version` | HTTP 404; name appears available, scope ownership unverified |
| `git diff --check` | Clean |
| Live Adobe Premiere/AE verification | Not available in this environment |

The six failing tests are Windows `EPERM` errors when creating symlinks:

- `tests/bridge/bridge-blocking.test.ts` (1)
- `tests/tools/caption-retime.test.ts` (1)
- `tests/tools/timeline-editorial-boundaries.test.ts` (1)
- `tests/tools/timeline-editorial-workflows.test.ts` (1)
- `tests/tools/title-cache-cleanup.test.ts` (2)

Windows Developer Mode is off, the shell is not elevated, and
`SeCreateSymbolicLinkPrivilege` is absent. With `TMP`/`TEMP` pointed at a clean
root (`C:\ProgramData\scale-one-lab-test-temp`), the rest of the suite passes;
the remaining failures occur at `symlinkSync` before the affected assertions
run. No rebrand-related assertion failures were observed.

## 9. Execution checklist

1. Create this audit. ✅
2. Update package metadata, lockfile, release metadata, registry metadata. ✅
3. Rewrite README and update legal/contribution docs. ✅
4. Rebrand source, CLI, MCP identity, UI, and distribution manifests without
   changing Adobe integration IDs. ✅
5. Rebrand GitHub workflows, templates, scripts, and plugin metadata. ✅
6. Remove upstream-only deployment/site/funding references. ✅
7. Update branding assertions in tests. ✅
8. Install dependencies, build, test, lint, pack-check, and inspect tarball. ✅
9. Verify CLI startup, `--help`, `--version`, and generated client config. ✅
10. Commit all changes locally. ✅
11. Create/rename the GitHub repository, configure the remote, and push only
    after validation. ⏳ Remote configured; repository creation and push pending
    owner GitHub access.
12. Report npm publication readiness and the exact publish command without
    publishing. ⏳ Covered by the final handoff report.
