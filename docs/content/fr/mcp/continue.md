---
title: "MCP dans Continue.dev"
slug: "continue"
category: "mcp"
summary: "Connectez Synapse à Continue.dev — assistant de codage IA open source pour VS Code et JetBrains."
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# MCP dans Continue.dev

Continue.dev est un assistant de codage IA open source pour VS Code et les IDE
JetBrains. Avec MCP Synapse, Continue gagne une mémoire persistante entre les
sessions.

## Prérequis

- VS Code ou IDE JetBrains
- Extension Continue.dev installée
- Node.js 18+
- Votre Mind Key Synapse

## Configuration

### Étape 1 : ouvrir la config Continue

Dans VS Code ou JetBrains :

1. Ouvrez la barre latérale de l'extension Continue
2. Cliquez sur l'icône engrenage → « Open config.json »

Ou éditez `~/.continue/config.json` directement.

### Étape 2 : ajouter le serveur MCP Synapse

```json
{
  "mcpServers": {
    "synapse": {
      "command": "npx",
      "args": ["-y", "synapse-mcp-api@latest"],
      "env": {
        "SYNAPSE_MIND_KEY": "mk_YOUR_MIND_KEY_HERE",
        "SYNAPSE_URL": "https://synapse.schaefer.zone"
      }
    }
  }
}
```

### Étape 3 : recharger Continue

Rechargez la fenêtre VS Code (Cmd+Shift+P → « Reload Window ») ou redémarrez votre IDE.

## Vérifier que ça fonctionne

Dans le chat Continue :

```
recall all my memories
```

Continue devrait appeler `memory_recall` et répondre avec vos mémoires stockées.

## Schémas courants

### Contexte de projet

```
recalling project context for this codebase
```

Continue appelle `memory_recall`, voit vos mémoires de projet et continue le travail
là où vous l'aviez laissé.

### Schémas de revue de code

```
search memories: "code review checklist"
```

Continue trouve vos schémas de revue de code stockés et les applique.

### Mémoire de programmation en binôme

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

Continue le stocke en tant que mémoire `preference`.

## Dépannage

### Le serveur MCP ne se connecte pas

1. Vérifiez que `~/.continue/config.json` est du JSON valide
2. Vérifiez Node.js : `node --version`
3. Consultez le panneau de sortie de Continue (View → Output → Continue)
4. Redémarrez l'IDE

### Les outils n'apparaissent pas

- Vérifiez que la version de Continue prend en charge MCP (≥ 0.9.x)
- Vérifiez que la variable d'env `SYNAPSE_MIND_KEY` est définie dans la config
- Cherchez les erreurs MCP dans les logs de Continue

## Prochaines étapes

- [Configuration Claude Desktop](/docs/mcp/claude-desktop)
- [Client MCP personnalisé](/docs/mcp/custom-client)
