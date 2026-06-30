---
title: "API Scripts"
slug: "scripts"
category: "api"
summary: "Stockage persistant de scripts — sauvegardez des scripts shell, Python ou Node réutilisables et récupérez-les via curl | bash."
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

# API Scripts

L'API Scripts fournit un stockage persistant pour les scripts réutilisables. Les
scripts sont nommés et versionnés dans un mind, et peuvent être récupérés en texte
brut — parfait pour les schémas `curl | bash`.

## Endpoints

### POST /script

Stocke ou met à jour un script.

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

Récupère le contenu du script en `text/plain`. Parfait pour le rediriger vers bash.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/script/deploy-synapse | bash
```

### GET /script/:name/info

Récupère les métadonnées du script sans le contenu.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/script/deploy-synapse/info
```

Réponse :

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

Liste tous les scripts du mind courant.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/scripts
```

### DELETE /script/:name

Supprime un script.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/script/deploy-synapse
```

## Cas d'usage courants

### Scripts de déploiement

Stockez les procédures de déploiement standard pour que le LLM puisse les exécuter
sans avoir à re-dériver les étapes à chaque fois :

```bash
# Le LLM stocke ceci une fois
curl -X POST .../script -d '{
  "name": "deploy-vps1",
  "content": "#!/bin/bash\nssh vps1 \"cd /opt/synapse && git pull && docker compose up -d --build\"",
  "language": "bash"
}'

# Les sessions ultérieures se contentent de l'exécuter
curl -H "Authorization: ..." .../script/deploy-vps1 | bash
```

### Snippets de dépannage

Stockez des commandes de diagnostic pour les problèmes courants :

```bash
curl -X POST .../script -d '{
  "name": "check-docker",
  "content": "#!/bin/bash\ndocker ps\ndocker stats --no-stream\ndocker system df",
  "description": "Quick Docker health check",
  "language": "bash"
}'
```

### Générateurs de configuration

Stockez des scripts qui génèrent des configurations :

```bash
curl -X POST .../script -d '{
  "name": "gen-nginx-conf",
  "content": "#!/usr/bin/env python3\nimport sys\n# ... generate nginx config from template ...",
  "language": "python"
}'
```

## Prochaines étapes

- [API Variables](/docs/api/variables)
- [Cron & Scheduler](/docs/api/cron)
