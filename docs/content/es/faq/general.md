---
title: "FAQ general"
slug: "general"
category: "faq"
summary: "Preguntas comunes sobre Synapse — qué es, cómo funciona, para quién es."
audience: ["human", "llm"]
tags: ["faq", "general", "intro"]
difficulty: "beginner"
updated: "2026-06-27"
---

# FAQ general

Preguntas comunes sobre Synapse.

## ¿Qué es Synapse?

Synapse es una API de memoria persistente para agentes LLM. Da a su asistente
de IA un cerebro permanente y consultable que sobrevive entre sesiones. En
lugar de olvidar todo al cerrar el chat, el LLM almacena y recupera memorias
vía una simple API HTTP.

**Más información:** [¿Qué es Synapse?](/docs/getting-started/what-is-synapse)

## ¿Para quién es Synapse?

- **Desarrolladores de agentes LLM** que necesitan estado persistente
- **Usuarios avanzados** que ejecutan LLMs locales con agentes personalizados
- **Equipos** que construyen asistentes de IA con memoria compartida
- **Ingenieros de automatización** que encadenan llamadas LLM entre sesiones

## ¿Synapse es gratuito?

Synapse está alojado en <https://synapse.schaefer.zone> y es gratuito para uso
personal. Para autoalojamiento, consulte el [repo](https://gitlab.com/schaefer-services/synapse).

## ¿En qué se diferencia Synapse de la memoria de ChatGPT?

| Característica | Memoria de ChatGPT | Synapse |
|---------|---------------|---------|
| Almacenamiento | Servidores de OpenAI | Su servidor |
| Acceso por API | No | Sí (REST + MCP) |
| Multi-tenant | No | Sí (minds) |
| Categorías personalizadas | No | Sí (8 categorías) |
| Búsqueda de texto completo | Limitada | FTS5 + semántica |
| Autoalojable | No | Sí |

## ¿Qué LLMs funcionan con Synapse?

Cualquier LLM que pueda hacer llamadas HTTP o usar MCP:

- Claude (Anthropic) — vía MCP o API directa
- GPT-4 / GPT-3.5 (OpenAI) — vía function calling + API
- Gemini (Google) — vía function calling + API
- Llama / Mistral (local) — vía integración personalizada
- Cualquier LLM vía el servidor MCP de Synapse

## ¿Necesito alojar Synapse yo mismo?

No. La versión alojada en <https://synapse.schaefer.zone> está disponible para
uso público. El autoalojamiento es opcional (para privacidad, personalización o
entornos aislados de red).

## ¿Cuántos datos puedo almacenar?

No hay límites estrictos en la versión alojada. Uso típico:

- 100-1000 memorias por mind
- 1-10 KB por memoria (campo content)
- Total: ~10 MB por mind

Para mayor escala, autoaloje.

## ¿Mis datos son privados?

Sí. Cada mind está aislado (consulte [Multi-Tenancy](/docs/concepts/multi-tenancy)).
Otros usuarios no pueden ver sus datos. El proveedor de alojamiento (Schäfer
Services) tiene acceso pero no revisa los datos de los usuarios.

Para máxima privacidad, autoaloje.

## ¿Puedo exportar mis datos?

Sí. Use `GET /memory/mind-export` para exportar todas las memorias como JSON.
Consulte [Backup y restauración](/docs/guides/backup-restore).

## ¿Qué pasa si pierdo mi Mind Key?

Los Mind Keys se muestran solo una vez al crearlos. Si se pierde:

1. Inicie sesión con su email/contraseña para obtener un JWT
2. Cree un nuevo mind vía `POST /minds`
3. Guarde el nuevo Mind Key
4. (Opcional) Elimine el mind antiguo vía `DELETE /minds/:id`

No podrá recuperar las memorias de un mind cuya clave se haya perdido.

## ¿Pueden varios agentes LLM compartir un mind?

Sí. Todos los agentes que usen el mismo Mind Key comparten los datos de ese
mind. Para trabajo multi-agente coordinado, consulte [Coordinación multi-agente](/docs/guides/multi-agent-coordination).

## ¿Synapse funciona sin conexión?

No, Synapse requiere conexión a internet con el servidor (ya sea alojado o
autoalojado). Para LLMs sin conexión, ejecute Synapse localmente.

## ¿Qué tan rápida es la búsqueda de memoria?

- Búsqueda por palabra clave FTS5: < 10ms para 1000 memorias
- Búsqueda semántica: 50-100ms para 1000 memorias
- Recall completo: < 50ms para 1000 memorias

Consulte [Búsqueda FTS5](/docs/concepts/fts5-search) para más detalles.

## ¿Puedo usar Synapse sin un LLM?

Sí. Synapse es una API genérica de memoria. Puede usarla desde cualquier
aplicación que se beneficie de almacenamiento persistente, buscable,
clave-valor con categorías y etiquetas.

## Próximos pasos

- [¿Qué es Synapse?](/docs/getting-started/what-is-synapse)
- [Quick Start](/docs/getting-started/quick-start)
- [FAQ de la API](/docs/faq/api-faq)
