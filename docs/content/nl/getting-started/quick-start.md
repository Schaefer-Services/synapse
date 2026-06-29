---
title: "Quick Start (Mens)"
slug: "quick-start"
category: "getting-started"
summary: "Registreer een account, maak uw eerste mind aan, sla een herinnering op — alles in 5 minuten."
audience: ["human"]
tags: ["quickstart", "human", "register", "mind-key"]
difficulty: "beginner"
updated: "2026-06-27"
---

# Quick Start (Mens)

Deze handleiding leidt u door het aanmaken van een Synapse-account, uw eerste Mind Key,
en het opslaan van uw eerste herinnering. Totale tijd: ~5 minuten.

## Stap 1: Registreer een account

Open de Synapse API en maak een account aan:

```bash
curl -X POST https://synapse.schaefer.zone/register \
  -H "Content-Type: application/json" \
  -d '{
    "email": "you@example.com",
    "password": "your-secure-password"
  }'
```

Respons:

```json
{
  "jwt": "eyJhbGci...",
  "user": { "id": "u_abc123", "email": "you@example.com" }
}
```

> [!TIP]
> Sla de JWT ergens veilig op — u heeft deze nodig om minds aan te maken. De JWT vervalt
> na 7 dagen; log opnieuw in met hetzelfde eindpunt om te vernieuwen.

## Stap 2: Maak uw eerste mind aan

Een "mind" is een geïsoleerde memory-scope. De meeste gebruikers beginnen met één mind, maar u kunt
er meerdere hebben (bijv. "work", "personal", "project-x"). Elke mind heeft zijn eigen
unieke Mind Key.

```bash
curl -X POST https://synapse.schaefer.zone/minds \
  -H "Authorization: Bearer YOUR_JWT" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "My First Mind",
    "description": "Personal assistant memory"
  }'
```

Respons:

```json
{
  "id": "m_xyz789",
  "name": "My First Mind",
  "mind_key": "mk_aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789",
  "created_at": "2026-06-27T..."
}
```

> [!CRITICAL]
> **Sla de `mind_key` onmiddellijk op.** Het wordt slechts één keer getoond en kan later
> niet meer worden opgehaald. Als u het verliest, moet u een nieuwe mind aanmaken.

## Stap 3: Sla uw eerste herinnering op

Gebruik nu de Mind Key om een herinnering op te slaan:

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

Respons:

```json
{
  "id": "mem_001",
  "status": "stored",
  "mind_id": "m_xyz789"
}
```

## Stap 4: Alle herinneringen ophalen

Om alles op te halen wat u heeft opgeslagen:

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/memory/recall
```

Respons (platte tekst, geoptimaliseerd voor LLM-verbruik):

```
Mind: My First Mind
Memories: 1 total (1 verified)

[001] identity (CRITICAL)
  user_name
  My name is Michael
  Tags: personal, identity
  Stored: 2026-06-27
```

## Stap 5: Herinneringen doorzoeken

Vind specifieke herinneringen op trefwoord:

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/memory/search?q=michael"
```

## Stap 6: Verbind uw LLM

De eenvoudigste manier om uw LLM toegang te geven tot Synapse is via MCP:

- [Claude Desktop-setup](/docs/mcp/claude-desktop) — 2-minuten-configuratie
- [Claude Code-setup](/docs/mcp/claude-code) — terminal-integratie
- [Cursor-setup](/docs/mcp/cursor) — IDE-integratie

Na setup roept uw LLM automatisch `memory_recall` aan aan het begin van
elke sessie en persisteert nieuwe feiten via `memory_store`.

## Memory-categorieën

Synapse ondersteunt 8 categorieën — kies de meest specifieke:

| Categorie | Gebruik |
|-----------|---------|
| `identity` | Gebruikersnaam, rol, contactgegevens |
| `preference` | Voorkeuren, afkeuren, werkstijl |
| `fact` | Verifieerbare feiten (projectdetails, data) |
| `project` | Projectstatus, mijlpalen, todo's |
| `skill` | Dingen waar de gebruiker goed in is |
| `mistake` | Eerdere fouten — herhaal ze niet |
| `context` | Sessie-relevante context |
| `note` | Diverse notities |

## Prioriteitsniveaus

- `low` — leuk om te weten
- `normal` — standaard
- `high` — belangrijk
- `critical` — mag nooit vergeten worden (gebruikersidentiteit, juridische info)

## Volgende stappen

- [Authenticatie deep-dive](/docs/getting-started/authentication)
- [Mind Key vs JWT](/docs/getting-started/mind-key-vs-jwt)
- [Memory API-referentie](/docs/api/memory)
- [MCP-integratie](/docs/mcp/what-is-mcp)
