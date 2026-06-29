---
title: "MCP w Continue.dev"
slug: "continue"
category: "mcp"
summary: "Podłączenie Synapse do Continue.dev — open-source'owego asystenta kodowania AI dla VS Code i JetBrains."
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# MCP w Continue.dev

Continue.dev to open-source'owy asystent kodowania AI dla VS Code i środowisk
JetBrains. Dzięki Synapse MCP Continue zyskuje trwałą pamięć między sesjami.

## Wymagania wstępne

- VS Code lub IDE JetBrains
- Zainstalowane rozszerzenie Continue.dev
- Node.js 18+
- Twój Mind Key Synapse

## Konfiguracja

### Krok 1: otwarcie konfiguracji Continue

W VS Code lub JetBrains:

1. Otworzyć pasek boczny rozszerzenia Continue
2. Kliknąć ikonę koła zębatego → „Open config.json"

Lub edytować bezpośrednio `~/.continue/config.json`.

### Krok 2: dodanie serwera Synapse MCP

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

### Krok 3: przeładowanie Continue

Przeładować okno VS Code (Cmd+Shift+P → „Reload Window") lub zrestartować IDE.

## Weryfikacja działania

W czacie Continue:

```
recall all my memories
```

Continue powinien wywołać `memory_recall` i odpowiedzieć zapisanymi wspomnieniami.

## Typowe wzorce

### Kontekst projektu

```
recalling project context for this codebase
```

Continue wywołuje `memory_recall`, widzi wspomnienia projektu i kontynuuje pracę
tam, gdzie ją przerwano.

### Wzorce przeglądu kodu

```
search memories: "code review checklist"
```

Continue znajduje zapisane wzorce przeglądu kodu i je stosuje.

### Pamięć programowania w parze

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

Continue zapisuje to jako wspomnienie `preference`.

## Rozwiązywanie problemów

### Serwer MCP się nie łączy

1. Sprawdzić, czy `~/.continue/config.json` jest poprawnym JSON-em
2. Zweryfikować Node.js: `node --version`
3. Sprawdzić panel wyjścia Continue (View → Output → Continue)
4. Zrestartować IDE

### Narzędzia się nie pojawiają

- Zweryfikować, że wersja Continue obsługuje MCP (≥ 0.9.x)
- Sprawdzić, czy zmienna środowiskowa `SYNAPSE_MIND_KEY` jest ustawiona w konfiguracji
- Poszukać błędów MCP w logach Continue

## Następne kroki

- [Konfiguracja Claude Desktop](/docs/mcp/claude-desktop)
- [Niestandardowy klient MCP](/docs/mcp/custom-client)
