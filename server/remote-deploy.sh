#!/usr/bin/env bash
# Installa dipendenze, PM2 e health check locale (Tombola BE — senza DB).
set -euo pipefail

: "${REMOTE_PATH:?}"
: "${API_PORT:?}"
: "${PM2_APP_NAME:?}"

cd "$REMOTE_PATH/api"
mkdir -p logs

if [ ! -f .env ]; then
  umask 077
  cat > .env <<EOF
NODE_ENV=production
HOST=127.0.0.1
PORT=${API_PORT}
CORS_ORIGIN=https://api.antoniodecusati.dev,http://localhost:4200
PUBLIC_BASE_URL=https://api.antoniodecusati.dev/n-ombola-2026
EOF
  echo "created .env"
fi

npm ci --omit=dev

if pm2 describe "$PM2_APP_NAME" >/dev/null 2>&1; then
  pm2 reload "$PM2_APP_NAME" --update-env
else
  pm2 start ecosystem.config.cjs
fi
pm2 save
sleep 2
if ! curl -sf "http://127.0.0.1:${API_PORT}/api/health"; then
  echo "health check failed" >&2
  pm2 logs "$PM2_APP_NAME" --lines 40 --nostream || true
  exit 1
fi
echo
echo "health ok"