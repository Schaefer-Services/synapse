---
title: "FAQ générale"
slug: "general"
category: "faq"
summary: "Questions courantes sur Synapse — ce que c'est, comment ça marche, pour qui."
audience: ["human", "llm"]
tags: ["faq", "general", "intro"]
difficulty: "beginner"
updated: "2026-06-27"
---

# FAQ générale

Questions courantes sur Synapse.

## Qu'est-ce que Synapse ?

Synapse est une API de mémoire persistante pour les agents LLM. Elle donne à votre
assistant IA un cerveau permanent et interrogeable qui survit entre les sessions. Au
lieu de tout oublier quand le chat se ferme, le LLM stocke et récupère des mémoires
via une simple API HTTP.

**En savoir plus :** [Qu'est-ce que Synapse ?](/docs/getting-started/what-is-synapse)

## Pour qui est Synapse ?

- **Développeurs d'agents LLM** qui ont besoin d'état persistant
- **Utilisateurs avancés** exécutant des LLM locaux avec des agents personnalisés
- **Équipes** construisant des assistants IA avec mémoire partagée
- **Ingénieurs d'automatisation** enchaînant des appels LLM entre sessions

## Synapse est-il gratuit ?

Synapse est hébergé sur <https://synapse.schaefer.zone> et gratuit pour un usage
personnel. Pour l'auto-hébergement, voir le [dépôt](https://gitlab.com/schaefer-services/synapse).

## En quoi Synapse diffère-t-il de la mémoire ChatGPT ?

| Fonctionnalité | Mémoire ChatGPT | Synapse |
|---------|---------------|---------|
| Stockage | Serveurs OpenAI | Votre serveur |
| Accès API | Non | Oui (REST + MCP) |
| Multi-tenant | Non | Oui (minds) |
| Catégories personnalisées | Non | Oui (8 catégories) |
| Recherche en texte intégral | Limité | FTS5 + sémantique |
| Auto-hébergeable | Non | Oui |

## Quels LLM fonctionnent avec Synapse ?

N'importe quel LLM qui peut faire des appels HTTP ou utiliser MCP :

- Claude (Anthropic) — via MCP ou API directe
- GPT-4 / GPT-3.5 (OpenAI) — via function calling + API
- Gemini (Google) — via function calling + API
- Llama / Mistral (local) — via intégration personnalisée
- N'importe quel LLM via le serveur MCP Synapse

## Dois-je héberger Synapse moi-même ?

Non. La version hébergée sur <https://synapse.schaefer.zone> est disponible pour un
usage public. L'auto-hébergement est optionnel (pour la confidentialité, la
personnalisation ou les environnements isolés).

## Combien de données puis-je stocker ?

Il n'y a pas de limites strictes sur la version hébergée. Usage typique :

- 100-1000 mémoires par mind
- 1-10 Ko par mémoire (champ content)
- Total : ~10 Mo par mind

Pour une échelle supérieure, auto-hébergez.

## Mes données sont-elles privées ?

Oui. Chaque mind est isolé (voir [Multi-tenancy](/docs/concepts/multi-tenancy)). Les
autres utilisateurs ne peuvent pas voir vos données. Le fournisseur d'hébergement
(Schäfer Services) y a accès mais ne consulte pas les données utilisateur.

Pour une confidentialité maximale, auto-hébergez.

## Puis-je exporter mes données ?

Oui. Utilisez `GET /memory/mind-export` pour exporter toutes les mémoires en JSON.
Voir [Sauvegarde & restauration](/docs/guides/backup-restore).

## Que se passe-t-il si je perds ma Mind Key ?

Les Mind Keys ne sont affichées qu'une fois à la création. Si perdue :

1. Connectez-vous avec votre email/mot de passe pour obtenir un JWT
2. Créez un nouveau mind via `POST /minds`
3. Sauvegardez la nouvelle Mind Key
4. (Optionnel) Supprimez l'ancien mind via `DELETE /minds/:id`

Vous ne pouvez pas récupérer les mémoires d'un mind dont la clé est perdue.

## Plusieurs agents LLM peuvent-ils partager un mind ?

Oui. Tous les agents utilisant la même Mind Key partagent les données de ce mind. Pour
le travail multi-agent coordonné, voir [Coordination multi-agent](/docs/guides/multi-agent-coordination).

## Synapse fonctionne-t-il hors ligne ?

Non, Synapse nécessite une connexion internet au serveur (hébergé ou auto-hébergé).
Pour les LLM hors ligne, exécutez Synapse localement.

## Quelle est la vitesse de la recherche mémoire ?

- Recherche par mots-clés FTS5 : < 10 ms pour 1000 mémoires
- Recherche sémantique : 50-100 ms pour 1000 mémoires
- Rappel complet : < 50 ms pour 1000 mémoires

Voir [Recherche FTS5](/docs/concepts/fts5-search) pour plus de détails.

## Puis-je utiliser Synapse sans LLM ?

Oui. Synapse est une API de mémoire générique. Vous pouvez l'utiliser depuis
n'importe quelle application qui bénéficie d'un stockage clé-valeur persistant et
recherchable avec catégories et tags.

## Prochaines étapes

- [Qu'est-ce que Synapse ?](/docs/getting-started/what-is-synapse)
- [Démarrage rapide](/docs/getting-started/quick-start)
- [FAQ API](/docs/faq/api-faq)
