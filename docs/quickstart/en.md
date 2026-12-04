# Scale One Lab MCP quick start

This is the maintained English source for the translated quick-start guides.
Use it with the repository [README](../../README.md), which has the full
client configuration and source-install details.

<!-- quickstart:section=before-you-start -->
## Before you start

Use a copy of a test project, not active client work. The local MCP server, the
Premiere connector, and your AI client must run on the same computer. Start
with a read-only connection check; installation and a green panel status do not
prove an editing workflow has succeeded in a licensed host.

<!-- quickstart:section=install -->
## Install the server and connector

The npm package is prepared for publication but is not published yet. Until it
is published, install from source:

```bash
git clone https://github.com/royalkingg1223-gif/scaleonelabmcp.git
cd scaleonelabmcp
npm ci
npm run build
npm run install-cep
```

Configure the client with the exact-path entry printed by:

```bash
node dist/index.js --print-client-config claude
```

Replace `claude` with `cursor`, `vscode`, or `codex` for those clients. The
English README has the full client examples and the post-publication npm
commands.

For Claude Desktop, the `.mcpb` bundle and separate Premiere connector are not
published yet. After publication, install them from the matching GitHub release
and restart both apps.

<!-- quickstart:section=prove-connection -->
## Prove the connection safely

1. Open Premiere, open the copied test project, and open an active sequence.
2. In Premiere, choose **Window > Extensions > Scale One Lab MCP**.
   “Running” means the panel bridge is available; it is not a completed-edit
   claim.
3. Run the local preflight from the source checkout:

   ```bash
   node dist/index.js --doctor
   ```

4. Ask the AI client: `Run verify_premiere_connection. Make no changes.`

The local doctor reports package/configuration discovery. The MCP response
reports the selected bridge, project, and sequence readiness without returning
project details. Treat a failure or missing sequence as a setup result to fix,
not as permission to retry a mutation.

<!-- quickstart:section=first-edit -->
## Make the first edit deliberately

After the read-only check succeeds, ask for a bounded plan against the copied
test sequence. Review the target, changes, and confirmation boundary before
allowing an edit. Re-inspect the sequence afterwards and use Undo to verify the
fixture returns to its previous state.

<!-- quickstart:section=remove -->
## Remove the connector

Fully quit Premiere first, then remove only this CEP connector from the source
checkout:

```bash
node dist/index.js --uninstall-cep
```

If you installed the global npm package after publication, use
`scale-one-lab-mcp --uninstall-cep` instead. This leaves Adobe's shared debug
setting unchanged so other CEP extensions are not disrupted. Remove the MCP
server from the AI client's configuration and uninstall the npm package
separately if you no longer use it.
