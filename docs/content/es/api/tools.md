---
title: "Herramientas de utilidad (time, calc, random)"
slug: "tools"
category: "api"
summary: "Endpoints públicos de utilidad — hora del servidor, calculadora segura, generador de valores aleatorios. No requieren autenticación."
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

# Herramientas de utilidad

Los endpoints `/tools` son utilidades públicas — no requieren autenticación.
Son útiles para agentes LLM que necesitan la hora del servidor, operaciones
matemáticas seguras o valores aleatorios.

## GET /tools/time

Obtiene la hora actual del servidor, zona horaria y offset UTC.

```bash
curl https://synapse.schaefer.zone/tools/time
```

Respuesta:

```json
{
  "time": "2026-06-27T14:30:00.000Z",
  "timezone": "Europe/Berlin",
  "offset": 120
}
```

Caso de uso: agentes LLM que necesitan saber "qué hora es ahora" para
planificación, timestamps o cálculos de fechas relativas.

## GET /tools/calc

Calculadora segura — solo aritmética, sin `eval()`. Admite `+`, `-`, `*`, `/`,
`%`, `(`, `)` y números.

```bash
curl "https://synapse.schaefer.zone/tools/calc?expr=(10+5)*3"
```

Respuesta:

```json
{
  "result": 45,
  "expr": "(10+5)*3"
}
```

> [!TIP]
> Úselo en lugar de intentar hacer cálculos mentales o mediante parsing de
> cadenas. Es seguro (no hay posibilidad de inyección de código) y preciso.

### Operadores admitidos

- `+` suma
- `-` resta
- `*` multiplicación
- `/` división
- `%` módulo
- `(` `)` paréntesis
- Números (enteros y decimales)

### Ejemplos

```bash
curl ".../tools/calc?expr=2+2"          # → 4
curl ".../tools/calc?expr=3.14*100"     # → 314
curl ".../tools/calc?expr=100%7"        # → 2
curl ".../tools/calc?expr=(2+3)*4-1"    # → 19
```

## GET /tools/random

Genera valores aleatorios.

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

### Parámetros por tipo

| Tipo | Parámetros | Salida |
|------|-----------|--------|
| `uuid` | ninguno | Cadena UUID v4 |
| `int` | `min`, `max` (predeterminado 0-100) | Entero |
| `float` | `min`, `max` (predeterminado 0-100) | Float |
| `hex` | `min`, `max` (rango de longitud, predeterminado 8-16) | Cadena hex |
| `alpha` | `min`, `max` (rango de longitud, predeterminado 8-16) | Cadena alfabética |

## Casos de uso para agentes LLM

### Generar IDs únicos

```bash
ID=$(curl -s .../tools/random?type=uuid | jq -r .value)
curl -X POST .../memory -d "{\"key\": \"task_$ID\", ...}"
```

### Calcular porcentajes

```bash
TOTAL=142
DONE=87
PERCENT=$(curl -s ".../tools/calc?expr=($DONE*100)/$TOTAL" | jq -r .result)
echo "Progress: $PERCENT%"
```

### Obtener timestamp actual

```bash
NOW=$(curl -s .../tools/time | jq -r .time)
curl -X POST .../var -d "{\"key\": \"last_run\", \"value\": \"$NOW\"}"
```

### Generar datos de prueba

```bash
for i in {1..10}; do
  NAME=$(curl -s ".../tools/random?type=alpha&min=5&max=10" | jq -r .value)
  curl -X POST .../memory -d "{\"key\": \"test_$i\", \"content\": \"$NAME\"}"
done
```

## Próximos pasos

- [Resumen de la API](/docs/api/overview) — todos los grupos de endpoints
- [Errores y manejo de errores](/docs/api/errors)
