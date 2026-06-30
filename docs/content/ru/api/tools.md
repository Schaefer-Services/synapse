---
title: "Служебные инструменты (время, калькулятор, случайные значения)"
slug: "tools"
category: "api"
summary: "Публичные служебные эндпоинты — серверное время, безопасный калькулятор, генератор случайных значений. Без аутентификации."
audience: ["human", "llm"]
tags: ["api", "tools", "utility", "public"]
difficulty: "beginner"
updated: "2026-06-27"
llm_context: "|"
  No auth required for any /tools/* endpoint.
  GET /tools/time → { time, timezone, offset }
  GET /tools/calc?expr=(10+5)*3 → { result, expr } (safe, no eval, arithmetic only)
  GET /tools/random?type=uuid → { value, type } (types: uuid, int, float, hex, alpha)
  Use case: LLM agents that need current time, safe math, or random values.
---

# Служебные инструменты

Эндпоинты `/tools` — это публичные утилиты, не требующие аутентификации. Они
полезны для LLM-агентов, которым нужны серверное время, безопасные вычисления
или случайные значения.

## GET /tools/time

Получить текущее серверное время, часовой пояс и смещение UTC.

```bash
curl https://synapse.schaefer.zone/tools/time
```

Ответ:

```json
{
  "time": "2026-06-27T14:30:00.000Z",
  "timezone": "Europe/Berlin",
  "offset": 120
}
```

Сценарий: LLM-агентам, которым нужно знать «сколько сейчас времени» для
планирования, временных меток или вычисления относительных дат.

## GET /tools/calc

Безопасный калькулятор — только арифметика, без `eval()`. Поддерживает `+`, `-`,
`*`, `/`, `%`, `(`, `)` и числа.

```bash
curl "https://synapse.schaefer.zone/tools/calc?expr=(10+5)*3"
```

Ответ:

```json
{
  "result": 45,
  "expr": "(10+5)*3"
}
```

> [!TIP]
> Используйте это вместо того, чтобы считать в уме или через разбор строк.
> Это безопасно (инъекции кода невозможны) и точно.

### Поддерживаемые операторы

- `+` сложение
- `-` вычитание
- `*` умножение
- `/` деление
- `%` остаток от деления
- `(` `)` скобки
- Числа (целые и десятичные)

### Примеры

```bash
curl ".../tools/calc?expr=2+2"          # → 4
curl ".../tools/calc?expr=3.14*100"     # → 314
curl ".../tools/calc?expr=100%7"        # → 2
curl ".../tools/calc?expr=(2+3)*4-1"    # → 19
```

## GET /tools/random

Генерация случайных значений.

```bash
# UUID v4
curl "https://synapse.schaefer.zone/tools/random?type=uuid"
# → { "value": "a1b2c3d4-...", "type": "uuid" }

# Integer (default range 0-100)
curl "https://synapse.schaefer.zone/tools/random?type=int&min=1&max=10"
# → { "value": 7, "type": "int" }

# Float
curl "https://synapse.schaefer.zone/tools/random?type=float&min=0&max=1"
# → { "value": 0.7234, "type": "float" }

# Hex string
curl "https://synapse.schaefer.zone/tools/random?type=hex&min=8&max=16"
# → { "value": "a3f7b2c1", "type": "hex" }

# Alphabetic string
curl "https://synapse.schaefer.zone/tools/random?type=alpha&min=8&max=12"
# → { "value": "kQmzPwXn", "type": "alpha" }
```

### Параметры типа

| Тип | Параметры | Результат |
|------|-----------|--------|
| `uuid` | нет | Строка UUID v4 |
| `int` | `min`, `max` (по умолчанию 0-100) | Целое число |
| `float` | `min`, `max` (по умолчанию 0-100) | Число с плавающей точкой |
| `hex` | `min`, `max` (диапазон длины, по умолчанию 8-16) | Hex-строка |
| `alpha` | `min`, `max` (диапазон длины, по умолчанию 8-16) | Буквенная строка |

## Сценарии для LLM-агентов

### Генерация уникальных ID

```bash
ID=$(curl -s .../tools/random?type=uuid | jq -r .value)
curl -X POST .../memory -d "{\"key\": \"task_$ID\", ...}"
```

### Вычисление процентов

```bash
TOTAL=142
DONE=87
PERCENT=$(curl -s ".../tools/calc?expr=($DONE*100)/$TOTAL" | jq -r .result)
echo "Progress: $PERCENT%"
```

### Получение текущей временной метки

```bash
NOW=$(curl -s .../tools/time | jq -r .time)
curl -X POST .../var -d "{\"key\": \"last_run\", \"value\": \"$NOW\"}"
```

### Генерация тестовых данных

```bash
for i in {1..10}; do
  NAME=$(curl -s ".../tools/random?type=alpha&min=5&max=10" | jq -r .value)
  curl -X POST .../memory -d "{\"key\": \"test_$i\", \"content\": \"$NAME\"}"
done
```

## Следующие шаги

- [Обзор API](/docs/api/overview) — все группы эндпоинтов
- [Ошибки и обработка ошибок](/docs/api/errors)
