---
title: "Allgemeines FAQ"
slug: "general"
category: "faq"
summary: "Häufige Fragen zu Synapse — was es ist, wie es funktioniert, für wen es ist."
audience: ["human", "llm"]
tags: ["faq", "general", "intro"]
difficulty: "beginner"
updated: "2026-06-27"
---

# Allgemeines FAQ

Häufige Fragen zu Synapse.

## Was ist Synapse?

Synapse ist eine persistente Memory-API für LLM-Agenten. Sie gibt deinem
KI-Assistenten ein dauerhaftes, abfragbares Gehirn, das über Sessions
hinweg bestehen bleibt. Anstatt alles zu vergessen, wenn der Chat schließt,
speichert und ruft das LLM Memories via einer einfachen HTTP-API ab.

**Mehr erfahren:** [Was ist Synapse?](/docs/getting-started/what-is-synapse)

## Für wen ist Synapse?

- **LLM-Agent-Entwickler**, die persistenten Status brauchen
- **Power-User**, die lokale LLMs mit eigenen Agenten betreiben
- **Teams**, die KI-Assistenten mit geteiltem Memory bauen
- **Automatisierungs-Engineers**, die LLM-Aufrufe über Sessions verketten

## Ist Synapse kostenlos?

Synapse wird unter <https://synapse.schaefer.zone> gehostet und ist für
persönliche Nutzung kostenlos. Für Self-Hosting siehe das
[Repo](https://gitlab.com/schaefer-services/synapse).

## Wie unterscheidet sich Synapse von ChatGPT Memory?

| Feature | ChatGPT Memory | Synapse |
|---------|----------------|---------|
| Speicher | OpenAI-Server | Dein Server |
| API-Zugriff | Nein | Ja (REST + MCP) |
| Multi-Tenant | Nein | Ja (Minds) |
| Eigene Kategorien | Nein | Ja (8 Kategorien) |
| Volltextsuche | Eingeschränkt | FTS5 + semantisch |
| Self-Hosting | Nein | Ja |

## Welche LLMs funktionieren mit Synapse?

Jedes LLM, das HTTP-Aufrufe machen oder MCP nutzen kann:

- Claude (Anthropic) — via MCP oder direkte API
- GPT-4 / GPT-3.5 (OpenAI) — via Function Calling + API
- Gemini (Google) — via Function Calling + API
- Llama / Mistral (lokal) — via Custom-Integration
- Jedes LLM via den Synapse-MCP-Server

## Muss ich Synapse selbst hosten?

Nein. Die gehostete Version unter <https://synapse.schaefer.zone> ist für
öffentliche Nutzung verfügbar. Self-Hosting ist optional (für Privacy,
Customization oder Air-Gapped-Umgebungen).

## Wie viele Daten kann ich speichern?

Auf der gehosteten Version gibt es keine harten Limits. Typische Nutzung:

- 100-1000 Memories pro Mind
- 1-10 KB pro Memory (Content-Feld)
- Gesamt: ~10 MB pro Mind

Für größeres Scale: selbst hosten.

## Sind meine Daten privat?

Ja. Jeder Mind ist isoliert (siehe [Multi-Tenancy](/docs/concepts/multi-tenancy)).
Andere Nutzer können deine Daten nicht sehen. Der Hosting-Provider
(Schäfer Services) hat Zugriff, sieht aber keine Nutzerdaten.

Für maximale Privacy: selbst hosten.

## Kann ich meine Daten exportieren?

Ja. Verwende `GET /memory/mind-export`, um alle Memories als JSON zu
exportieren. Siehe [Backup & Restore](/docs/guides/backup-restore).

## Was passiert, wenn ich meinen Mind Key verliere?

Mind Keys werden nur einmal bei der Erstellung angezeigt. Falls verloren:

1. Mit E-Mail/Passwort einloggen, um JWT zu erhalten
2. Neuen Mind via `POST /minds` anlegen
3. Neuen Mind Key speichern
4. (Optional) Alten Mind via `DELETE /minds/:id` löschen

Du kannst Memories aus einem Mind mit verlorenem Key nicht wiederherstellen.

## Können mehrere LLM-Agenten einen Mind teilen?

Ja. Alle Agenten mit demselben Mind Key teilen die Daten dieses Minds. Für
koordinierte Multi-Agent-Arbeit siehe
[Multi-Agent-Coordination](/docs/guides/multi-agent-coordination).

## Funktioniert Synapse offline?

Nein, Synapse erfordert eine Internetverbindung zum Server (gehostet oder
selbstgehostet). Für Offline-LLMs: Synapse lokal betreiben.

## Wie schnell ist die Memory-Suche?

- FTS5-Keyword-Suche: < 10ms für 1000 Memories
- Semantische Suche: 50-100ms für 1000 Memories
- Full Recall: < 50ms für 1000 Memories

Siehe [FTS5-Suche](/docs/concepts/fts5-search) für Details.

## Kann ich Synapse ohne LLM verwenden?

Ja. Synapse ist eine generische Memory-API. Du kannst sie aus jeder Anwendung
nutzen, die von persistentem, durchsuchbarem Key-Value-Speicher mit Kategorien
und Tags profitiert.

## Nächste Schritte

- [Was ist Synapse?](/docs/getting-started/what-is-synapse)
- [Quick Start](/docs/getting-started/quick-start)
- [API-FAQ](/docs/faq/api-faq)
