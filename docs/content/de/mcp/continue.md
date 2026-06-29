---
title: "MCP in Continue.dev"
slug: "continue"
category: "mcp"
summary: "Synapse mit Continue.dev verbinden — Open-Source-AI-Coding-Assistent für VS Code und JetBrains."
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# MCP in Continue.dev

Continue.dev ist ein Open-Source-AI-Coding-Assistent für VS Code und JetBrains-
IDEs. Mit Synapse MCP erhält Continue persistenten Memory über Sessions hinweg.

## Voraussetzungen

- VS Code oder JetBrains-IDE
- Continue.dev-Erweiterung installiert
- Node.js 18+
- Dein Synapse Mind Key

## Setup

### Schritt 1: Continue-Config öffnen

In VS Code oder JetBrains:

1. Continue-Erweiterungs-Seitenleiste öffnen
2. Zahnrad-Icon klicken → „Open config.json"

Oder `~/.continue/config.json` direkt editieren.

### Schritt 2: Synapse-MCP-Server hinzufügen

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

### Schritt 3: Continue neu laden

VS-Code-Fenster neu laden (Cmd+Shift+P → „Reload Window") oder IDE neu starten.

## Funktions-Verifikation

Im Continue-Chat:

```
recall all my memories
```

Continue sollte `memory_recall` aufrufen und mit deinen gespeicherten Memories
antworten.

## Häufige Patterns

### Projektkontext

```
recalling project context for this codebase
```

Continue ruft `memory_recall` auf, sieht deine Projekt-Memories und setzt die
Arbeit dort fort, wo du aufgehört hast.

### Code-Review-Patterns

```
search memories: "code review checklist"
```

Continue findet deine gespeicherten Code-Review-Patterns und wendet sie an.

### Pair-Programming-Memory

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

Continue speichert es als `preference`-Memory.

## Troubleshooting

### MCP-Server verbindet nicht

1. `~/.continue/config.json` auf valides JSON prüfen
2. Node.js verifizieren: `node --version`
3. Continue-Output-Panel prüfen (View → Output → Continue)
4. IDE neu starten

### Tools erscheinen nicht

- Verifizieren, dass Continue-Version MCP unterstützt (≥ 0.9.x)
- `SYNAPSE_MIND_KEY`-Env-Var in Config gesetzt prüfen
- In Continue-Logs nach MCP-Fehlern suchen

## Nächste Schritte

- [Claude-Desktop-Setup](/docs/mcp/claude-desktop)
- [Custom-MCP-Client](/docs/mcp/custom-client)
