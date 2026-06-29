---
title: "Cursor'da MCP"
slug: "cursor"
category: "mcp"
summary: "Kodlama oturumları arasında kalıcı proje belleği için Synapse'i Cursor IDE'ye bağlayın."
audience: ["human"]
tags: ["mcp", "cursor", "ide", "coding"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# Cursor'da MCP

Cursor, VS Code tabanlı AI destekli bir IDE'dir. Synapse MCP ile Cursor, oturumlar arasında kalıcı bellek kazanır — proje kararlarınızı, kod tabanı desenlerinizi ve geçmiş hata ayıklama oturumlarınızı hatırlar.

## Önkoşullar

- Cursor IDE yüklü (<https://cursor.com>)
- Node.js 18+
- Synapse Mind Key'iniz

## Kurulum

### Adım 1: Cursor Ayarlarını Açın

Cursor'da:

1. Ayarları açın (macOS'ta Cmd+, Windows/Linux'ta Ctrl+,)
2. "MCP" arayın veya `Cursor Settings → MCP Servers`'a gidin

### Adım 2: Synapse MCP Sunucusu Ekleyin

"Add MCP Server"a tıklayın ve yapılandırın:

| Alan | Değer |
|-------|-------|
| Name | `synapse` |
| Type | `stdio` |
| Command | `npx -y synapse-mcp-api@latest` |
| Env | `SYNAPSE_MIND_KEY=mk_YOUR_KEY, SYNAPSE_URL=https://synapse.schaefer.zone` |

### Adım 3: config.json'ı doğrudan düzenle (alternatif)

Cursor MCP yapılandırmasını `~/.cursor/config.json`'da saklar:

```json
{
  "mcpServers": {
    "synapse": {
      "command": "npx",
      "args": ["-y", "synapse-mcp-api@latest"],
      "env": {
        "SYNAPSE_MIND_KEY": "mk_YOUR_MIND_KEY_HERE",
        "SYNAPSE_URL": "https://synapse.schaefer.zone"
      }
    }
  }
}
```

### Adım 4: Cursor'ı Yeniden Başlatın

Cursor'ı tamamen yeniden başlatın (macOS'ta Cmd+Q ve yeniden açın).

## Çalıştığını Doğrula

Cursor'ın sohbet panelinde (Cmd+L):

```
recall all my memories
```

Cursor `memory_recall` çağırmalı ve sakladığınız belleklerle yanıt vermelidir.

## Yaygın Desenler

### Proje onboarding

Yeni bir proje açarken:

```
recalling project context — what do I know about this codebase?
```

Cursor `memory_recall` çağırır ve kaldığınız yerden devam eder.

### Mimari kararlar

```
store this decision: "Using Fastify instead of Express for this project
because of schema validation. Date: 2026-06-27."
```

Cursor bunu `high` öncelikli bir `project` belleği olarak saklar.

### Hata ayıklama geçmişi

```
what bugs have I hit in this codebase?
```

Cursor `mistake` belleklerini arar ve geçmiş düzeltmeleri hatırlatır.

### Oturumlar arası kod desenleri

```
search memories: "authentication pattern"
```

Cursor daha önce yaptığınız kimlik doğrulama uygulamaları hakkındaki bellekleri bulur.

## Sorun Giderme

### MCP sunucusu bağlanmıyor

1. Node.js'i doğrulayın: `node --version` (≥ 18)
2. MCP sunucusunu test edin: `npx -y synapse-mcp-api@latest` (hatasız başlamalı)
3. Cursor'ın MCP loglarını kontrol edin (View → Output → MCP)
4. Cursor'ı tamamen yeniden başlatın

### Araçlar görünmüyor

- `~/.cursor/config.json`'un geçerli JSON olduğunu kontrol edin
- `SYNAPSE_MIND_KEY` env değişkeninin ayarlandığını doğrulayın
- Cursor sürümünün MCP'yi desteklediğini kontrol edin (≥ 0.42)

### Mind Key geçersiz

```bash
# Test your Mind Key directly
curl -H "Authorization: Bearer mk_YOUR_KEY" \
     https://synapse.schaefer.zone/memory/recall
```

## Sonraki Adımlar

- [Claude Desktop Kurulumu](/docs/mcp/claude-desktop)
- [Continue.dev Kurulumu](/docs/mcp/continue)
- [Kalıcı LLM Ajanı Rehberi](/docs/guides/persistent-llm-agent)
