# Scale One Lab MCP: one-shot setup for a Windows editing PC.
#
# Run from the cloned repo folder, with Premiere Pro CLOSED:
#   powershell -ExecutionPolicy Bypass -File scripts\setup-editor-pc.ps1
#
# Optional: also install the plugin for a local agent (opencode, antigravity, claude or codex):
#   powershell -ExecutionPolicy Bypass -File scripts\setup-editor-pc.ps1 -Client claude
#
# It installs dependencies, builds, installs the Premiere panel, and adds the
# `scale-one-lab-mcp` command. It never asks for or stores any password.

param(
  [ValidateSet("", "opencode", "antigravity", "agy", "claude", "codex")]
  [string]$Client = ""
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo

function Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }

Step "Checking Node.js (needs 20.19 or newer)"
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Host "Node.js is missing. Install the LTS version from https://nodejs.org, then run this again." -ForegroundColor Red
  exit 1
}
$version = (node -p "process.versions.node").Trim()
$parts = $version.Split(".") | ForEach-Object { [int]$_ }
if ($parts[0] -lt 20 -or ($parts[0] -eq 20 -and $parts[1] -lt 19)) {
  Write-Host "Node.js $version is too old. Install the LTS version from https://nodejs.org." -ForegroundColor Red
  exit 1
}
Write-Host "Node.js $version OK"

if (Get-Process -Name "Adobe Premiere Pro" -ErrorAction SilentlyContinue) {
  Write-Host "Premiere Pro is open. Close it fully, then run this again." -ForegroundColor Red
  exit 1
}

Step "Installing dependencies (a few minutes the first time)"
npm ci --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Step "Building"
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Step "Installing the Premiere Pro panel"
node dist/index.js --install-cep
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Step "Adding the scale-one-lab-mcp command"
npm install -g . --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if ($Client -ne "") {
  Step "Connecting $Client (MCP server + VOM skills)"
  node dist/index.js install $Client
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host ""
Write-Host "Done." -ForegroundColor Green
Write-Host "1. Open Premiere Pro, then Window > Extensions > Scale One Lab MCP."
Write-Host "2. Grok bot: run  scale-one-lab-mcp connect --relay <your team relay URL>"
Write-Host "   Local agents (Claude Code, Codex, OpenCode): restart the agent and ask it to check the Premiere connection."
