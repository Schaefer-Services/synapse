---
title: "Ferramentas utilitárias (time, calc, random)"
slug: "tools"
category: "api"
summary: "Endpoints utilitários públicos — hora do servidor, calculadora segura, gerador de valores aleatórios. Sem auth necessária."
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

# Ferramentas utilitárias

Os endpoints `/tools` são utilitários públicos — sem autenticação necessária.
São úteis para agentes LLM que precisam de hora do servidor, matemática segura
ou valores aleatórios.

## GET /tools/time

Obtém a hora atual do servidor, fuso horário e offset UTC.

```bash
curl https://synapse.schaefer.zone/tools/time
```

Resposta:

```json
{
  "time": "2026-06-27T14:30:00.000Z",
  "timezone": "Europe/Berlin",
  "offset": 120
}
```

Caso de uso: agentes LLM que precisam saber "que horas são agora" para
agendamento, timestamps ou cálculos de datas relativas.

## GET /tools/calc

Calculadora segura — apenas aritmética, sem `eval()`. Suporta `+`, `-`, `*`,
`/`, `%`, `(`, `)` e números.

```bash
curl "https://synapse.schaefer.zone/tools/calc?expr=(10+5)*3"
```

Resposta:

```json
{
  "result": 45,
  "expr": "(10+5)*3"
}
```

> [!TIP]
> Use isso em vez de tentar fazer matemática mentalmente ou via parsing de
> strings. É seguro (sem possibilidade de injeção de código) e preciso.

### Operadores suportados

- `+` adição
- `-` subtração
- `*` multiplicação
- `/` divisão
- `%` módulo
- `(` `)` parênteses
- Números (inteiros e decimais)

### Exemplos

```bash
curl ".../tools/calc?expr=2+2"          # → 4
curl ".../tools/calc?expr=3.14*100"     # → 314
curl ".../tools/calc?expr=100%7"        # → 2
curl ".../tools/calc?expr=(2+3)*4-1"    # → 19
```

## GET /tools/random

Gera valores aleatórios.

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

### Parâmetros por tipo

| Tipo | Parâmetros | Saída |
|------|-----------|-------|
| `uuid` | nenhum | String UUID v4 |
| `int` | `min`, `max` (padrão 0-100) | Inteiro |
| `float` | `min`, `max` (padrão 0-100) | Float |
| `hex` | `min`, `max` (intervalo de comprimento, padrão 8-16) | String hex |
| `alpha` | `min`, `max` (intervalo de comprimento, padrão 8-16) | String alfabética |

## Casos de uso para agentes LLM

### Gerar IDs únicos

```bash
ID=$(curl -s .../tools/random?type=uuid | jq -r .value)
curl -X POST .../memory -d "{\"key\": \"task_$ID\", ...}"
```

### Calcular porcentagens

```bash
TOTAL=142
DONE=87
PERCENT=$(curl -s ".../tools/calc?expr=($DONE*100)/$TOTAL" | jq -r .result)
echo "Progress: $PERCENT%"
```

### Obter timestamp atual

```bash
NOW=$(curl -s .../tools/time | jq -r .time)
curl -X POST .../var -d "{\"key\": \"last_run\", \"value\": \"$NOW\"}"
```

### Gerar dados de teste

```bash
for i in {1..10}; do
  NAME=$(curl -s ".../tools/random?type=alpha&min=5&max=10" | jq -r .value)
  curl -X POST .../memory -d "{\"key\": \"test_$i\", \"content\": \"$NAME\"}"
done
```

## Próximos passos

- [Visão geral da API](/docs/api/overview) — todos os grupos de endpoints
- [Erros e tratamento de erros](/docs/api/errors)
