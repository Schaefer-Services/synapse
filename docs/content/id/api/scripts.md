---
title: "Scripts API"
slug: "scripts"
category: "api"
summary: "Penyimpanan skrip persisten — simpan skrip shell, Python, atau Node yang dapat digunakan kembali dan ambil via curl | bash."
audience: ["human", "llm"]
tags: ["api", "scripts", "automation", "snippets"]
difficulty: "beginner"
updated: "2026-06-27"
llm_context: "|"
  Auth: Mind Key or JWT
  Store: POST /script { name, content, description?, language? }
  Fetch as text: GET /script/:name (returns text/plain, curl | bash ready)
  Info: GET /script/:name/info (metadata without content)
  List: GET /scripts (JSON array)
  Delete: DELETE /script/:name
  Use case: store deployment scripts, config generators, troubleshooting snippets
---

# Scripts API

Scripts API menyediakan penyimpanan persisten untuk skrip yang dapat digunakan
kembali. Skrip diberi nama dan diberi versi dalam sebuah mind, dan dapat diambil
sebagai teks polos — sempurna untuk pola `curl | bash`.

## Endpoint

### POST /script

Menyimpan atau memperbarui skrip.

```bash
curl -X POST https://synapse.schaefer.zone/script \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "deploy-synapse",
    "content": "#!/bin/bash\nset -euo pipefail\ngit pull\nnpm ci\nnpm run build\ndocker compose up -d",
    "description": "Deploy Synapse to production",
    "language": "bash"
  }'
```

### GET /script/:name

Mengambil konten skrip sebagai `text/plain`. Sempurna untuk disalurkan ke bash.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/script/deploy-synapse | bash
```

### GET /script/:name/info

Mengambil metadata skrip tanpa konten.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/script/deploy-synapse/info
```

Respons:

```json
{
  "name": "deploy-synapse",
  "description": "Deploy Synapse to production",
  "language": "bash",
  "size_bytes": 142,
  "created_at": "2026-06-27T...",
  "updated_at": "2026-06-27T..."
}
```

### GET /scripts

Mendaftar semua skrip dalam mind saat ini.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/scripts
```

### DELETE /script/:name

Menghapus skrip.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/script/deploy-synapse
```

## Kasus Penggunaan Umum

### Skrip deployment

Simpan prosedur deployment standar sehingga LLM dapat menjalankannya tanpa
menurunkan langkah-langkahnya setiap kali:

```bash
# LLM menyimpan ini sekali
curl -X POST .../script -d '{
  "name": "deploy-vps1",
  "content": "#!/bin/bash\nssh vps1 \"cd /opt/synapse && git pull && docker compose up -d --build\"",
  "language": "bash"
}'

# Sesi berikutnya cukup menjalankannya
curl -H "Authorization: ..." .../script/deploy-vps1 | bash
```

### Cuplikan troubleshooting

Simpan perintah diagnostik untuk masalah umum:

```bash
curl -X POST .../script -d '{
  "name": "check-docker",
  "content": "#!/bin/bash\ndocker ps\ndocker stats --no-stream\ndocker system df",
  "description": "Quick Docker health check",
  "language": "bash"
}'
```

### Generator konfigurasi

Simpan skrip yang menghasilkan konfigurasi:

```bash
curl -X POST .../script -d '{
  "name": "gen-nginx-conf",
  "content": "#!/usr/bin/env python3\nimport sys\n# ... generate nginx config from template ...",
  "language": "python"
}'
```

## Langkah Berikutnya

- [Variables API](/docs/api/variables)
- [Cron & Scheduler](/docs/api/cron)
