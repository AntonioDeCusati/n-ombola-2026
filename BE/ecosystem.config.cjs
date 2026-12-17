// PM2 — Tombola BE (N-Tombola). Secrets in /var/www/backend/n_ombola_2026/api/.env
module.exports = {
  apps: [
    {
      name: 'n-ombola-2026-api',
      script: 'src/index.js',
      cwd: '/var/www/backend/n_ombola_2026/api',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '256M',
      env: {
        NODE_ENV: 'production',
        PORT: 4014,
        HOST: '127.0.0.1',
        PUBLIC_BASE_URL: 'https://api.antoniodecusati.dev/n-ombola-2026',
      },
      error_file: '/var/www/backend/n_ombola_2026/api/logs/error.log',
      out_file: '/var/www/backend/n_ombola_2026/api/logs/out.log',
      merge_logs: true,
    },
  ],
};