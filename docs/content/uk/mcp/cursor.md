---
title: "MCP у Cursor"
slug: "cursor"
category: "mcp"
summary: "Підключіть Synapse до IDE Cursor для постійної пам'яті проєкту між сесіями програмування."
audience: ["human"]
tags: ["mcp", "cursor", "ide", "coding"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# MCP у Cursor

Cursor — це IDE на основі AI, створена на базі VS Code. Із Synapse MCP Cursor
отримує постійну пам'ять між сесіями — він пам'ятає ваші проєктні рішення,
шаблони кодової бази та минулі сесії зневадження.

## Передумови

- Встановлено IDE Cursor (<https://cursor.com>)
- Node.js 18+
- Ваш Synapse Mind Key

## Налаштування

### Крок 1: відкрийте налаштування Cursor

У Cursor:

1. Відкрийте Налаштування (Cmd+, на macOS, Ctrl+, на Windows/Linux)
2. Знайдіть «MCP» або перейдіть до `Cursor Settings → MCP Servers`

### Крок 2: додайте MCP-сервер Synapse

Натисніть «Add MCP Server» і налаштуйте:

| Поле | Значення |
|-------|-------|
| Name | `synapse` |
| Type | `stdio` |
| Command | `npx -y synapse-mcp-api@latest` |
| Env | `SYNAPSE_MIND_KEY=mk_YOUR_KEY, SYNAPSE_URL=https://synapse.schaefer.zone` |

### Крок 3: редагуйте config.json безпосередньо (альтернатива)

Cursor зберігає конфігурацію MCP у `~/.cursor/config.json`:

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

### Крок 4: перезапустіть Cursor

Повністю перезапустіть Cursor (Cmd+Q і відкрийте знову на macOS).

## Перевірка роботи

У панелі чату Cursor (Cmd+L):

```
recall all my memories
```

Cursor має викликати `memory_recall` і відповісти вашими збереженими спогадами.

## Типові шаблони

### Онбординг проєкту

Під час відкриття нового проєкту:

```
recalling project context — what do I know about this codebase?
```

Cursor викликає `memory_recall` і продовжує роботу з того місця, де ви зупинилися.

### Архітектурні рішення

```
store this decision: "Using Fastify instead of Express for this project
because of schema validation. Date: 2026-06-27."
```

Cursor зберігає це як спогад `project` із пріоритетом `high`.

### Історія зневадження

```
what bugs have I hit in this codebase?
```

Cursor шукає спогади `mistake` та нагадує вам про минулі виправлення.

### Шаблони коду між сесіями

```
search memories: "authentication pattern"
```

Cursor знаходить спогади про реалізації автентифікації, які ви робили раніше.

## Вирішення проблем

### MCP-сервер не підключається

1. Перевірте Node.js: `node --version` (≥ 18)
2. Перевірте MCP-сервер: `npx -y synapse-mcp-api@latest` (має запуститися без помилок)
3. Перевірте логи MCP Cursor (View → Output → MCP)
4. Повністю перезапустіть Cursor

### Інструменти не з'являються

- Перевірте, що `~/.cursor/config.json` є коректним JSON
- Перевірте, що змінну середовища `SYNAPSE_MIND_KEY` установлено
- Перевірте, що версія Cursor підтримує MCP (≥ 0.42)

### Mind Key недійсний

```bash
# Test your Mind Key directly
curl -H "Authorization: Bearer mk_YOUR_KEY" \
     https://synapse.schaefer.zone/memory/recall
```

## Наступні кроки

- [Налаштування Claude Desktop](/docs/mcp/claude-desktop)
- [Налаштування Continue.dev](/docs/mcp/continue)
- [Посібник зі створення постійного LLM-агента](/docs/guides/persistent-llm-agent)
