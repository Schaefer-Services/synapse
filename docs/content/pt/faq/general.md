---
title: "FAQ geral"
slug: "general"
category: "faq"
summary: "Perguntas comuns sobre o Synapse — o que é, como funciona, para quem é."
audience: ["human", "llm"]
tags: ["faq", "general", "intro"]
difficulty: "beginner"
updated: "2026-06-27"
---

# FAQ geral

Perguntas comuns sobre o Synapse.

## O que é o Synapse?

O Synapse é uma API de memória persistente para agentes LLM. Ele dá ao seu
assistente de IA um cérebro permanente e pesquisável que sobrevive entre
sessões. Em vez de esquecer tudo quando o chat fecha, o LLM armazena e recupera
memórias via uma API HTTP simples.

**Saiba mais:** [O que é o Synapse?](/docs/getting-started/what-is-synapse)

## Para quem é o Synapse?

- **Desenvolvedores de agentes LLM** que precisam de estado persistente
- **Power users** rodando LLMs locais com agentes customizados
- **Equipes** construindo assistentes de IA com memória compartilhada
- **Engenheiros de automação** encadeando chamadas LLM entre sessões

## O Synapse é gratuito?

O Synapse está hospedado em <https://synapse.schaefer.zone> e é gratuito para
uso pessoal. Para auto-hospedagem, consulte o [repo](https://gitlab.com/schaefer-services/synapse).

## Como o Synapse difere da memória do ChatGPT?

| Recurso | Memória do ChatGPT | Synapse |
|---------|---------------------|---------|
| Armazenamento | Servidores OpenAI | Seu servidor |
| Acesso por API | Não | Sim (REST + MCP) |
| Multi-tenant | Não | Sim (minds) |
| Categorias personalizadas | Não | Sim (8 categorias) |
| Busca em texto completo | Limitada | FTS5 + semântica |
| Auto-hospedável | Não | Sim |

## Quais LLMs funcionam com o Synapse?

Qualquer LLM que consiga fazer chamadas HTTP ou usar MCP:

- Claude (Anthropic) — via MCP ou API direta
- GPT-4 / GPT-3.5 (OpenAI) — via function calling + API
- Gemini (Google) — via function calling + API
- Llama / Mistral (local) — via integração customizada
- Qualquer LLM via servidor MCP do Synapse

## Preciso hospedar o Synapse eu mesmo?

Não. A versão hospedada em <https://synapse.schaefer.zone> está disponível para
uso público. Auto-hospedagem é opcional (para privacidade, customização ou
ambientes air-gapped).

## Quanto de dado posso armazenar?

Não há limites rígidos na versão hospedada. Uso típico:

- 100-1000 memórias por mind
- 1-10 KB por memória (campo content)
- Total: ~10 MB por mind

Para escala maior, auto-hospede.

## Meus dados são privados?

Sim. Cada mind é isolado (consulte [Multi-tenancy](/docs/concepts/multi-tenancy)).
Outros usuários não podem ver seus dados. O provedor de hospedagem (Schaefer
Services) tem acesso, mas não visualiza dados de usuários.

Para privacidade máxima, auto-hospede.

## Posso exportar meus dados?

Sim. Use `GET /memory/mind-export` para exportar todas as memórias como JSON.
Consulte [Backup & Restore](/docs/guides/backup-restore).

## O que acontece se eu perder minha Mind Key?

Mind Keys são exibidas apenas uma vez na criação. Se perdidas:

1. Faça login com seu email/senha para obter um JWT
2. Crie um novo mind via `POST /minds`
3. Salve a nova Mind Key
4. (Opcional) Exclua o mind antigo via `DELETE /minds/:id`

Você não consegue recuperar memórias de um mind cuja key foi perdida.

## Múltiplos agentes LLM podem compartilhar um mind?

Sim. Todos os agentes usando a mesma Mind Key compartilham os dados daquele
mind. Para trabalho multi-agente coordenado, consulte [Coordenação multi-agente](/docs/guides/multi-agent-coordination).

## O Synapse funciona offline?

Não, o Synapse requer conexão com a internet ao servidor (hospedado ou
auto-hospedado). Para LLMs offline, rode o Synapse localmente.

## Quão rápida é a busca de memória?

- Busca por palavras-chave FTS5: < 10ms para 1000 memórias
- Busca semântica: 50-100ms para 1000 memórias
- Recall completo: < 50ms para 1000 memórias

Consulte [Busca FTS5](/docs/concepts/fts5-search) para detalhes.

## Posso usar o Synapse sem um LLM?

Sim. O Synapse é uma API genérica de memória. Você pode usá-lo em qualquer
aplicação que se beneficie de armazenamento key-value persistente e pesquisável
com categorias e tags.

## Próximos passos

- [O que é o Synapse?](/docs/getting-started/what-is-synapse)
- [Quick Start](/docs/getting-started/quick-start)
- [FAQ da API](/docs/faq/api-faq)
