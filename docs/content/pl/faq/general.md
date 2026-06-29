---
title: "FAQ ogólne"
slug: "general"
category: "faq"
summary: "Częste pytania o Synapse — czym jest, jak działa, dla kogo."
audience: ["human", "llm"]
tags: ["faq", "general", "intro"]
difficulty: "beginner"
updated: "2026-06-27"
---

# FAQ ogólne

Częste pytania dotyczące Synapse.

## Czym jest Synapse?

Synapse to API trwałej pamięci dla agentów LLM. Zapewnia asystentowi AI
stały, odpytywalny mózg, który przetrwa między sesjami. Zamiast zapominać
wszystko po zamknięciu czatu, LLM zapisuje i pobiera wspomnienia przez proste
API HTTP.

**Więcej:** [Czym jest Synapse?](/docs/getting-started/what-is-synapse)

## Dla kogo jest Synapse?

- **Twórcy agentów LLM**, którzy potrzebują trwałego stanu
- **Zaawansowani użytkownicy** uruchamiający lokalne LLM z własnymi agentami
- **Zespoły** budujące asystenty AI ze współdzieloną pamięcią
- **Inżynierowie automatyzacji** łączący wywołania LLM między sesjami

## Czy Synapse jest darmowy?

Synapse jest hostowany pod adresem <https://synapse.schaefer.zone> i darmowy do
użytku osobistego. W przypadku self-hostingu patrz [repozytorium](https://gitlab.com/schaefer-services/synapse).

## Czym Synapse różni się od pamięci ChatGPT?

| Cecha | Pamięć ChatGPT | Synapse |
|---------|---------------|---------|
| Magazyn | Serwery OpenAI | Własny serwer |
| Dostęp przez API | Nie | Tak (REST + MCP) |
| Wielodostępność | Nie | Tak (umysły) |
| Własne kategorie | Nie | Tak (8 kategorii) |
| Wyszukiwanie pełnotekstowe | Ograniczone | FTS5 + semantyczne |
| Self-hosting | Nie | Tak |

## Z jakimi LLM współpracuje Synapse?

Z każdym LLM, który potrafi wykonywać wywołania HTTP lub używać MCP:

- Claude (Anthropic) — przez MCP lub bezpośrednie API
- GPT-4 / GPT-3.5 (OpenAI) — przez function calling + API
- Gemini (Google) — przez function calling + API
- Llama / Mistral (lokalnie) — przez własną integrację
- Dowolny LLM przez serwer MCP Synapse

## Czy muszę hostować Synapse samodzielnie?

Nie. Wersja hostowana pod adresem <https://synapse.schaefer.zone> jest dostępna
do użytku publicznego. Self-hosting jest opcjonalny (dla prywatności,
dostosowywania lub środowisk odciętych od sieci).

## Ile danych mogę przechowywać?

Nie ma twardych limitów w wersji hostowanej. Typowe użycie:

- 100-1000 wspomnień na umysł
- 1-10 KB na wspomnienie (pole content)
- Łącznie: około 10 MB na umysł

Większa skala — self-hosting.

## Czy moje dane są prywatne?

Tak. Każdy umysł jest izolowany (patrz [Wielodostępność](/docs/concepts/multi-tenancy)).
Inni użytkownicy nie widzą danych. Dostawca hostingu (Schaefer Services) ma
dostęp, ale nie przegląda danych użytkowników.

Maksymalna prywatność — self-hosting.

## Czy mogę eksportować swoje dane?

Tak. Użyć `GET /memory/mind-export`, aby wyeksportować wszystkie wspomnienia jako
JSON. Patrz [Kopia zapasowa i przywracanie](/docs/guides/backup-restore).

## Co się stanie, jeśli zgubię Mind Key?

Mind Key jest wyświetlany tylko raz przy tworzeniu. W razie utraty:

1. Zalogować się adresem e-mail/hasłem, aby uzyskać JWT
2. Utworzyć nowy umysł przez `POST /minds`
3. Zapisać nowy Mind Key
4. (Opcjonalnie) Usunąć stary umysł przez `DELETE /minds/:id`

Nie można odzyskać wspomnień z umysłu, którego klucz został utracony.

## Czy wiele agentów LLM może współdzielić umysł?

Tak. Wszyscy agenci używający tego samego Mind Key współdzielą dane tego umysłu.
Do skoordynowanej pracy wielu agentów patrz [Koordynacja wielu agentów](/docs/guides/multi-agent-coordination).

## Czy Synapse działa offline?

Nie, Synapse wymaga połączenia internetowego z serwerem (hostowanym lub
self-hosted). Dla offline'owych LLM należy uruchomić Synapse lokalnie.

## Jak szybkie jest wyszukiwanie wspomnień?

- Wyszukiwanie słów kluczowych FTS5: < 10 ms dla 1000 wspomnień
- Wyszukiwanie semantyczne: 50-100 ms dla 1000 wspomnień
- Pełny recall: < 50 ms dla 1000 wspomnień

Patrz [Wyszukiwanie FTS5](/docs/concepts/fts5-search).

## Czy mogę używać Synapse bez LLM?

Tak. Synapse to ogólne API pamięci. Można z niego korzystać z dowolnej aplikacji,
która korzysta z trwałego, przeszukiwalnego magazynu klucz-wartość z kategoriami
i tagami.

## Następne kroki

- [Czym jest Synapse?](/docs/getting-started/what-is-synapse)
- [Szybki start](/docs/getting-started/quick-start)
- [FAQ API](/docs/faq/api-faq)
