---
title: "MCP у Continue.dev"
slug: "continue"
category: "mcp"
summary: "Підключіть Synapse до Continue.dev — AI-асистента програмування з відкритим кодом для VS Code та JetBrains."
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# MCP у Continue.dev

Continue.dev — це AI-асистент програмування з відкритим кодом для VS Code та
IDE JetBrains. Із Synapse MCP Continue отримує постійну пам'ять між сесіями.

## Передумови

- VS Code або IDE JetBrains
- Встановлено розширення Continue.dev
- Node.js 18+
- Ваш Synapse Mind Key

## Налаштування

### Крок 1: відкрийте конфігурацію Continue

У VS Code або JetBrains:

1. Відкрийте бічну панель розширення Continue
2. Натисніть значок шестірні → «Open config.json»

Або редагуйте `~/.continue/config.json` безпосередньо.

### Крок 2: додайте MCP-сервер Synapse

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

### Крок 3: перезавантажте Continue

Перезавантажте вікно VS Code (Cmd+Shift+P → «Reload Window») або перезапустіть IDE.

## Перевірка роботи

У чаті Continue:

```
recall all my memories
```

Continue має викликати `memory_recall` і відповісти вашими збереженими спогадами.

## Типові шаблони

### Контекст проєкту

```
recalling project context for this codebase
```

Continue викликає `memory_recall`, бачить ваші спогади проєкту та продовжує
роботу з того місця, де ви зупинилися.

### Шаблони рецензування коду

```
search memories: "code review checklist"
```

Continue знаходить ваші збережені шаблони рецензування коду та застосовує їх.

### Пам'ять парного програмування

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

Continue зберігає це як спогад типу `preference`.

## Вирішення проблем

### MCP-сервер не підключається

1. Перевірте, що `~/.continue/config.json` є коректним JSON
2. Перевірте Node.js: `node --version`
3. Перевірте панель виводу Continue (View → Output → Continue)
4. Перезапустіть IDE

### Інструменти не з'являються

- Перевірте, що версія Continue підтримує MCP (≥ 0.9.x)
- Перевірте, що змінну середовища `SYNAPSE_MIND_KEY` установлено в конфігурації
- Шукайте помилки MCP у логах Continue

## Наступні кроки

- [Налаштування Claude Desktop](/docs/mcp/claude-desktop)
- [Власний MCP-клієнт](/docs/mcp/custom-client)
