#!/usr/bin/env bash
# Proxy API + SPA Angular (/runnable/n-ombola-2026/) sul vhost TLS condiviso. Idempotente (upsert).
set -euo pipefail

NGINX_SITE=/etc/nginx/sites-available/api.antoniodecusati.dev
ENABLED=/etc/nginx/sites-enabled/api.antoniodecusati.dev
MARKER="# === n-ombola-2026 (managed) ==="
END_MARKER="# === end n-ombola-2026 ==="
API_PORT="${API_PORT:-4014}"
APP_DIR="${REMOTE_PATH:-/var/www/backend/n_ombola_2026}"

if [[ -e "$ENABLED" ]]; then
  NGINX_SITE=$(readlink -f "$ENABLED")
fi

export APP_DIR API_PORT
cp -a "$NGINX_SITE" "${NGINX_SITE}.bak-n-ombola-2026-$(date +%Y%m%d-%H%M%S)"
python3 - "$NGINX_SITE" << 'PY'
import os, pathlib, sys
path = pathlib.Path(sys.argv[1])
api_port = os.environ["API_PORT"]
app_dir = os.environ["APP_DIR"]
marker = "# === n-ombola-2026 (managed) ==="
end_marker = "# === end n-ombola-2026 ==="
block = f"""    {marker}
    location = /runnable/n-ombola-2026 {{ return 301 /runnable/n-ombola-2026/; }}
    location /runnable/n-ombola-2026/ {{
        alias {app_dir}/web/;
        index index.html;
        try_files $uri $uri/ /runnable/n-ombola-2026/index.html;
        add_header Cache-Control "no-cache";
    }}
    location = /n-ombola-2026-app {{ return 301 /n-ombola-2026-app/; }}
    location /n-ombola-2026-app/ {{
        alias {app_dir}/releases/android/;
        index index.html;
        add_header Access-Control-Allow-Origin *;
        types {{ text/html html; application/json json; application/vnd.android.package-archive apk; }}
        location ~ \\.apk$ {{
            add_header Content-Disposition "attachment;";
            add_header Access-Control-Allow-Origin *;
        }}
    }}
    location /n-ombola-2026/ {{
        rewrite ^/n-ombola-2026/(.*) /$1 break;
        proxy_pass http://127.0.0.1:{api_port};
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        proxy_buffering off;
    }}
    {end_marker}

"""
text = path.read_text()
if marker in text:
    before, rest = text.split(marker, 1)
    if end_marker not in rest:
        raise SystemExit(f"missing {end_marker}")
    _, after = rest.split(end_marker, 1)
    path.write_text(before + block + after)
    print(f"Nginx: blocco aggiornato in {path}")
else:
    lines = text.splitlines(keepends=True)
    anchor = next((i for i, line in enumerate(lines) if "listen 443 ssl" in line), None)
    if anchor is None:
        raise SystemExit("anchor 'listen 443 ssl' non trovato")
    path.write_text("".join(lines[:anchor] + [block] + lines[anchor:]))
    print(f"Nginx: blocco inserito in {path}")
PY

if ! nginx -t; then
  latest="$(ls -t "$NGINX_SITE".bak-n-ombola-2026-* 2>/dev/null | head -1)"
  if [[ -n "$latest" ]]; then
    cp -a "$latest" "$NGINX_SITE"
    echo "Nginx: configurazione ripristinata dal backup" >&2
  fi
  exit 1
fi
systemctl reload nginx
echo "Nginx ricaricato"