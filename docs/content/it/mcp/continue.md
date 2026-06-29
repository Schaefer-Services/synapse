---
title: "MCP in Continue.dev"
slug: "continue"
category: "mcp"
summary: "Colleghi Synapse a Continue.dev — assistente di coding AI open-source per VS Code e JetBrains."
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# MCP in Continue.dev

Continue.dev è un assistente di coding AI open-source per VS Code e IDE
JetBrains. Con Synapse MCP, Continue ottiene memoria persistente tra le
sessioni.

## Prerequisiti

- VS Code o IDE JetBrains
- Estensione Continue.dev installata
- Node.js 18+
- La propria Mind Key di Synapse

## Configurazione

### Passaggio 1: aprire la configurazione di Continue

In VS Code o JetBrains:

1. Apra la barra laterale dell'estensione Continue
2. Clicchi sull'icona dell'ingranaggio → "Open config.json"

Oppure modifichi direttamente `~/.continue/config.json`.

### Passaggio 2: aggiungere il server MCP di Synapse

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

### Passaggio 3: ricaricare Continue

Ricarichi la finestra di VS Code (Cmd+Shift+P → "Reload Window") o riavvii il proprio IDE.

## Verifica del funzionamento

Nella chat di Continue:

```
recall all my memories
```

Continue dovrebbe richiamare `memory_recall` e rispondere con le memorie memorizzate.

## Pattern comuni

### Contesto di progetto

```
recalling project context for this codebase
```

Continue richiama `memory_recall`, vede le memorie di progetto e riprende il
lavoro da dove era rimasto.

### Pattern di code review

```
search memories: "code review checklist"
```

Continue trova i pattern di code review memorizzati e li applica.

### Memoria di pair programming

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

Continue lo memorizza come memoria `preference`.

## Risoluzione dei problemi

### Il server MCP non si connette

1. Controlli che `~/.continue/config.json` sia JSON valido
2. Verifichi Node.js: `node --version`
3. Controlli il pannello di output di Continue (View → Output → Continue)
4. Riavvii l'IDE

### Gli strumenti non appaiono

- Verifichi che la versione di Continue supporti MCP (≥ 0.9.x)
- Controlli che la variabile d'ambiente `SYNAPSE_MIND_KEY` sia impostata nella configurazione
- Cerchi errori MCP nei log di Continue

## Prossimi passi

- [Configurazione di Claude Desktop](/docs/mcp/claude-desktop)
- [Client MCP personalizzato](/docs/mcp/custom-client)
