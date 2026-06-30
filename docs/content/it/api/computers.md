---
title: "Computer Control API"
slug: "computers"
category: "api"
summary: "Controllo remoto di computer registrati — accoda comandi, cattura schermate, esegue script su macchine remote."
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

La Computer Control API permette di controllare da remoto computer registrati.
Un piccolo agente (`screen-remote-agent`) viene eseguito sulla macchina di
destinazione, esegue il polling dei comandi, li esegue e pubblica i risultati.
Questo abilita l'automazione GUI guidata da LLM.

## Architettura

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

## Endpoint lato utente (Mind Key o JWT)

### GET /computers/list

Elenca tutti i computer registrati.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/list
```

### GET /computers/:id

Ottiene i dettagli di un singolo computer.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/comp_001
```

### POST /computers/install-code

Genera un codice di installazione per registrare un nuovo computer.

```bash
curl -X POST https://synapse.schaefer.zone/computers/install-code \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{"computer_name": "office-mac"}'
```

Risposta: `{ "install_code": "ic_xyz789", "expires_at": "..." }`

### POST /computers/:id/commands

Accoda un comando che l'agente remoto eseguirà.

```bash
curl -X POST https://synapse.schaefer.zone/computers/comp_001/commands \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "screenshot",
    "payload": {}
  }'
```

Risposta: `{ "command_id": "cmd_001", "status": "queued" }`

### GET /computers/:id/command (via query)

Accoda un comando tramite GET (per casi semplici).

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/computers/comp_001/command?type=screenshot"
```

### GET /computers/:id/commands

Elenca i comandi recenti di un computer.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/computers/comp_001/commands?limit=50"
```

### GET /computers/:id/commands/:cid

Ottiene stato + risultato di uno specifico comando.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/comp_001/commands/cmd_001
```

### GET /computers/:id/screenshot

One-shot: accoda un comando screenshot e attende fino a 30s per il risultato.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/comp_001/screenshot > screenshot.png
```

### POST /computers/:id/disable

Disabilita un computer (revoca il token, mantiene il record per audit).

```bash
curl -X POST -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/comp_001/disable
```

### DELETE /computers/:id

Elimina definitivamente un computer.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/comp_001
```

## Endpoint lato agente (Computer Token)

Questi endpoint sono utilizzati dal `screen-remote-agent` in esecuzione sulla
macchina di destinazione. Usano un Computer Token (restituito da
`/computers/register`), non una Mind Key.

### POST /computers/register

Riscatta un codice di installazione e ottiene un Computer Token.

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

Risposta: `{ "computer_id": "comp_001", "computer_token": "ct_..." }`

> [!CRITICAL]
> Salvi il `computer_token` — viene mostrato una sola volta ed è richiesto per
> tutti gli endpoint lato agente.

### GET /computers/me/poll

Long-polling per nuovi comandi. L'agente lo chiama in un ciclo.

```bash
curl -H "Authorization: Bearer ct_YOUR_COMPUTER_TOKEN" \
     "https://synapse.schaefer.zone/computers/me/poll?wait=30"
```

Ritorna immediatamente se ci sono comandi in attesa, o dopo `wait` secondi in caso contrario.

### POST /computers/me/commands/:cid/result

Pubblica il risultato dell'esecuzione di un comando.

```bash
curl -X POST https://synapse.schaefer.zone/computers/me/commands/cmd_001/result \
  -H "Authorization: Bearer ct_YOUR_COMPUTER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "status": "done",
    "result": { "screenshot_b64": "iVBORw0KG..." }
  }'
```

## Tipi di comando

| Tipo | Payload | Descrizione |
|------|---------|-------------|
| `screenshot` | `{}` | Cattura schermo come PNG (base64) |
| `click` | `{x, y}` | Clic alle coordinate |
| `move` | `{x, y}` | Sposta il mouse alle coordinate |
| `type` | `{text}` | Digita testo al cursore |
| `key` | `{keys: ["Ctrl","c"]}` | Preme una combinazione di tasti |
| `scroll` | `{deltaX, deltaY}` | Rotella di scorrimento |
| `drag` | `{fromX, fromY, toX, toY}` | Trascina e rilascia |

## Modello comune: automazione GUI guidata da LLM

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

## Prossimi passi

- [Browser Proxy](/docs/api/browser) — servizio separato per automazione browser
- [Guida Self-Hosted Agents](/docs/guides/self-hosted-agents)
