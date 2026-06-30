---
title: "Strumenti di utilità (time, calc, random)"
slug: "tools"
category: "api"
summary: "Endpoint di utilità pubblici — orario del server, calcolatrice sicura, generatore di valori casuali. Nessuna auth richiesta."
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

# Strumenti di utilità

Gli endpoint `/tools` sono utility pubbliche — nessuna autenticazione richiesta.
Sono utili per agenti LLM che hanno bisogno di orario lato server, matematica
sicura o valori casuali.

## GET /tools/time

Ottiene l'orario corrente del server, il fuso orario e l'offset UTC.

```bash
curl https://synapse.schaefer.zone/tools/time
```

Risposta:

```json
{
  "time": "2026-06-27T14:30:00.000Z",
  "timezone": "Europe/Berlin",
  "offset": 120
}
```

Caso d'uso: agenti LLM che hanno bisogno di sapere "che ore sono adesso" per
pianificazione, timestamp o calcoli di date relative.

## GET /tools/calc

Calcolatrice sicura — solo aritmetica, nessun `eval()`. Supporta `+`, `-`, `*`,
`/`, `%`, `(`, `)` e numeri.

```bash
curl "https://synapse.schaefer.zone/tools/calc?expr=(10+5)*3"
```

Risposta:

```json
{
  "result": 45,
  "expr": "(10+5)*3"
}
```

> [!TIP]
> Lo usi al posto di cercare di fare calcoli a mente o tramite parsing di
> stringhe. È sicuro (nessuna injection di codice possibile) e accurato.

### Operatori supportati

- `+` addizione
- `-` sottrazione
- `*` moltiplicazione
- `/` divisione
- `%` modulo
- `(` `)` parentesi
- Numeri (interi e decimali)

### Esempi

```bash
curl ".../tools/calc?expr=2+2"          # → 4
curl ".../tools/calc?expr=3.14*100"     # → 314
curl ".../tools/calc?expr=100%7"        # → 2
curl ".../tools/calc?expr=(2+3)*4-1"    # → 19
```

## GET /tools/random

Genera valori casuali.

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

### Parametri per tipo

| Tipo | Parametri | Output |
|------|-----------|--------|
| `uuid` | nessuno | Stringa UUID v4 |
| `int` | `min`, `max` (predefinito 0-100) | Intero |
| `float` | `min`, `max` (predefinito 0-100) | Float |
| `hex` | `min`, `max` (intervallo lunghezza, predefinito 8-16) | Stringa hex |
| `alpha` | `min`, `max` (intervallo lunghezza, predefinito 8-16) | Stringa alfabetica |

## Casi d'uso per agenti LLM

### Genera ID univoci

```bash
ID=$(curl -s .../tools/random?type=uuid | jq -r .value)
curl -X POST .../memory -d "{\"key\": \"task_$ID\", ...}"
```

### Calcola percentuali

```bash
TOTAL=142
DONE=87
PERCENT=$(curl -s ".../tools/calc?expr=($DONE*100)/$TOTAL" | jq -r .result)
echo "Progress: $PERCENT%"
```

### Ottieni timestamp corrente

```bash
NOW=$(curl -s .../tools/time | jq -r .time)
curl -X POST .../var -d "{\"key\": \"last_run\", \"value\": \"$NOW\"}"
```

### Genera dati di test

```bash
for i in {1..10}; do
  NAME=$(curl -s ".../tools/random?type=alpha&min=5&max=10" | jq -r .value)
  curl -X POST .../memory -d "{\"key\": \"test_$i\", \"content\": \"$NAME\"}"
done
```

## Prossimi passi

- [Panoramica API](/docs/api/overview) — tutti i gruppi di endpoint
- [Errori e gestione degli errori](/docs/api/errors)
