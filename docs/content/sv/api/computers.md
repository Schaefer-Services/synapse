---
title: "Computer Control API"
slug: "computers"
category: "api"
summary: "Fjärrstyrning av registrerade datorer — köa kommandon, ta skärmdumpar, kör skript på fjärrmaskiner."
audience: ["human", "llm"]
tags: ["api", "computers", "remote-control", "automation"]
difficulty: "advanced"
updated: "2026-06-27"
llm_context: "|"
  Two sides: user-facing (Mind Key/JWT) and agent-facing (Computer Token)
  Register agent: POST /computers/register { install_code } → returns computer_token
  List: GET /computers/list (Mind Key or JWT)
  Queue command: POST /computers/:id/commands { type, payload }
  Command types: screenshot, click, move, type, key, scroll, drag
  Agent poll: GET /computers/me/poll?wait=5 (Computer Token)
  Agent result: POST /computers/me/commands/:cid/result (Computer Token)
  One-shot screenshot: GET /computers/:id/screenshot (waits 30s for result)
  Pattern: register agent on remote machine → user queues commands → agent polls and executes
---

# Computer Control API

Computer Control API låter er fjärrstyra registrerade datorer. En liten agent
(`screen-remote-agent`) körs på målmaskinen, pollar efter kommandon, kör dem
och skickar tillbaka resultat. Detta möjliggör LLM-driven GUI-automatisering.

## Arkitektur

```
┌─────────────┐  queue cmd   ┌──────────┐  poll   ┌─────────────────┐
│ LLM Agent   │ ───────────▶ │ Synapse  │ ◀───── │ screen-remote   │
│ (user-side) │              │  Server  │ ──────▶│ (on target PC)  │
└─────────────┘              └──────────┘ result  └─────────────────┘
                                     ▲
                                     │
                              ┌─────────────┐
                              │  Human UI   │
                              │ (browser)   │
                              └─────────────┘
```

## Användarriktade endpoints (Mind Key eller JWT)

### GET /computers/list

Lista alla registrerade datorer.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/list
```

### GET /computers/:id

Hämta detaljer för en enskild dator.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/comp_001
```

### POST /computers/install-code

Generera en installationskod för att registrera en ny dator.

```bash
curl -X POST https://synapse.schaefer.zone/computers/install-code \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{"computer_name": "office-mac"}'
```

Svar: `{ "install_code": "ic_xyz789", "expires_at": "..." }`

### POST /computers/:id/commands

Köa ett kommando för fjärragenten att utföra.

```bash
curl -X POST https://synapse.schaefer.zone/computers/comp_001/commands \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "screenshot",
    "payload": {}
  }'
```

Svar: `{ "command_id": "cmd_001", "status": "queued" }`

### GET /computers/:id/command (via query)

Köa ett kommando via GET (för enkla fall).

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/computers/comp_001/command?type=screenshot"
```

### GET /computers/:id/commands

Lista senaste kommandon för en dator.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/computers/comp_001/commands?limit=50"
```

### GET /computers/:id/commands/:cid

Hämta status + resultat för ett specifikt kommando.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/comp_001/commands/cmd_001
```

### GET /computers/:id/screenshot

One-shot: köa ett skärmdumpskommando och vänta upp till 30 s på resultatet.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/comp_001/screenshot > screenshot.png
```

### POST /computers/:id/disable

Inaktivera en dator (återkallar dess token, behåller posten för granskning).

```bash
curl -X POST -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/comp_001/disable
```

### DELETE /computers/:id

Ta bort en dator permanent.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/comp_001
```

## Agentriktade endpoints (Computer Token)

Dessa endpoints används av `screen-remote-agent` som körs på målmaskinen.
De använder en Computer Token (returnerad av `/computers/register`), inte en
Mind Key.

### POST /computers/register

Lös in en installationskod och få en Computer Token.

```bash
curl -X POST https://synapse.schaefer.zone/computers/register \
  -H "Content-Type: application/json" \
  -d '{
    "code": "ic_xyz789",
    "computer_name": "office-mac",
    "platform": "darwin",
    "platform_release": "14.5.0",
    "python": "3.12.4"
  }'
```

Svar: `{ "computer_id": "comp_001", "computer_token": "ct_..." }`

> [!CRITICAL]
> Spara `computer_token` — den visas endast en gång och krävs för alla
> agentriktade endpoints.

### GET /computers/me/poll

Lång-pollning efter nya kommandon. Agenten anropar denna i en loop.

```bash
curl -H "Authorization: Bearer ct_YOUR_COMPUTER_TOKEN" \
     "https://synapse.schaefer.zone/computers/me/poll?wait=30"
```

Returnerar omedelbart om kommandon väntar, eller efter `wait` sekunder om inte.

### POST /computers/me/commands/:cid/result

Skicka resultatet av ett utfört kommando.

```bash
curl -X POST https://synapse.schaefer.zone/computers/me/commands/cmd_001/result \
  -H "Authorization: Bearer ct_YOUR_COMPUTER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "status": "done",
    "result": { "screenshot_b64": "iVBORw0KG..." }
  }'
```

## Kommandotyper

| Typ | Payload | Beskrivning |
|------|---------|-------------|
| `screenshot` | `{}` | Fånga skärm som PNG (base64) |
| `click` | `{x, y}` | Klicka vid koordinater |
| `move` | `{x, y}` | Flytta musen till koordinater |
| `type` | `{text}` | Skriv in text vid markören |
| `key` | `{keys: ["Ctrl","c"]}` | Tryck tangentkombination |
| `scroll` | `{deltaX, deltaY}` | Rulla hjulet |
| `drag` | `{fromX, fromY, toX, toY}` | Dra och släpp |

## Vanligt mönster: LLM-driven GUI-automatisering

```python
# LLM agent workflow
1. List computers: GET /computers/list
2. Take screenshot: GET /computers/:id/screenshot
3. Analyze screenshot (vision model)
4. Queue click: POST /computers/:id/commands {type:"click", payload:{x,y}}
5. Wait for result: GET /computers/:id/commands/:cid
6. Take new screenshot to verify
7. Repeat until task done
```

## Nästa steg

- [Browser Proxy](/docs/api/browser) — separat tjänst för webbläsarautomatisering
- [Self-Hosted Agents Guide](/docs/guides/self-hosted-agents)
