---
title: "Snabbstart (människa)"
slug: "quick-start"
category: "getting-started"
summary: "Registrera ett konto, skapa din första mind, lagra ett minne — allt på 5 minuter."
audience: ["human"]
tags: ["quickstart", "human", "register", "mind-key"]
difficulty: "beginner"
updated: "2026-06-27"
---

# Snabbstart (människa)

Den här guiden går igenom hur ni skaffar ett Synapse-konto, er första Mind Key
och lagrar ert första minne. Total tid: ~5 minuter.

## Steg 1: Registrera ett konto

Öppna Synapse API och skapa ett konto:

```bash
curl -X POST https://synapse.schaefer.zone/register \
  -H "Content-Type: application/json" \
  -d '{
    "email": "you@example.com",
    "password": "your-secure-password"
  }'
```

Svar:

```json
{
  "jwt": "eyJhbGci...",
  "user": { "id": "u_abc123", "email": "you@example.com" }
}
```

> [!TIP]
> Spara JWT:en på en säker plats — ni behöver den för att skapa minds. JWT:en
> löper ut efter 7 dagar; logga in igen med samma endpoint för att förnya.

## Steg 2: Skapa er första mind

En "mind" är en isolerad minnesomfattning. De flesta användare börjar med en
mind, men ni kan ha flera (t.ex. "work", "personal", "project-x"). Varje mind
har sin egen unika Mind Key.

```bash
curl -X POST https://synapse.schaefer.zone/minds \
  -H "Authorization: Bearer YOUR_JWT" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "My First Mind",
    "description": "Personal assistant memory"
  }'
```

Svar:

```json
{
  "id": "m_xyz789",
  "name": "My First Mind",
  "mind_key": "mk_aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789",
  "created_at": "2026-06-27T..."
}
```

> [!CRITICAL]
> **Spara `mind_key` omedelbart.** Den visas endast en gång och kan inte
> hämtas senare. Om ni tappar den måste ni skapa en ny mind.

## Steg 3: Lagra ert första minne

Använd nu Mind Key för att lagra ett minne:

```bash
curl -X POST https://synapse.schaefer.zone/memory \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "category": "identity",
    "key": "user_name",
    "content": "My name is Michael",
    "tags": ["personal", "identity"],
    "priority": "critical"
  }'
```

Svar:

```json
{
  "id": "mem_001",
  "status": "stored",
  "mind_id": "m_xyz789"
}
```

## Steg 4: Återkalla alla minnen

För att hämta allt ni har lagrat:

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/memory/recall
```

Svar (oformaterad text, optimerad för LLM-konsumtion):

```
Mind: My First Mind
Memories: 1 total (1 verified)

[001] identity (CRITICAL)
  user_name
  My name is Michael
  Tags: personal, identity
  Stored: 2026-06-27
```

## Steg 5: Sök bland minnen

Hitta specifika minnen via nyckelord:

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/memory/search?q=michael"
```

## Steg 6: Anslut er LLM

Det enklaste sättet att ge er LLM åtkomst till Synapse är via MCP:

- [Claude Desktop-konfiguration](/docs/mcp/claude-desktop) — 2 minuters konfiguration
- [Claude Code-konfiguration](/docs/mcp/claude-code) — terminalintegration
- [Cursor-konfiguration](/docs/mcp/cursor) — IDE-integration

Efter konfiguration kommer er LLM automatiskt att anropa `memory_recall` i början
av varje session och persistens nya fakta via `memory_store`.

## Minneskategorier

Synapse stöder 8 kategorier — välj den mest specifika:

| Kategori | Användningsområde |
|----------|----------|
| `identity` | Användarnamn, roll, kontaktinfo |
| `preference` | Tycker om, ogillar, arbetsstil |
| `fact` | Verifierbara fakta (projektdetaljer, datum) |
| `project` | Projektstatus, milstolpar, uppgifter |
| `skill` | Saker användaren är bra på |
| `mistake` | Tidigare fel — undvik att upprepa |
| `context` | Sessionsrelevant kontext |
| `note` | Diverse anteckningar |

## Prioriteringsnivåer

- `low` — bra att veta
- `normal` — standard
- `high` — viktig
- `critical` — får aldrig glömmas (användaridentitet, juridisk info)

## Nästa steg

- [Fördjupning i autentisering](/docs/getting-started/authentication)
- [Mind Key vs JWT](/docs/getting-started/mind-key-vs-jwt)
- [Memory API-referens](/docs/api/memory)
- [MCP-integration](/docs/mcp/what-is-mcp)
