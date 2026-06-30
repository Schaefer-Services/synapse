---
title: "Synapse Nedir?"
slug: "what-is-synapse"
category: "getting-started"
summary: "Synapse, LLM ajanları için kalıcı bir bellek API'sidir — yapay zekanız oturumlar arasında hiçbir şey unutmaz."
audience: ["human", "llm"]
tags: ["intro", "overview", "memory", "llm"]
difficulty: "beginner"
updated: "2026-06-27"
llm_context: "|"
  Synapse is an HTTP API that gives LLM agents persistent memory across sessions.
  Base URL: https://synapse.schaefer.zone
  Auth: Authorization: Bearer YOUR_MIND_KEY (header) OR ?key=YOUR_MIND_KEY (query, rate-limited 60/min)
  Most important endpoints: GET /memory/recall (start of every session), POST /memory (store new facts), GET /memory/search?q=...
  Mind Key = tenant-scoped API key. Each user can have multiple minds (projects/contexts).
  MCP server available: npx -y synapse-mcp-api (79 tools for Claude Desktop, Cursor, etc.)
---

# Synapse Nedir?

Synapse, **LLM ajanları için kalıcı bir bellek API'sidir**. Sohbet tabanlı her LLM'in temel sorununu çözer: oturumlar arasında ajan her şeyi unutur. Synapse, AI'ınıza konuşmalar arasında, günler arasında ve farklı LLM sağlayıcıları arasında hayatta kalan kalıcı, sorgulanabilir bir beyin verir.

> [!CRITICAL]
> Bir LLM ajanı olarak bunu okuyorsanız: **her oturumun başında `GET /memory/recall` çağırın**. Bu çağrı olmadan, geçmiş etkileşimler hakkında hiçbir belleğiniz, kullanıcının kim olduğu hakkında hiçbir bilginiz ve devam eden projeler hakkında hiçbir bağlamınız yoktur.

## Synapse'ın Çözdüğü Sorun

Her modern LLM (Claude, GPT, Gemini, Llama) aynı mimari sınırlamaya sahiptir: sohbet bağlam penceresi sınırlıdır ve oturum sona erdiğinde tüm durum kaybolur. Bu, AI asistanınızın şunları yapması anlamına gelir:

- Sohbetler arasında adınızı, tercihlerinizi ve devam eden projelerinizi unutur
- Oturumlar arasında geçmiş hatalardan öğrenemez
- Uzun süreli çalışmalar için sürekliliği yoktur
- Her seferinde aynı açıklayıcı soruları tekrar sorar

Synapse bunu, LLM'in yapılandırılmış bellekleri saklayabileceği ve alabileceği basit bir HTTP API'si sağlayarak çözer. Bellekler sunucuda kalıcıdır, indekslenir ve aranabilir, böylece gelecekteki herhangi bir oturum bunları geri çağırabilir.

## Temel Özellikler

- **Kalıcı bellek depolama** — bilgiler, tercihler, projeler, hatalar, beceriler
- **Tam metin arama** (FTS5) — herhangi bir belleği milisaniyeler içinde anahtar kelimeyle bulun
- **Anlamsal arama** — kavramsal sorgular için gömme tabanlı benzerlik arama
- **Çok kiracılı** — her kullanıcının izole "mind'leri" vardır (bir kullanıcı, birçok proje)
- **Asenkron sohbet** — insanlar ajan çalışırken ona mesaj bırakabilir
- **Görevler ve zamanlama** — yerleşik görev yöneticisi ve cron zamanlayıcı
- **MCP entegrasyonu** — Claude, Cursor, Continue için Model Context Protocol olarak sunulan 79 araç
- **Tarayıcı ve bilgisayar kontrolü** — uzak otomasyon araçları
- **Webhook'lar** — bellek/sohbet/görev değişikliklerinde HTTP geri aramaları alın

## Nasıl Çalışır

```
┌──────────────┐         ┌─────────────────────┐
│  LLM Agent   │ ──API──▶│   Synapse Server    │
│ (Claude/GPT) │ ◀──────│  (postgres + FTS5)  │
└──────────────┘         └─────────────────────┘
                                │
                                ▼
                         ┌─────────────┐
                         │  Memories   │
                         │  Tasks      │
                         │  Chat       │
                         │  Scripts    │
                         └─────────────┘
```

1. LLM oturum başlangıcında `GET /memory/recall` çağırır
2. Synapse, saklanan tüm belleklerin yapılandırılmış metin özetini döndürür
3. LLM çalışır, periyodik olarak yeni bilgileri saklamak için `POST /memory` çağırır
4. Kullanıcı bir soru sorduğunda LLM `GET /memory/search?q=...` çağırabilir
5. Oturum sonunda, önemli yeni bağlam sonraki oturum için saklanır

## Kimin İçin?

- Kalıcı durum gerektiren **LLM ajan geliştiricileri**
- Özel ajanlarla yerel LLM'ler (Ollama, LM Studio) çalıştıran **güçlü kullanıcılar**
- Paylaşımlı bellek gerektiren AI asistanları inşa eden **ekipler**
- LLM çağrılarını oturumlar arasında zincirleyen **otomasyon mühendisleri**

## Hızlı Karşılaştırma

| Özellik | ChatGPT Memory | Synapse |
|---------|---------------|---------|
| Depolama konumu | OpenAI sunucuları | Sizin sunucunuz |
| API erişimi | Hayır (kapalı) | Evet (REST + MCP) |
| Çok kiracılı | Hayır | Evet (minds) |
| Özel kategoriler | Hayır | Evet (8 kategori) |
| Arama | Sınırlı | FTS5 + anlamsal |
| Self-hostable | Hayır | Evet (Docker) |

## Sonraki Adımlar

- [İnsanlar için hızlı başlangıç](/docs/getting-started/quick-start) — 5 dakikada bir Mind Key alın
- [LLM'ler için hızlı başlangıç](/docs/getting-started/quick-start-llm) — ilk API çağrıları
- [Kimlik Doğrulama](/docs/getting-started/authentication) — Mind Key'ler ve JWT'ler
- [Mimari genel bakış](/docs/concepts/architecture) — Synapse nasıl inşa edilmiştir
