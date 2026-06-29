---
title: "Algemene FAQ"
slug: "general"
category: "faq"
summary: "Veelgestelde vragen over Synapse — wat het is, hoe het werkt, voor wie het is."
audience: ["human", "llm"]
tags: ["faq", "general", "intro"]
difficulty: "beginner"
updated: "2026-06-27"
---

# Algemene FAQ

Veelgestelde vragen over Synapse.

## Wat is Synapse?

Synapse is een permanente memory-API voor LLM-agents. Het geeft uw AI-assistent
een permanente, doorzoekbare hersenen die overleeft tussen sessies. In plaats van
alles te vergeten wanneer de chat sluit, slaat de LLM herinneringen op en haalt ze op
via een eenvoudige HTTP-API.

**Meer leren:** [Wat is Synapse?](/docs/getting-started/what-is-synapse)

## Voor wie is Synapse?

- **LLM-agent-ontwikkelaars** die permanente staat nodig hebben
- **Power users** die lokale LLM's draaien met aangepaste agents
- **Teams** die AI-assistenten bouwen met gedeeld geheugen
- **Automatiseringsengineers** die LLM-aanroepen ketenen tussen sessies

## Is Synapse gratis?

Synapse wordt gehost op <https://synapse.schaefer.zone> en is gratis voor persoonlijk gebruik.
Voor self-hosting, zie de [repo](https://gitlab.com/schaefer-services/synapse).

## Hoe verschilt Synapse van ChatGPT Memory?

| Functie | ChatGPT Memory | Synapse |
|---------|---------------|---------|
| Opslag | OpenAI-servers | Uw server |
| API-toegang | Nee | Ja (REST + MCP) |
| Multi-tenant | Nee | Ja (minds) |
| Aangepaste categorieën | Nee | Ja (8 categorieën) |
| Volledige-tekst zoekopdracht | Beperkt | FTS5 + semantisch |
| Self-hostable | Nee | Ja |

## Welke LLM's werken met Synapse?

Elke LLM die HTTP-aanroepen kan doen of MCP kan gebruiken:

- Claude (Anthropic) — via MCP of directe API
- GPT-4 / GPT-3.5 (OpenAI) — via function calling + API
- Gemini (Google) — via function calling + API
- Llama / Mistral (lokaal) — via aangepaste integratie
- Elke LLM via de Synapse MCP-server

## Moet ik Synapse zelf hosten?

Nee. De gehoste versie op <https://synapse.schaefer.zone> is beschikbaar voor
publiek gebruik. Self-hosting is optioneel (voor privacy, maatwerk of
air-gapped omgevingen).

## Hoeveel data kan ik opslaan?

Er zijn geen harde limieten op de gehoste versie. Typisch gebruik:

- 100-1000 herinneringen per mind
- 1-10 KB per herinnering (inhoudsveld)
- Totaal: ~10 MB per mind

Voor grotere schaal, self-host.

## Is mijn data privé?

Ja. Elke mind is geïsoleerd (zie [Multi-tenancy](/docs/concepts/multi-tenancy)).
Andere gebruikers kunnen uw data niet zien. De hostingprovider (Schäfer Services)
heeft toegang maar bekijkt geen gebruikersdata.

Voor maximale privacy, self-host.

## Kan ik mijn data exporteren?

Ja. Gebruik `GET /memory/mind-export` om alle herinneringen als JSON te exporteren. Zie
[Back-up & Restore](/docs/guides/backup-restore).

## Wat gebeurt er als ik mijn Mind Key verlies?

Mind Keys worden slechts één keer getoond bij aanmaak. Bij verlies:

1. Login met uw e-mail/wachtwoord om een JWT te krijgen
2. Maak een nieuwe mind via `POST /minds`
3. Sla de nieuwe Mind Key op
4. (Optioneel) Verwijder de oude mind via `DELETE /minds/:id`

U kunt herinneringen van een mind waarvan de sleutel verloren is niet herstellen.

## Kunnen meerdere LLM-agents een mind delen?

Ja. Alle agents die dezelfde Mind Key gebruiken delen de data van die mind. Voor
gecoördineerd multi-agent-werk, zie [Multi-agent-coördinatie](/docs/guides/multi-agent-coordination).

## Werkt Synapse offline?

Nee, Synapse vereist een internetverbinding met de server (gehost of
self-hosted). Voor offline LLM's, draai Synapse lokaal.

## Hoe snel is memory-zoekopdracht?

- FTS5 trefwoordzoekopdracht: < 10ms voor 1000 herinneringen
- Semantisch zoeken: 50-100ms voor 1000 herinneringen
- Volledige recall: < 50ms voor 1000 herinneringen

Zie [FTS5-zoekopdracht](/docs/concepts/fts5-search) voor details.

## Kan ik Synapse zonder LLM gebruiken?

Ja. Synapse is een generieke memory-API. U kunt het gebruiken vanuit elke applicatie
die profiteert van permanente, doorzoekbare key-value-opslag met categorieën
en tags.

## Volgende stappen

- [Wat is Synapse?](/docs/getting-started/what-is-synapse)
- [Quick Start](/docs/getting-started/quick-start)
- [API-FAQ](/docs/faq/api-faq)
