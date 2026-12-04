# Release facts

This page records source-derived release metadata for Scale One Lab MCP. It
does not claim that a version is published, verified on a licensed Adobe host,
or listed in a marketplace.

## Current source release

| Field | Value |
| --- | --- |
| Product | Scale One Lab MCP |
| Version | `1.32.0` |
| npm package | `@scaleonelab/scale-one-lab-mcp` |
| MCP identity | `com.scaleonelab/premiere-pro` |
| Repository | <https://github.com/royalkingg1223-gif/scale-one-lab-mcp> |
| License | MIT |
| Core tools | 453 |
| Default-profile tools | 451 |
| UXP additions | 98 |
| Default profile with UXP | 549 |
| Tool modules | 72 |
| MCP resources | 4 |
| Guided workflows | 29 |
| Premiere compatibility target | 2020–2026 |
| UXP minimum | 25.6.0 |
| Node.js minimum | 20.19.0 |

Source of truth: `release-metadata.json`, `package.json`, and
`registry/server.json`. The generated copy is `public-product-manifest.json`.

## Publication status

- npm publication: **pending manual publish**.
- GitHub release: **not created**.
- MCP Registry listing: **not published**; the `com.scaleonelab` namespace must
  be verified by its owner before submission.
- Live Adobe host verification: **not performed** for this rebranding change.

Do not infer a live release from this repository. Verify the npm package page
and GitHub releases page before publishing installation commands that require a
released artifact.

## Verification boundary

Automated checks in this repository establish package contents, schemas,
routing, bounds, and documented readback contracts. They do not establish
behaviour in a real Premiere Pro or After Effects host. A live claim needs a
supported host, the matching connector, and recorded evidence.
