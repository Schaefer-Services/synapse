---
title: "MCP in Continue.dev"
slug: "continue"
category: "mcp"
summary: "Verbind Synapse met Continue.dev — open-source AI-code-assistent voor VS Code en JetBrains."
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# MCP in Continue.dev

Continue.dev is een open-source AI-code-assistent voor VS Code en JetBrains-
IDE's. Met Synapse MCP krijgt Continue permanent geheugen tussen sessies.

## Vereisten

- VS Code of JetBrains IDE
- Continue.dev-extensie geïnstalleerd
- Node.js 18+
- Uw Synapse Mind Key

## Setup

### Stap 1: Open Continue-configuratie

In VS Code of JetBrains:

1. Open de Continue-extensie-zijbalk
2. Klik op het tandwiel-icoon → "Open config.json"

Of bewerk `~/.continue/config.json` direct.

### Stap 2: Voeg Synapse MCP-server toe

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

### Stap 3: Herlaad Continue

Herlaad het VS Code-venster (Cmd+Shift+P → "Reload Window") of herstart uw IDE.

## Verifieer dat het werkt

In de Continue-chat:

```
recall all my memories
```

Continue zou `memory_recall` moeten aanroepen en reageren met uw opgeslagen herinneringen.

## Veelvoorkomende patronen

### Projectcontext

```
recalling project context for this codebase
```

Continue roept `memory_recall` aan, ziet uw project-herinneringen, en gaat verder
met werk waar u gebleven was.

### Code-review-patronen

```
search memories: "code review checklist"
```

Continue vindt uw opgeslagen code-review-patronen en past ze toe.

### Pair-programming-geheugen

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

Continue slaat het op als een `preference`-herinnering.

## Troubleshooting

### MCP-server verbindt niet

1. Controleer dat `~/.continue/config.json` geldige JSON is
2. Verifieer Node.js: `node --version`
3. Controleer Continue's output-paneel (View → Output → Continue)
4. Herstart IDE

### Tools verschijnen niet

- Verifieer dat Continue-versie MCP ondersteunt (≥ 0.9.x)
- Controleer dat `SYNAPSE_MIND_KEY`-env-var is ingesteld in de configuratie
- Zoek naar MCP-fouten in Continue's logs

## Volgende stappen

- [Claude Desktop-setup](/docs/mcp/claude-desktop)
- [Aangepaste MCP-client](/docs/mcp/custom-client)
