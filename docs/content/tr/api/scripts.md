---
title: "Scripts API"
slug: "scripts"
category: "api"
summary: "Kalıcı betik deposu — yeniden kullanılabilir shell, Python veya Node betiklerini kaydedin ve curl | bash ile alın."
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

Scripts API, yeniden kullanılabilir betikler için kalıcı bir depo sağlar. Betikler bir mind içinde adlandırılır ve sürümlendirilir ve düz metin olarak alınabilir — `curl | bash` desenleri için mükemmeldir.

## Uç Noktalar

### POST /script

Bir betik sakla veya güncelle.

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

Betik içeriğini `text/plain` olarak al. Bash'e yönlendirmek için mükemmel.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/script/deploy-synapse | bash
```

### GET /script/:name/info

İçerik olmadan betik meta verilerini al.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/script/deploy-synapse/info
```

Yanıt:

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

Mevcut mind'deki tüm betikleri listele.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/scripts
```

### DELETE /script/:name

Bir betiği sil.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/script/deploy-synapse
```

## Yaygın Kullanım Senaryoları

### Dağıtım betikleri

LLM'nin adımları her seferinde yeniden türetmeden çalıştırabilmesi için standart dağıtım prosedürlerini saklayın:

```bash
# LLM stores this once
curl -X POST .../script -d '{
  "name": "deploy-vps1",
  "content": "#!/bin/bash\nssh vps1 \"cd /opt/synapse && git pull && docker compose up -d --build\"",
  "language": "bash"
}'

# Later sessions just run it
curl -H "Authorization: ..." .../script/deploy-vps1 | bash
```

### Sorun giderme parçacıkları

Yaygın sorunlar için tanılama komutları saklayın:

```bash
curl -X POST .../script -d '{
  "name": "check-docker",
  "content": "#!/bin/bash\ndocker ps\ndocker stats --no-stream\ndocker system df",
  "description": "Quick Docker health check",
  "language": "bash"
}'
```

### Yapılandırma üreteçleri

Yapılandırma üreten betikler saklayın:

```bash
curl -X POST .../script -d '{
  "name": "gen-nginx-conf",
  "content": "#!/usr/bin/env python3\nimport sys\n# ... generate nginx config from template ...",
  "language": "python"
}'
```

## Sonraki Adımlar

- [Variables API](/docs/api/variables)
- [Cron & Zamanlayıcı](/docs/api/cron)
