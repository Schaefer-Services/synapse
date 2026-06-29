---
title: "FAQ Umum"
slug: "general"
category: "faq"
summary: "Pertanyaan umum tentang Synapse — apa itu, bagaimana cara kerjanya, untuk siapa."
audience: ["human", "llm"]
tags: ["faq", "general", "intro"]
difficulty: "beginner"
updated: "2026-06-27"
---

# FAQ Umum

Pertanyaan umum tentang Synapse.

## Apa itu Synapse?

Synapse adalah API memori persisten untuk agen LLM. API ini memberikan
asisten AI Anda otak permanen yang dapat dikueri yang bertahan di seluruh sesi.
Alih-alih melupakan semuanya saat chat ditutup, LLM menyimpan dan mengambil
memori melalui HTTP API sederhana.

**Pelajari lebih lanjut:** [Apa itu Synapse?](/docs/getting-started/what-is-synapse)

## Untuk siapa Synapse?

- **Pengembang agen LLM** yang membutuhkan state persisten
- **Power user** yang menjalankan LLM lokal dengan agen khusus
- **Tim** yang membangun asisten AI dengan memori bersama
- **Insinyur otomasi** yang merangkai pemanggilan LLM lintas sesi

## Apakah Synapse gratis?

Synapse di-host di <https://synapse.schaefer.zone> dan gratis untuk penggunaan pribadi.
Untuk self-hosting, lihat [repo](https://gitlab.com/schaefer-services/synapse).

## Bagaimana Synapse berbeda dari ChatGPT Memory?

| Fitur | ChatGPT Memory | Synapse |
|---------|---------------|---------|
| Penyimpanan | Server OpenAI | Server Anda |
| Akses API | Tidak | Ya (REST + MCP) |
| Multi-tenant | Tidak | Ya (minds) |
| Kategori khusus | Tidak | Ya (8 kategori) |
| Pencarian teks penuh | Terbatas | FTS5 + semantik |
| Dapat di-self-host | Tidak | Ya |

## LLM apa yang bekerja dengan Synapse?

LLM apa pun yang dapat melakukan panggilan HTTP atau menggunakan MCP:

- Claude (Anthropic) — melalui MCP atau API langsung
- GPT-4 / GPT-3.5 (OpenAI) — melalui function calling + API
- Gemini (Google) — melalui function calling + API
- Llama / Mistral (lokal) — melalui integrasi khusus
- LLM apa pun melalui Synapse MCP server

## Apakah saya perlu meng-host Synapse sendiri?

Tidak. Versi hosted di <https://synapse.schaefer.zone> tersedia untuk
penggunaan publik. Self-hosting opsional (untuk privasi, kustomisasi, atau
lingkungan air-gapped).

## Berapa banyak data yang dapat saya simpan?

Tidak ada batasan keras pada versi hosted. Penggunaan tipikal:

- 100-1000 memori per mind
- 1-10 KB per memori (field content)
- Total: ~10 MB per mind

Untuk skala yang lebih besar, lakukan self-host.

## Apakah data saya privat?

Ya. Setiap mind terisolasi (lihat [Multi-Tenancy](/docs/concepts/multi-tenancy)).
Pengguna lain tidak dapat melihat data Anda. Penyedia hosting (Schäfer Services)
memiliki akses tetapi tidak melihat data pengguna.

Untuk privasi maksimum, lakukan self-host.

## Bisakah saya mengekspor data saya?

Ya. Gunakan `GET /memory/mind-export` untuk mengekspor semua memori sebagai JSON. Lihat
[Backup & Restore](/docs/guides/backup-restore).

## Apa yang terjadi jika saya kehilangan Mind Key?

Mind Key hanya ditampilkan sekali saat pembuatan. Jika hilang:

1. Login dengan email/kata sandi Anda untuk mendapatkan JWT
2. Buat mind baru melalui `POST /minds`
3. Simpan Mind Key baru
4. (Opsional) Hapus mind lama melalui `DELETE /minds/:id`

Anda tidak dapat memulihkan memori dari mind yang key-nya hilang.

## Bisakah beberapa agen LLM berbagi satu mind?

Ya. Semua agen yang menggunakan Mind Key yang sama berbagi data mind tersebut. Untuk
kerja multi-agen yang terkoordinasi, lihat [Koordinasi Multi-Agent](/docs/guides/multi-agent-coordination).

## Apakah Synapse bekerja offline?

Tidak, Synapse memerlukan koneksi internet ke server (baik hosted atau
self-hosted). Untuk LLM offline, jalankan Synapse secara lokal.

## Seberapa cepat pencarian memori?

- Pencarian kata kunci FTS5: < 10ms untuk 1000 memori
- Pencarian semantik: 50-100ms untuk 1000 memori
- Recall penuh: < 50ms untuk 1000 memori

Lihat [Pencarian FTS5](/docs/concepts/fts5-search) untuk detail.

## Bisakah saya menggunakan Synapse tanpa LLM?

Ya. Synapse adalah API memori generik. Anda dapat menggunakannya dari aplikasi
apa pun yang mendapat manfaat dari penyimpanan key-value persisten yang dapat
dicari dengan kategori dan tag.

## Langkah Berikutnya

- [Apa itu Synapse?](/docs/getting-started/what-is-synapse)
- [Quick Start](/docs/getting-started/quick-start)
- [FAQ API](/docs/faq/api-faq)
