---
title: "MCP в Continue.dev"
slug: "continue"
category: "mcp"
summary: "Подключите Synapse к Continue.dev — open-source AI-кодинг-ассистенту для VS Code и JetBrains."
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# MCP в Continue.dev

Continue.dev — open-source AI-кодинг-ассистент для VS Code и JetBrains IDE.
С Synapse MCP Continue получает постоянную память между сессиями.

## Предварительные требования

- VS Code или JetBrains IDE
- Установленное расширение Continue.dev
- Node.js 18+
- Ваш Synapse Mind Key

## Настройка

### Шаг 1: откройте конфигурацию Continue

В VS Code или JetBrains:

1. Откройте боковую панель расширения Continue
2. Нажмите иконку шестерёнки → «Open config.json»

Или отредактируйте `~/.continue/config.json` напрямую.

### Шаг 2: добавьте MCP-сервер Synapse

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

### Шаг 3: перезагрузите Continue

Перезагрузите окно VS Code (Cmd+Shift+P → «Reload Window») или перезапустите IDE.

## Проверка работы

В чате Continue:

```
recall all my memories
```

Continue должен вызвать `memory_recall` и ответить вашими сохранёнными воспоминаниями.

## Частые паттерны

### Контекст проекта

```
recalling project context for this codebase
```

Continue вызывает `memory_recall`, видит ваши воспоминания о проекте и продолжает
работу с того места, где вы остановились.

### Паттерны код-ревью

```
search memories: "code review checklist"
```

Continue находит ваши сохранённые паттерны код-ревью и применяет их.

### Память парного программирования

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

Continue сохраняет это как воспоминание категории `preference`.

## Устранение проблем

### MCP-сервер не подключается

1. Проверьте, что `~/.continue/config.json` — валидный JSON
2. Проверьте Node.js: `node --version`
3. Проверьте выходную панель Continue (View → Output → Continue)
4. Перезапустите IDE

### Инструменты не появляются

- Убедитесь, что версия Continue поддерживает MCP (≥ 0.9.x)
- Проверьте, что переменная окружения `SYNAPSE_MIND_KEY` установлена в конфигурации
- Ищите ошибки MCP в логах Continue

## Следующие шаги

- [Настройка Claude Desktop](/docs/mcp/claude-desktop)
- [Кастомный MCP-клиент](/docs/mcp/custom-client)
