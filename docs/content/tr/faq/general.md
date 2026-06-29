---
title: "Genel SSS"
slug: "general"
category: "faq"
summary: "Synapse hakkında yaygın sorular — nedir, nasıl çalışır, kimin içindir."
audience: ["human", "llm"]
tags: ["faq", "general", "intro"]
difficulty: "beginner"
updated: "2026-06-27"
---

# Genel SSS

Synapse hakkında yaygın sorular.

## Synapse nedir?

Synapse, LLM ajanları için kalıcı bir bellek API'sidir. AI asistanınıza oturumlar arasında hayatta kalan kalıcı, sorgulanabilir bir beyin verir. Sohbet kapandığında her şeyi unutmak yerine, LLM basit bir HTTP API'si üzerinden bellek saklar ve alır.

**Daha fazla bilgi:** [Synapse Nedir?](/docs/getting-started/what-is-synapse)

## Synapse kimin içindir?

- Kalıcı durum gerektiren **LLM ajan geliştiricileri**
- Özel ajanlarla yerel LLM çalıştıran **güçlü kullanıcılar**
- Paylaşımlı bellekle AI asistanları inşa eden **ekipler**
- LLM çağrılarını oturumlar arasında zincirleyen **otomasyon mühendisleri**

## Synapse ücretsiz mi?

Synapse <https://synapse.schaefer.zone> adresinde barındırılır ve kişisel kullanım için ücretsizdir. Self-hosting için bkz. [repo](https://gitlab.com/schaefer-services/synapse).

## Synapse, ChatGPT Memory'den nasıl farklı?

| Özellik | ChatGPT Memory | Synapse |
|---------|---------------|---------|
| Depolama | OpenAI sunucuları | Sizin sunucunuz |
| API erişimi | Hayır | Evet (REST + MCP) |
| Çok kiracılı | Hayır | Evet (minds) |
| Özel kategoriler | Hayır | Evet (8 kategori) |
| Tam metin arama | Sınırlı | FTS5 + anlamsal |
| Self-hostable | Hayır | Evet |

## Hangi LLM'ler Synapse ile çalışır?

HTTP çağrısı yapabilen veya MCP kullanabilen herhangi bir LLM:

- Claude (Anthropic) — MCP veya doğrudan API ile
- GPT-4 / GPT-3.5 (OpenAI) — function calling + API ile
- Gemini (Google) — function calling + API ile
- Llama / Mistral (yerel) — özel entegrasyon ile
- Synapse MCP sunucusu üzerinden herhangi bir LLM

## Synapse'i kendim host etmem gerekiyor mu?

Hayır. <https://synapse.schaefer.zone> adresindeki barındırılan sürüm herkese açık kullanım için mevcuttur. Self-hosting isteğe bağlıdır (gizlilik, özelleştirme veya air-gapped ortamlar için).

## Ne kadar veri saklayabilirim?

Barındırılan sürümde sabit sınır yoktur. Tipik kullanım:

- Mind başına 100-1000 bellek
- Bellek başına 1-10 KB (içerik alanı)
- Toplam: mind başına ~10 MB

Daha büyük ölçek için self-host edin.

## Verilerim gizli mi?

Evet. Her mind izoledir (bkz. [Çok Kiracılılık](/docs/concepts/multi-tenancy)). Diğer kullanıcılar verilerinizi göremez. Barındırma sağlayıcısı (Schäfer Services) erişebilir ama kullanıcı verilerini görmez.

Maksimum gizlilik için self-host edin.

## Verilerimi dışa aktarabilir miyim?

Evet. Tüm bellekleri JSON olarak dışa aktarmak için `GET /memory/mind-export` kullanın. Bkz. [Yedekleme & Geri Yükleme](/docs/guides/backup-restore).

## Mind Key'imi kaybedersem ne olur?

Mind Key'ler oluşturmada yalnızca bir kez gösterilir. Kaybedilirse:

1. JWT almak için e-posta/parolanızla giriş yapın
2. `POST /minds` ile yeni bir mind oluşturun
3. Yeni Mind Key'i kaydedin
4. (İsteğe bağlı) Eski mind'i `DELETE /minds/:id` ile silin

Anahtarı kaybedilen bir mind'in belleklerini kurtaramazsınız.

## Birden çok LLM ajanı bir mind paylaşabilir mi?

Evet. Aynı Mind Key'i kullanan tüm ajanlar o mind'in verilerini paylaşır. Koordineli çok ajanlı çalışma için bkz. [Çok Ajan Koordinasyonu](/docs/guides/multi-agent-coordination).

## Synapse çevrimdışı çalışır mı?

Hayır, Synapse sunucuya (barındırılan veya self-hosted) internet bağlantısı gerektirir. Çevrimdışı LLM'ler için Synapse'i yerel olarak çalıştırın.

## Bellek arama ne kadar hızlı?

- FTS5 anahtar kelime arama: 1000 bellek için < 10ms
- Anlamsal arama: 1000 bellek için 50-100ms
- Tam geri çağırma: 1000 bellek için < 50ms

Detaylar için bkz. [FTS5 Arama](/docs/concepts/fts5-search).

## Synapse'i LLM olmadan kullanabilir miyim?

Evet. Synapse genel amaçlı bir bellek API'sidir. Kalıcı, aranabilir, kategoriler ve etiketlerle anahtar-değer depolamasından yararlanan herhangi bir uygulamadan kullanabilirsiniz.

## Sonraki Adımlar

- [Synapse Nedir?](/docs/getting-started/what-is-synapse)
- [Hızlı Başlangıç](/docs/getting-started/quick-start)
- [API SSS](/docs/faq/api-faq)
