---
title: "Scripts API"
slug: "scripts"
category: "api"
summary: "Trwały magazyn skryptów — zapisuj wielokrotnego użytku skrypty shell, Python lub Node i pobieraj je przez curl | bash."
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

Scripts API zapewnia trwały magazyn dla skryptów wielokrotnego użytku. Skrypty są
nazywane i wersjonowane w obrębie umysłu oraz mogą być pobierane jako zwykły
tekst — idealne dla wzorców `curl | bash`.

## Endpointy

### POST /script

Zapisuje lub aktualizuje skrypt.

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

Pobiera treść skryptu jako `text/plain`. Idealne do potokowania do basha.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/script/deploy-synapse | bash
```

### GET /script/:name/info

Zwraca metadane skryptu bez treści.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/script/deploy-synapse/info
```

Odpowiedź:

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

Lista wszystkich skryptów w bieżącym umyśle.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/scripts
```

### DELETE /script/:name

Usuwa skrypt.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/script/deploy-synapse
```

## Typowe przypadki użycia

### Skrypty wdrożeniowe

Zapisuje standardowe procedury wdrożeniowe, aby LLM mógł je uruchomić bez
ponownego wyprowadzania kroków za każdym razem:

```bash
# LLM zapisuje to raz
curl -X POST .../script -d '{
  "name": "deploy-vps1",
  "content": "#!/bin/bash\nssh vps1 \"cd /opt/synapse && git pull && docker compose up -d --build\"",
  "language": "bash"
}'

# Późniejsze sesje po prostu to uruchamiają
curl -H "Authorization: ..." .../script/deploy-vps1 | bash
```

### Snippety diagnostyczne

Zapisuje polecenia diagnostyczne dla częstych problemów:

```bash
curl -X POST .../script -d '{
  "name": "check-docker",
  "content": "#!/bin/bash\ndocker ps\ndocker stats --no-stream\ndocker system df",
  "description": "Quick Docker health check",
  "language": "bash"
}'
```

### Generatory konfiguracji

Zapisuje skrypty generujące konfiguracje:

```bash
curl -X POST .../script -d '{
  "name": "gen-nginx-conf",
  "content": "#!/usr/bin/env python3\nimport sys\n# ... generate nginx config from template ...",
  "language": "python"
}'
```

## Następne kroki

- [Variables API](/docs/api/variables)
- [Cron i Scheduler](/docs/api/cron)
