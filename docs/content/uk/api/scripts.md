---
title: "Scripts API"
slug: "scripts"
category: "api"
summary: "Постійне сховище скриптів — зберігайте багаторазові shell-, Python- або Node-скрипти та отримуйте їх через curl | bash."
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

Scripts API забезпечує постійне сховище для багаторазових скриптів. Скрипти
іменуються та версіонуються в межах mind-у, і їх можна отримувати у вигляді
звичайного тексту — ідеально для шаблонів `curl | bash`.

## Кінцеві точки

### POST /script

Зберегти або оновити скрипт.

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

Отримати вміст скрипта як `text/plain`. Ідеально для передавання в bash.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/script/deploy-synapse | bash
```

### GET /script/:name/info

Отримати метадані скрипта без вмісту.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/script/deploy-synapse/info
```

Відповідь:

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

Список усіх скриптів у поточному mind-і.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/scripts
```

### DELETE /script/:name

Видалити скрипт.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/script/deploy-synapse
```

## Типові варіанти використання

### Скрипти розгортання

Зберігайте стандартні процедури розгортання, щоб LLM міг їх запускати без
повторного виведення кроків щоразу:

```bash
# LLM зберігає це один раз
curl -X POST .../script -d '{
  "name": "deploy-vps1",
  "content": "#!/bin/bash\nssh vps1 \"cd /opt/synapse && git pull && docker compose up -d --build\"",
  "language": "bash"
}'

# Пізніші сесії просто запускають це
curl -H "Authorization: ..." .../script/deploy-vps1 | bash
```

### Діагностичні сніпети

Зберігайте діагностичні команди для поширених проблем:

```bash
curl -X POST .../script -d '{
  "name": "check-docker",
  "content": "#!/bin/bash\ndocker ps\ndocker stats --no-stream\ndocker system df",
  "description": "Quick Docker health check",
  "language": "bash"
}'
```

### Генератори конфігурації

Зберігайте скрипти, що генерують конфігурації:

```bash
curl -X POST .../script -d '{
  "name": "gen-nginx-conf",
  "content": "#!/usr/bin/env python3\nimport sys\n# ... generate nginx config from template ...",
  "language": "python"
}'
```

## Наступні кроки

- [Variables API](/docs/api/variables)
- [Cron та планувальник](/docs/api/cron)
