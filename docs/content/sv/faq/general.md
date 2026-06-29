---
title: "Allmän FAQ"
slug: "general"
category: "faq"
summary: "Vanliga frågor om Synapse — vad det är, hur det fungerar, vem det är för."
audience: ["human", "llm"]
tags: ["faq", "general", "intro"]
difficulty: "beginner"
updated: "2026-06-27"
---

# Allmän FAQ

Vanliga frågor om Synapse.

## Vad är Synapse?

Synapse är ett beständigt minnes-API för LLM-agenter. Det ger er
AI-assistent en permanent, sökbar hjärna som överlever mellan sessioner. Istället
för att glömma allt när chatten stängs, lagrar och hämtar LLM:en minnen via ett
enkelt HTTP-API.

**Lär dig mer:** [Vad är Synapse?](/docs/getting-started/what-is-synapse)

## Vem är Synapse för?

- **LLM-agentutvecklare** som behöver beständigt tillstånd
- **Avancerade användare** som kör lokala LLM:er med egna agenter
- **Team** som bygger AI-assistenter med delat minne
- **Automationsingenjörer** som kedjar LLM-anrop över sessioner

## Är Synapse gratis?

Synapse är värd på <https://synapse.schaefer.zone> och gratis för personligt
bruk. För egenvärd se [repo](https://gitlab.com/schaefer-services/synapse).

## Hur skiljer sig Synapse från ChatGPT Memory?

| Funktion | ChatGPT Memory | Synapse |
|---------|---------------|---------|
| Lagring | OpenAI-servrar | Din server |
| API-åtkomst | Nej | Ja (REST + MCP) |
| Multitenant | Nej | Ja (minds) |
| Anpassade kategorier | Nej | Ja (8 kategorier) |
| Fulltextssökning | Begränsad | FTS5 + semantisk |
| Självhostbart | Nej | Ja |

## Vilka LLM:er fungerar med Synapse?

Alla LLM:er som kan göra HTTP-anrop eller använda MCP:

- Claude (Anthropic) — via MCP eller direkt API
- GPT-4 / GPT-3.5 (OpenAI) — via funktionsanrop + API
- Gemini (Google) — via funktionsanrop + API
- Llama / Mistral (lokal) — via anpassad integration
- Vilken LLM som helst via Synapse MCP-server

## Måste jag hosta Synapse själv?

Nej. Den värdhostade versionen på <https://synapse.schaefer.zone> är tillgänglig
för offentligt bruk. Egenvärd är valfritt (för integritet, anpassning eller
luftgappade miljöer).

## Hur mycket data kan jag lagra?

Det finns inga hårda gränser på den värdhostade versionen. Typisk användning:

- 100–1000 minnen per mind
- 1–10 KB per minne (innehållsfält)
- Totalt: ~10 MB per mind

För större skala, kör egenvärd.

## Är min data privat?

Ja. Varje mind är isolerad (se [Multitenancy](/docs/concepts/multi-tenancy)).
Andra användare kan inte se er data. Värden (Schäfer Services) har åtkomst men
visar inte användardata.

För maximal integritet, kör egenvärd.

## Kan jag exportera min data?

Ja. Använd `GET /memory/mind-export` för att exportera alla minnen som JSON. Se
[Säkerhetskopiering & återställning](/docs/guides/backup-restore).

## Vad händer om jag tappar min Mind Key?

Mind Keys visas endast en gång vid skapandet. Om tappad:

1. Logga in med din e-post/lösenord för att få en JWT
2. Skapa en ny mind via `POST /minds`
3. Spara den nya Mind Key
4. (Valfritt) Ta bort den gamla mind via `DELETE /minds/:id`

Ni kan inte återhämta minnen från en mind vars nyckel är tappad.

## Kan flera LLM-agenter dela en mind?

Ja. Alla agenter som använder samma Mind Key delar den mindens data. För
koordinerat multi-agent-arbete, se [Multi-agent-koordinering](/docs/guides/multi-agent-coordination).

## Fungerar Synapse offline?

Nej, Synapse kräver internetanslutning till servern (antingen värdhostad eller
egenvärd). För offline LLM:er, kör Synapse lokalt.

## Hur snabb är minnessökning?

- FTS5 nyckelordssökning: < 10 ms för 1000 minnen
- Semantisk sökning: 50–100 ms för 1000 minnen
- Full återkallning: < 50 ms för 1000 minnen

Se [FTS5-sökning](/docs/concepts/fts5-search) för detaljer.

## Kan jag använda Synapse utan en LLM?

Ja. Synapse är ett generiskt minnes-API. Ni kan använda det från vilken
applikation som helst som har nytta av beständig, sökbar nyckel-värde-lagring
med kategorier och taggar.

## Nästa steg

- [Vad är Synapse?](/docs/getting-started/what-is-synapse)
- [Snabbstart](/docs/getting-started/quick-start)
- [API FAQ](/docs/faq/api-faq)
