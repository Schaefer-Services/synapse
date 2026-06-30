---
title: "Scripts API"
slug: "scripts"
category: "api"
summary: "Permanente script-opslag — sla herbruikbare shell-, Python- of Node-scripts op en haal ze op via curl | bash."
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

De Scripts API biedt een permanente opslag voor herbruikbare scripts. Scripts worden
binnen een mind benoemd en van een versie voorzien, en kunnen als platte tekst worden
opgehaald — perfect voor `curl | bash`-patronen.

## Eindpunten

### POST /script

Sla een script op of werk het bij.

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

Haal scriptinhoud op als `text/plain`. Perfect om naar bash te pipen.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/script/deploy-synapse | bash
```

### GET /script/:name/info

Haal script-metadata op zonder de inhoud.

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

Toon alle scripts in de huidige mind.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/scripts
```

### DELETE /script/:name

Verwijder een script.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/script/deploy-synapse
```

## Veelvoorkomende toepassingen

### Deployment-scripts

Sla standaard deployment-procedures op zodat de LLM ze kan uitvoeren zonder
de stappen telkens opnieuw af te leiden:

```bash
# LLM slaat dit eenmaal op
curl -X POST .../script -d '{
  "name": "deploy-vps1",
  "content": "#!/bin/bash\nssh vps1 \"cd /opt/synapse && git pull && docker compose up -d --build\"",
  "language": "bash"
}'

# Latere sessies voeren het gewoon uit
curl -H "Authorization: ..." .../script/deploy-vps1 | bash
```

### Troubleshooting-snippets

Sla diagnostische commando's op voor veelvoorkomende problemen:

```bash
curl -X POST .../script -d '{
  "name": "check-docker",
  "content": "#!/bin/bash\ndocker ps\ndocker stats --no-stream\ndocker system df",
  "description": "Quick Docker health check",
  "language": "bash"
}'
```

### Configuratiegeneratoren

Sla scripts op die configuraties genereren:

```bash
curl -X POST .../script -d '{
  "name": "gen-nginx-conf",
  "content": "#!/usr/bin/env python3\nimport sys\n# ... generate nginx config from template ...",
  "language": "python"
}'
```

## Volgende stappen

- [Variables API](/docs/api/variables)
- [Cron & Scheduler](/docs/api/cron)
