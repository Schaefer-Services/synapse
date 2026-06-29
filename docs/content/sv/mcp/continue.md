---
title: "MCP i Continue.dev"
slug: "continue"
category: "mcp"
summary: "Anslut Synapse till Continue.dev — öppen källkod AI-kodningsassistent för VS Code och JetBrains."
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# MCP i Continue.dev

Continue.dev är en öppen källkod AI-kodningsassistent för VS Code och
JetBrains IDE:er. Med Synapse MCP får Continue beständigt minne över sessioner.

## Förutsättningar

- VS Code eller JetBrains IDE
- Continue.dev-tillägg installerat
- Node.js 18+
- Er Synapse Mind Key

## Konfiguration

### Steg 1: Öppna Continue-konfiguration

I VS Code eller JetBrains:

1. Öppna Continue-tilläggets sidopanel
2. Klicka på kugghjulsikonen → "Open config.json"

Eller redigera `~/.continue/config.json` direkt.

### Steg 2: Lägg till Synapse MCP-server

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

### Steg 3: Ladda om Continue

Ladda om VS Code-fönstret (Cmd+Shift+P → "Reload Window") eller starta om er IDE.

## Verifiera att det fungerar

I Continue-chatten:

```
recall all my memories
```

Continue bör anropa `memory_recall` och svara med era lagrade minnen.

## Vanliga mönster

### Projektkontext

```
recalling project context for this codebase
```

Continue anropar `memory_recall`, ser era projektminnen och fortsätter arbetet
där ni slutade.

### Kodgranskningsmönster

```
search memories: "code review checklist"
```

Continue hittar era lagrade kodgranskningsmönster och tillämpar dem.

### Parprogrammeringsminne

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

Continue lagrar det som ett `preference`-minne.

## Felsökning

### MCP-server ansluter inte

1. Kontrollera att `~/.continue/config.json` är giltig JSON
2. Verifiera Node.js: `node --version`
3. Kontrollera Continues utdatapanel (View → Output → Continue)
4. Starta om IDE

### Verktyg visas inte

- Verifiera att Continue-version stöder MCP (≥ 0.9.x)
- Kontrollera att `SYNAPSE_MIND_KEY`-miljövariabel är satt i konfigurationen
- Leta efter MCP-fel i Continues loggar

## Nästa steg

- [Claude Desktop-konfiguration](/docs/mcp/claude-desktop)
- [Anpassad MCP-klient](/docs/mcp/custom-client)
