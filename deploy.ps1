<#
  N-Tombola (n-ombola-2026) — deploy backend Node su Ubuntu.

  CONFIG: vedi BUILD-DEPLOY-GENERIC.md
#>
[CmdletBinding()]
param(
  [switch]$SkipDeploy,
  [switch]$SetupNginx
)

$ErrorActionPreference = 'Stop'

# === CONFIG — BUILD-DEPLOY-GENERIC.md ===
$APP_SLUG     = 'n-ombola-2026'
$REMOTE_USER  = 'root'
$REMOTE_HOST  = '89.46.196.235'
$REMOTE_PATH  = '/var/www/backend/n_ombola_2026'
$API_PORT     = 4014
$PM2_APP_NAME = 'n-ombola-2026-api'
$SSH_KEY      = "$env:USERPROFILE\.ssh\id_ed25519"
$PUBLIC_BASE  = 'https://api.antoniodecusati.dev'
$NGINX_API    = '/n-ombola-2026/'
$HEALTH_PATH  = '/api/health'
$API_DIR      = Join-Path $PSScriptRoot 'BE'
$SSH          = @('-o', 'BatchMode=yes', '-i', $SSH_KEY, "$REMOTE_USER@$REMOTE_HOST")

function Say($m) { Write-Host "`n=== $m ===" -ForegroundColor Cyan }

function Invoke-RemoteScript([string]$LocalPath) {
  $text = [IO.File]::ReadAllText($LocalPath) -replace "`r`n", "`n" -replace "`r", "`n"
  $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($text))
  & ssh @SSH "echo $b64 | base64 -d > /tmp/n-ombola-remote.sh && chmod +x /tmp/n-ombola-remote.sh && REMOTE_PATH='$REMOTE_PATH' API_PORT='$API_PORT' PM2_APP_NAME='$PM2_APP_NAME' bash /tmp/n-ombola-remote.sh"
  if ($LASTEXITCODE) { throw 'remote command failed' }
}

if (-not (Test-Path $SSH_KEY)) {
  throw "Chiave SSH non trovata: $SSH_KEY"
}

foreach ($item in @('src', 'package.json', 'package-lock.json', 'ecosystem.config.cjs')) {
  if (-not (Test-Path (Join-Path $API_DIR $item))) {
    throw "Manca $item in BE"
  }
}

if ($SkipDeploy) {
  Write-Host 'SkipDeploy: nessun upload.'
  exit 0
}

Say 'Upload backend'
& ssh @SSH "mkdir -p $REMOTE_PATH/api/logs $REMOTE_PATH/releases/android/runnable"
if ($LASTEXITCODE) { throw 'remote mkdir failed' }

$target = "${REMOTE_USER}@${REMOTE_HOST}:$REMOTE_PATH/api/"
foreach ($item in @('src', 'package.json', 'package-lock.json', 'ecosystem.config.cjs')) {
  $path = Join-Path $API_DIR $item
  & scp -q -r -o BatchMode=yes -i $SSH_KEY $path $target
  if ($LASTEXITCODE) { throw "upload failed: $item" }
}

Say 'PM2 + health locale'
Invoke-RemoteScript (Join-Path $PSScriptRoot 'server\remote-deploy.sh')

if ($SetupNginx) {
  Say 'Nginx'
  $nginx = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'server\apply-nginx-api.sh')) -replace "`r`n", "`n" -replace "`r", "`n"
  $nginxB64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($nginx))
  & ssh @SSH "REMOTE_PATH='$REMOTE_PATH' API_PORT='$API_PORT' bash -c 'echo $nginxB64 | base64 -d > /tmp/n-ombola-nginx.sh && chmod +x /tmp/n-ombola-nginx.sh && bash /tmp/n-ombola-nginx.sh'"
  if ($LASTEXITCODE) { throw 'nginx apply failed' }
}

$healthPublic = "$PUBLIC_BASE$($NGINX_API.TrimEnd('/'))$HEALTH_PATH"
Say 'Health pubblico'
& ssh @SSH "curl -sf '$healthPublic'"
if ($LASTEXITCODE) { throw "health pubblico fallito: $healthPublic" }

Write-Host "API health: $healthPublic" -ForegroundColor Green
Write-Host "WebSocket path: ${PUBLIC_BASE}/n-ombola-2026/socket.io/" -ForegroundColor Green