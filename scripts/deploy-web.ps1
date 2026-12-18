<#
  Build Angular (production) e pubblica sotto /runnable/n-ombola-2026/
#>
[CmdletBinding()]
param(
  [switch]$SkipBuild,
  [switch]$SkipNginx
)

$ErrorActionPreference = 'Stop'

$REMOTE_USER  = 'root'
$REMOTE_HOST  = '89.46.196.235'
$REMOTE_PATH  = '/var/www/backend/n_ombola_2026'
$SSH_KEY      = "$env:USERPROFILE\.ssh\id_ed25519"
$PUBLIC_BASE  = 'https://api.antoniodecusati.dev'
$WEB_PATH     = '/runnable/n-ombola-2026/'
$FE_DIR       = Join-Path $PSScriptRoot '..\FE'
$DIST_BROWSER = Join-Path $FE_DIR 'dist\fe\browser'
$SSH          = @('-o', 'BatchMode=yes', '-i', $SSH_KEY, "$REMOTE_USER@$REMOTE_HOST")

function Say($m) { Write-Host "`n=== $m ===" -ForegroundColor Cyan }

if (-not $SkipBuild) {
  Say 'Build Angular (production)'
  Push-Location $FE_DIR
  try {
    npm run build
    if ($LASTEXITCODE) { throw 'ng build failed' }
  }
  finally { Pop-Location }
}

if (-not (Test-Path (Join-Path $DIST_BROWSER 'index.html'))) {
  throw "Output mancante: $DIST_BROWSER"
}

$baseHref = (Select-String -Path (Join-Path $DIST_BROWSER 'index.html') -Pattern '<base href="([^"]+)"').Matches[0].Groups[1].Value
if ($baseHref -ne $WEB_PATH) {
  throw "base href inatteso: '$baseHref' (atteso '$WEB_PATH')"
}

Say 'Upload static (atomico)'
$bundle = Join-Path $env:TEMP 'n-ombola-web.tgz'
if (Test-Path $bundle) { Remove-Item $bundle -Force }
& tar.exe -czf $bundle -C $DIST_BROWSER .
if ($LASTEXITCODE) { throw 'tar failed' }

& scp -q -o BatchMode=yes -i $SSH_KEY $bundle "${REMOTE_USER}@${REMOTE_HOST}:/tmp/n-ombola-web.tgz"
if ($LASTEXITCODE) { throw 'scp failed' }

$remote = @"
set -euo pipefail
REMOTE_PATH='$REMOTE_PATH'
STAGING="`$REMOTE_PATH/web-staging"
LIVE="`$REMOTE_PATH/web"
rm -rf "`$STAGING"
mkdir -p "`$STAGING"
tar -xzf /tmp/n-ombola-web.tgz -C "`$STAGING"
rm -f /tmp/n-ombola-web.tgz
rm -rf "`$REMOTE_PATH/web.prev"
if [ -d "`$LIVE" ]; then mv "`$LIVE" "`$REMOTE_PATH/web.prev"; fi
mv "`$STAGING" "`$LIVE"
echo "web ok: `$(find "`$LIVE" -type f | wc -l) files"
"@
$remoteB64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($remote -replace "`r`n", "`n")))
& ssh @SSH "echo $remoteB64 | base64 -d | bash"
if ($LASTEXITCODE) { throw 'remote unpack failed' }

if (-not $SkipNginx) {
  Say 'Nginx (SPA fallback)'
  $nginx = [IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\server\apply-nginx-api.sh')) -replace "`r`n", "`n" -replace "`r", "`n"
  $nginxB64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($nginx))
  & ssh @SSH "REMOTE_PATH='$REMOTE_PATH' API_PORT='4014' bash -c 'echo $nginxB64 | base64 -d > /tmp/n-ombola-nginx.sh && chmod +x /tmp/n-ombola-nginx.sh && bash /tmp/n-ombola-nginx.sh'"
  if ($LASTEXITCODE) { throw 'nginx apply failed' }
}

Say 'Verifica deep link'
& ssh @SSH "curl -sf '${PUBLIC_BASE}${WEB_PATH}'; curl -sf '${PUBLIC_BASE}${WEB_PATH}banco' | head -c 200"
if ($LASTEXITCODE) { throw 'verifica curl fallita' }

Write-Host "Web: ${PUBLIC_BASE}${WEB_PATH}" -ForegroundColor Green
Write-Host "Deep link (refresh): ${PUBLIC_BASE}${WEB_PATH}banco" -ForegroundColor Green