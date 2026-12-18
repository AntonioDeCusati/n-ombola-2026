# Build & Deploy — Playbook Cursor (portabile)

Copia **questo file** nella root di un nuovo repository. Non copiare `BUILD-DEPLOY-SETUP.md` di un altro progetto: contiene slug, porte e path già compilati.

Quando l'utente dice di fare una **build sul server**, **rilasciare**, **pubblicare** o **deployare**, Cursor deve **eseguire** la pipeline (non limitarsi a spiegare i comandi).

---

## Regole per Cursor (non negoziabili)

1. Leggi la tabella **CONFIG** qui sotto. Usa **solo** quei valori. Non copiare nomi da altri repo (PokeChess, MemoriaX, Local Games, …) se non sono in **questa** CONFIG.
2. Se la CONFIG è incompleta: **rilevi** il repo, **derivi** i valori (sezione [Derivazione](#derivazione-automatica)), **scrivi** i risultati nella tabella, **chiedi solo** i buchi che non puoi sapere (password DB, porta già usata se non puoi SSH).
3. Se mancano `deploy.ps1` / script Nginx / `ecosystem.config.cjs`: **creali** in questo turno, poi procedi. Non fermarti a “ecco cosa dovresti fare”.
4. Segreti solo in `.env` sul server. Mai commit di `.env`, chiavi SSH, password.
5. PM2: `reload` se il processo esiste, `start` se è la prima volta. Mai `pm2 delete`.
6. Nessun force push. Nessun deploy senza commit + push della versione nuova (salvo richiesta esplicita contraria).
7. Script Nginx con nomi **generici** (`apply-nginx-api.sh`), parametrizzati con `APP_SLUG` / `API_PORT` / `REMOTE_PATH`.

---

## Trigger — esegui, non descrivere

Tratta come ordine di rilascio completo (versione → commit → push → build → upload → PM2/Nginx):

- “fai una build sul server” / “builda sul server” / “pubblica sul server”
- “rilascia” / “release” / “deploy” / “deploya”
- “pubblica APK / backend / webapp”

Esegui i passi in [Protocollo di rilascio](#protocollo-di-rilascio).  
Se gli script non esistono, passa prima da [Protocollo di bootstrap](#protocollo-di-bootstrap).

---

## CONFIG del progetto

**Compila o lascia che Cursor la compili al primo utilizzo.**  
Valori già scritti nella colonna “Default infrastruttura” si riusano sul server Ubuntu condiviso; cambiali solo se il server è un altro.

| Chiave | Valore | Default infrastruttura | Note |
|--------|--------|------------------------|------|
| `APP_NAME` | Tombola — N-Tombola | — | Nome leggibile UI/docs |
| `APP_SLUG` | `n-ombola-2026` | — | Minuscolo, trattini: URL, APK, PM2 |
| `APP_DIR` | `n_ombola_2026` | — | Cartella sotto `/var/www/backend/` (underscore) |
| `REMOTE_USER` | | `root` | Utente SSH |
| `REMOTE_HOST` | | `89.46.196.235` | IP/hostname |
| `REMOTE_PATH` | `/var/www/backend/n_ombola_2026` | `/var/www/backend/{APP_DIR}` | Root deploy |
| `SSH_KEY_PATH` | | `%USERPROFILE%\.ssh\id_ed25519` | Chiave privata Windows |
| `SSH_PORT` | | `22` | Porta SSH |
| `API_PORT` | `4014` | *libera, vedi derivazione* | Porta Node solo localhost |
| `PM2_APP_NAME` | `n-ombola-2026-api` | `{APP_SLUG}-api` | Processo PM2 |
| `NGINX_SITE` | | `/etc/nginx/sites-available/api.antoniodecusati.dev` | Vhost TLS condiviso |
| `PUBLIC_BASE_URL` | | `https://api.antoniodecusati.dev` | Base HTTPS |
| `NGINX_API_PATH` | `/n-ombola-2026/` | `/{APP_SLUG}/` | Proxy API + WebSocket |
| `NGINX_APP_PATH` | `/n-ombola-2026-app/` | `/{APP_SLUG}-app/` | Pagina download APK |
| `NGINX_WEB_PATH` | `/runnable/n-ombola-2026/` | `/{APP_SLUG}-app/runnable/` | Angular SPA (alias + `try_files` → `index.html`) |
| `APK_FILE_PREFIX` | `n-ombola-2026` | `{APP_SLUG}` | File `{prefix}-v{ver}-{timestamp}.apk` |
| `APK_LATEST_FILENAME` | `n-ombola-2026-latest.apk` | `{APP_SLUG}-latest.apk` | Copia sempre aggiornata |
| `DB_NAME` | — | `{APP_DIR}` | PostgreSQL dedicato (non usato) |
| `DB_USER` | | `superuser` | Utente PostgreSQL |
| `API_WORKSPACE` | `BE` | *rileva* | Cartella backend |
| `CLIENT_WORKSPACE` | `FE` | *rileva* | Flutter / frontend |
| `API_ENTRY` | `src/index.js` | *rileva* | Es. `dist/server.js` o `dist/index.js` |
| `HEALTH_PATH` | `/api/health` | *rileva* | Es. `/health` o `/api/health` |
| `HAS_NODE_API` | `true` | *rileva* | `true` se c’è un backend Node |
| `HAS_ANDROID_APK` | `false` | *rileva* | Flutter APK e/o Capacitor |
| `HAS_WEB` | `true` | *rileva* | Flutter web / Vite / static |
| `HAS_PRISMA` | `false` | *rileva* | Migrazioni DB |
| `MOBILE_STACK` | `none` | *rileva* | `flutter` \| `capacitor` \| `none` |
| `WEB_STACK` | `angular` (Angular 20) | *rileva* | `flutter` \| `vite` \| `static` \| `none` |

Dopo il primo bootstrap, **questa tabella è la fonte di verità**. Allinea `deploy.ps1` e `ecosystem.config.cjs` ogni volta che la cambi.

### Convenzioni nomi

| Cosa | Pattern |
|------|---------|
| Cartella server | `/var/www/backend/{APP_DIR}/` |
| Processo PM2 | `{APP_SLUG}-api` |
| Proxy Nginx API | `location /{APP_SLUG}/` → `127.0.0.1:{API_PORT}` |
| Download APK | `{PUBLIC_BASE_URL}/{APP_SLUG}-app/` |
| Web app | `{PUBLIC_BASE_URL}/{APP_SLUG}-app/runnable/` |
| File APK | `{APP_SLUG}-v{version}-{yyyyMMdd-HHmmss}.apk` |
| Health locale | `http://127.0.0.1:{API_PORT}{HEALTH_PATH}` |

### Convivenza più app sullo stesso server

- Una `REMOTE_PATH` e una `API_PORT` per app
- Path Nginx distinti: `/{APP_SLUG}/`, `/{APP_SLUG}-app/`
- Database PostgreSQL separato per app

---

## Derivazione automatica

Cursor **non chiede** ciò che può calcolare.

| Chiave | Come ottenerla |
|--------|----------------|
| `APP_SLUG` | Nome cartella del repo in kebab-case (`My App` → `my-app`). Se il folder è già kebab-case, usalo. |
| `APP_DIR` | Stesso slug con underscore (`my-app` → `my_app`) |
| `APP_NAME` | Titolo da README / `pubspec.yaml` `name` / `package.json` `name`, umanizzato |
| `REMOTE_PATH` | `/var/www/backend/{APP_DIR}` |
| `PM2_APP_NAME` | `{APP_SLUG}-api` |
| `NGINX_API_PATH` | `/{APP_SLUG}/` |
| `NGINX_APP_PATH` | `/{APP_SLUG}-app/` |
| `NGINX_WEB_PATH` | `/{APP_SLUG}-app/runnable/` |
| `APK_FILE_PREFIX` | `{APP_SLUG}` |
| `DB_NAME` | `{APP_DIR}` |
| `API_WORKSPACE` | Prima cartella esistente tra `backend/`, `api/`, `apps/api/`, `server/` che ha `package.json` |
| `CLIENT_WORKSPACE` | Prima tra `flutter_app/`, `app/`, `apps/player/`, `player/`, `frontend/`, `web/` |
| `HAS_NODE_API` | `true` se `API_WORKSPACE/package.json` esiste |
| `HAS_PRISMA` | `true` se esiste `prisma/schema.prisma` nel workspace API |
| `MOBILE_STACK` | `flutter` se c’è `pubspec.yaml` + `android/`; `capacitor` se c’è `capacitor.config.*`; altrimenti `none` |
| `HAS_ANDROID_APK` | `true` se `MOBILE_STACK` ≠ `none` |
| `WEB_STACK` | `flutter` se `pubspec.yaml`; `vite` se `vite.config.*`; `static` se solo `dist/` frontend; altrimenti `none` |
| `HAS_WEB` | `true` se `WEB_STACK` ≠ `none` |
| `API_ENTRY` | `main` in `package.json` o primo file esistente tra `dist/server.js`, `dist/index.js`, `dist/main.js` |
| `HEALTH_PATH` | Cerca route `health` nel backend; fallback `/health` |
| `API_PORT` | Via SSH: `ss -lnt \| awk '{print $4}'`. Scegli la prima libera in `4000–4099` escluso `80/443`. Se SSH non è disponibile, chiedi. |

**Chiedi all’utente solo se:** `REMOTE_HOST` non è raggiungibile, manca la chiave SSH, serve una password DB nuova, oppure due candidate per `API_WORKSPACE` sono plausibili.

Poi **aggiorna questa tabella nel file** (non lasciare i `*(vuoto)*` dopo il primo giro).

---

## Protocollo di bootstrap

Esegui se manca `deploy.ps1`, o se `REMOTE_PATH` non esiste sul server, o se Nginx non ha ancora il blocco `{APP_SLUG}`.

1. Compila la CONFIG (derivazione + eventuale domanda).
2. Analizza il monorepo e i flag `HAS_*`.
3. Crea o adatta:
   - `deploy.ps1` (costanti = CONFIG)
   - `{API_WORKSPACE}/ecosystem.config.cjs` se `HAS_NODE_API`
   - `scripts/apply-nginx.ps1` + `server/apply-nginx-api.sh` (nome generico, marker `{APP_SLUG}`)
   - `server/releases/android/index.html` se `HAS_ANDROID_APK`
   - `.cursor/rules/build-deploy.mdc` (blocco in [Appendice B](#appendice-b--regola-cursor-da-copiare))
4. Verifica SSH: `ssh -o BatchMode=yes -i {SSH_KEY_PATH} {REMOTE_USER}@{REMOTE_HOST} echo ok`.
5. Sul server (via SSH, senza chiedere all’utente di copincollare):
   - `mkdir -p {REMOTE_PATH}/api/logs`
   - se `HAS_PRISMA`: crea DB `{DB_NAME}` se assente (`CREATE DATABASE` da `postgres` / `{DB_USER}`)
   - se manca `{REMOTE_PATH}/api/.env`: crealo con `NODE_ENV=production`, `PORT={API_PORT}`, `HOST=127.0.0.1`, `DATABASE_URL=…`, `PUBLIC_BASE_URL={PUBLIC_BASE_URL}{NGINX_API_PATH senza slash finale}`. **Chiedi la password DB se non è già sul server.**
6. Applica Nginx: `.\scripts\apply-nginx.ps1` (SCP + bash remoto; non richiedere bash su Windows).
7. Procedi al [Protocollo di rilascio](#protocollo-di-rilascio) (primo deploy: includi seed solo se esiste uno script seed **di questo** progetto e l’utente non l’ha vietato; default: seed alla prima installazione, non ai rilasci successivi).

---

## Protocollo di rilascio

Ordine fisso. Non invertire. Non pubblicare artefatti di una versione non committata.

### 1. Versione

Alza la **patch** e, se c’è Android/Flutter, il **build number**.

| File | Cosa fare |
|------|-----------|
| `*/pubspec.yaml` | `1.0.1+2` → `1.0.2+3` (nome + numero dopo `+`) |
| `{API_WORKSPACE}/package.json` | stesso **version name** (`1.0.2`) |
| `{API_WORKSPACE}/package-lock.json` | campo `version` in root, stesso nome |
| Altri `package.json` del client Capacitor/Vite | stesso version name se è la app rilasciata |

Non bumpare dipendenze. Non usare major/minor a meno che l’utente non lo chieda.

### 2. Commit

Messaggio **una riga**:

```
v{VERSION} : {aggiunta 1}, {aggiunta 2}
```

Elenca le novità di **quel** rilascio (dal diff / dalla chat), non “bump version”.  
Includi i file di versione e il resto delle modifiche da pubblicare. Non committare `.env` o segreti.

### 3. Push

`git push` del branch corrente. Niente `--force`.

### 4. Build + upload + runtime

Da Windows, nella root del repo:

```powershell
.\deploy.ps1
```

Se `deploy.ps1` non c’è, crealo (bootstrap) e lancialo nello stesso turno.

| Flag | Quando usarlo (solo se l’utente lo chiede) |
|------|--------------------------------------------|
| *(nessun flag)* | Backend + APK + web, quanto `HAS_*` è true |
| `-SkipApk` | Niente APK |
| `-SkipWeb` | Niente web |
| `-ApkOnly` / `-WebOnly` | Solo quell’artefatto (backend già online) |
| `-SkipBuild` | Upload dist già presente + reload |
| `-SkipDeploy` | Solo build locale |
| `-Seed` | Prima installazione DB |
| `-SetupNginx` | Prima volta o path Nginx cambiati |

### 5. Verifica e rispondi all’utente

Controlla health remoto e stampa gli URL risolti dalla CONFIG:

| Risorsa | URL |
|---------|-----|
| Health API | `{PUBLIC_BASE_URL}{NGINX_API_PATH}` + `{HEALTH_PATH}` senza doppio slash |
| Pagina APK | `{PUBLIC_BASE_URL}{NGINX_APP_PATH}` |
| Ultima APK | `{PUBLIC_BASE_URL}{NGINX_APP_PATH}{APK_LATEST_FILENAME}` |
| Web | `{PUBLIC_BASE_URL}{NGINX_WEB_PATH}` |

Se un passo fallisce: **fermati**, mostra l’errore, proponi il fix. Non dichiarare il rilascio riuscito.

---

## 1. Panoramica

Pipeline **PC Windows → server Ubuntu** (niente GitHub Actions):

| Fase | Dove | Cosa |
|------|------|------|
| Versione + git | PC | patch bump, commit, push |
| Build | PC | API (`npm run build`), APK, web |
| Upload | PC → server | `scp` / `ssh` in `REMOTE_PATH` |
| Runtime | Server | PM2 (API) + Nginx (static, proxy, APK) |

APK/web che parlano con un’API **devono** compilare la base URL di produzione (`{PUBLIC_BASE_URL}/{APP_SLUG}`). Non pubblicare il client senza aver deployato l’API se il client non funziona da solo.

---

## 2. Architettura

```mermaid
flowchart LR
  subgraph windows [PC Windows]
    A[Build API]
    B[Build client]
    C[deploy.ps1]
    A --> C
    B --> C
  end
  subgraph server [Server Ubuntu]
    E[REMOTE_PATH]
    F[PM2 API_PORT]
    G[Nginx PUBLIC_BASE_URL]
    H[(PostgreSQL DB_NAME)]
    C -->|SCP + SSH| E
    E --> F
    F --> H
    G -->|NGINX_API_PATH| F
    G -->|NGINX_APP_PATH / NGINX_WEB_PATH| E
  end
```

### Fasi di `deploy.ps1`

1. **Build-Api** — `{API_WORKSPACE}` → `dist/`
2. **Build client** — Flutter (`flutter build apk` / `flutter build web`) **oppure** Capacitor (`npm run build` + `cap sync` + Gradle)
3. **Deploy-ToServer** — SCP: `dist`, `prisma`, `package.json`, lockfile, `ecosystem.config.cjs`, APK, web
4. **SSH remoto** — `npm install --omit=dev`, Prisma `migrate deploy` (preferito a `db push`), `pm2 reload|start`, health check

---

## 3. Prerequisiti

### PC Windows

- Node.js 22+, npm, PowerShell 5.1+
- OpenSSH (`ssh`, `scp`)
- Chiave in `SSH_KEY_PATH`, già in `authorized_keys` sul server
- Se Flutter: SDK Flutter + JDK 17+ + Android SDK
- Se Capacitor: JDK 17+, Android SDK, cartella `android/`

### Server Ubuntu

- Node.js 22, PM2 globale, Nginx + TLS, PostgreSQL nativo (no Docker)

---

## 4. Struttura file da creare nel repository

Adatta i path a `API_WORKSPACE` / `CLIENT_WORKSPACE` reali.

```
{REPO_ROOT}/
├── BUILD-DEPLOY-GENERIC.md         # questo playbook (o copia rinominata)
├── deploy.ps1
├── .cursor/rules/build-deploy.mdc
├── scripts/
│   └── apply-nginx.ps1
├── server/
│   ├── apply-nginx-api.sh
│   └── releases/android/index.html
└── {API_WORKSPACE}/
    └── ecosystem.config.cjs
```

`deploy.ps1` ha **tutte** le costanti in cima, copiate dalla CONFIG.  
Gli script Nginx sono idempotenti: marker `=== {APP_SLUG} (managed) ===` + sostituzione del blocco se già presente.

---

## 5. Pattern `deploy.ps1`

Costanti in cima = CONFIG. SSH in `BatchMode=yes`. Comandi remoti via base64 per evitare problemi di quoting.

```powershell
# === CONFIG — allineare alla tabella in BUILD-DEPLOY-GENERIC.md ===
$APP_SLUG      = '...'
$REMOTE_USER   = 'root'
$REMOTE_HOST   = '...'
$REMOTE_PATH   = '/var/www/backend/...'
$API_PORT      = 4001
$PM2_APP_NAME  = "$APP_SLUG-api"
$SSH_KEY       = "$env:USERPROFILE\.ssh\id_ed25519"
$PUBLIC_BASE   = 'https://api.antoniodecusati.dev'
$API_DIR       = Join-Path $PSScriptRoot '{API_WORKSPACE}'
$CLIENT_DIR    = Join-Path $PSScriptRoot '{CLIENT_WORKSPACE}'
$APK_API_BASE  = "$PUBLIC_BASE/$APP_SLUG"   # senza slash finale
```

Flutter:

```text
flutter build apk --release --dart-define=API_BASE_URL=$APK_API_BASE
flutter build web --release --base-href $NGINX_WEB_PATH --dart-define=API_BASE_URL=$APK_API_BASE
```

Capacitor:

```text
npm run build   # nel CLIENT_WORKSPACE
npx cap sync android
.\gradlew.bat assembleRelease   # o assembleDebug se il progetto non ha keystore
```

Remoto API (schema):

```bash
cd $REMOTE_PATH/api && mkdir -p logs
npm install --omit=dev
npx prisma generate                    # se HAS_PRISMA
npx prisma migrate deploy              # se HAS_PRISMA
# seed solo con -Seed
if pm2 describe $PM2_APP_NAME >/dev/null 2>&1; then
  pm2 reload $PM2_APP_NAME --update-env
else
  pm2 start ecosystem.config.cjs
fi
pm2 save
curl -sf http://127.0.0.1:$API_PORT$HEALTH_PATH
```

SCP: carica solo file che **esistono**. Non copiare cartelle di altri progetti (trainer, locales, asset alieni).

APK sul server: `{REMOTE_PATH}/releases/android/` con file versionato, `{APK_LATEST_FILENAME}`, `version.json`, `releases-manifest.json` (ultime 30).

Web: upload atomico (`…-upload` → `mv`) in `{REMOTE_PATH}/releases/android/runnable/` (o path `NGINX_WEB_PATH` se diverso).

---

## 6. `ecosystem.config.cjs`

```javascript
module.exports = {
  apps: [{
    name: 'PM2_APP_NAME',
    script: 'API_ENTRY',           // es. dist/server.js
    cwd: '/var/www/backend/APP_DIR/api',
    instances: 1,
    exec_mode: 'fork',
    autorestart: true,
    watch: false,
    env: {
      NODE_ENV: 'production',
      PORT: API_PORT,
      HOST: '127.0.0.1',
      PUBLIC_BASE_URL: 'https://api.antoniodecusati.dev/APP_SLUG',
    },
    error_file: '/var/www/backend/APP_DIR/api/logs/error.log',
    out_file: '/var/www/backend/APP_DIR/api/logs/out.log',
  }],
};
```

Sostituisci i placeholder con i valori CONFIG. `cwd` punta a `{REMOTE_PATH}/api`.

---

## 7. Nginx (dominio condiviso)

Stesso certificato TLS, un blocco `location` per app. Marker idempotente.

### API (proxy + WebSocket)

```nginx
location /{APP_SLUG}/ {
    rewrite ^/{APP_SLUG}/(.*) /$1 break;
    proxy_pass http://127.0.0.1:{API_PORT};
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection 'upgrade';
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_cache_bypass $http_upgrade;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
    proxy_buffering off;
}
```

### APK + pagina statica

```nginx
location = /{APP_SLUG}-app { return 301 /{APP_SLUG}-app/; }
location /{APP_SLUG}-app/ {
    alias /var/www/backend/{APP_DIR}/releases/android/;
    index index.html;
    add_header Access-Control-Allow-Origin *;
    types { text/html html; application/json json; application/vnd.android.package-archive apk; }
    location ~ \.apk$ {
        add_header Content-Disposition "attachment;";
        add_header Access-Control-Allow-Origin *;
    }
}
```

### Web (SPA sotto subpath)

```nginx
location = /{APP_SLUG}-app/runnable { return 301 /{APP_SLUG}-app/runnable/; }
location /{APP_SLUG}-app/runnable/ {
    alias /var/www/backend/{APP_DIR}/releases/android/runnable/;
    index index.html;
    try_files $uri $uri/ /{APP_SLUG}-app/runnable/index.html;
    add_header Cache-Control "no-cache";
}
```

`scripts/apply-nginx.ps1` fa SCP di `server/apply-nginx-api.sh` in `/tmp/` e `ssh … bash`. Non eseguire `.sh` in PowerShell.

---

## 8. Layout sul server

```
{REMOTE_PATH}/
├── api/
│   ├── dist/
│   ├── prisma/              # se HAS_PRISMA
│   ├── package.json
│   ├── ecosystem.config.cjs
│   ├── .env                 # solo sul server
│   └── logs/
└── releases/
    └── android/             # se HAS_ANDROID_APK e/o HAS_WEB
        ├── index.html
        ├── {APK_LATEST_FILENAME}
        └── runnable/        # se HAS_WEB
```

---

## 9. Comandi server (diagnostica)

```bash
pm2 status
pm2 logs {PM2_APP_NAME}
pm2 reload {PM2_APP_NAME} --update-env
curl -sf http://127.0.0.1:{API_PORT}{HEALTH_PATH}
nginx -t && systemctl reload nginx
```

---

## 10. Troubleshooting

| Problema | Cosa fare |
|----------|-----------|
| SSH chiede password | Chiave in `SSH_KEY_PATH`; `ssh-copy-id` se manca |
| Health check fallisce | `pm2 logs {PM2_APP_NAME}`; `.env`, `DATABASE_URL`, `PORT` |
| CORS da mobile | Origini web + `capacitor://localhost` se Capacitor |
| 404 su path APK/web | Rilanciare apply-nginx; `alias` con slash finale |
| Porta in uso | Nuova `API_PORT` in CONFIG + Nginx + ecosystem + `.env` |
| Client senza API | Rebuild con `API_BASE_URL` / `VITE_API_URL` di produzione |
| Nomi sbagliati | Rileggere **questa** CONFIG; non copiare slug da altri repo |

---

## Appendice A — Prompt da incollare in una chat nuova

Allega questo file. Se la CONFIG è vuota, Cursor la riempie da solo.

```
Segui BUILD-DEPLOY-GENERIC.md in questo repository.

Ho detto di fare una build sul mio server (oppure: configura deploy e rilascia).

Regole:
1. Leggi la tabella CONFIG. Compilala tu se è vuota (derivazione automatica).
2. Usa SOLO quei valori. Nessuno slug di altri progetti.
3. Se mancano gli script, creali. Poi esegui bootstrap se il server non ha ancora questa app.
4. Poi: bump versione → commit → push → .\deploy.ps1
5. Segreti solo in .env sul server. PM2: reload o start, mai delete.
6. Alla fine stampa gli URL pubblici e il risultato dell'health check.
```

---

## Appendice B — Regola Cursor da copiare

Crea `.cursor/rules/build-deploy.mdc` nel nuovo repo:

```markdown
---
description: Quando l'utente chiede build sul server, rilascio o deploy, esegui il playbook
alwaysApply: true
---

# Build & Deploy

Quando l'utente chiede un rilascio, una build sul server, un deploy o di pubblicare APK/backend/web:

1. Segui `BUILD-DEPLOY-GENERIC.md` (o il playbook copiato in questo repo).
2. Compila la CONFIG se è vuota; non inventare slug di altri progetti.
3. Se mancano `deploy.ps1` / Nginx / PM2, creali (bootstrap) nello stesso turno.
4. Ordine fisso: alza la versione patch → commit `vX.Y.Z : …` → push (no force) → `.\deploy.ps1`.
5. Non deployare una versione non committata e non pushata.
```

---

*Playbook portabile. In un repo già in produzione puoi tenere una CONFIG compilata in un file a parte; questo documento resta il modello da copiare.*
