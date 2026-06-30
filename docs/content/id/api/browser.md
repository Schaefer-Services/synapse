---
title: "Browser Proxy"
slug: "browser"
category: "api"
summary: "Layanan otomasi browser — container Docker terpisah pada port 13000 untuk kontrol browser headless."
audience: ["human", "llm"]
tags: ["api", "browser", "automation", "playwright"]
difficulty: "advanced"
updated: "2026-06-27"
llm_context: "|"
  Browser Proxy is a SEPARATE Docker service (port 13000), NOT a Synapse endpoint.
  Synapse endpoints do NOT include /browser/* paths.
  For browser automation, use the MCP browser_new tool OR connect to the browser-proxy service directly.
  Synapse MCP exposes browser tools (browser_new, browser_navigate, browser_click, etc.)
---

# Browser Proxy

Browser Proxy adalah **layanan Docker terpisah** yang menyediakan otomasi
browser headless melalui Playwright. Layanan ini BUKAN bagian langsung dari API
Synapse — endpoint Synapse tidak menyertakan path `/browser/*`.

## Arsitektur

```
┌──────────────┐                ┌──────────────────┐
│  Synapse API │                │  Browser Proxy   │
│  port 12800  │                │  port 13000      │
│              │                │  (Playwright)    │
└──────────────┘                └──────────────────┘
       ▲                                ▲
       │                                │
       └──────────┌─────────────┐──────┘
                  │  MCP Server │
                  │  port 13100 │
                  └─────────────┘
```

## Metode Akses

### Metode 1: Melalui Synapse MCP Server (disarankan)

Synapse MCP server mengekspos alat browser sebagai alat MCP. Gunakan ini untuk
otomasi browser berbasis LLM:

```json
// Claude Desktop config
{
  "mcpServers": {
    "synapse": {
      "command": "npx",
      "args": ["-y", "synapse-mcp-api@latest"],
      "env": {
        "SYNAPSE_MIND_KEY": "mk_...",
        "SYNAPSE_URL": "https://synapse.schaefer.zone"
      }
    }
  }
}
```

Alat browser MCP yang tersedia:

- `browser_new` — membuka tab browser baru
- `browser_navigate` — menavigasi ke URL
- `browser_click` — mengklik elemen
- `browser_type` — mengetik teks ke dalam field
- `browser_screenshot` — menangkap tangkapan layar
- `browser_close` — menutup tab
- (dan lainnya — lihat [Integrasi MCP](/docs/mcp/what-is-mcp))

### Metode 2: Akses Browser Proxy Langsung

Untuk integrasi non-MCP, hubungkan langsung ke layanan browser-proxy:

```bash
# Health check
curl http://browser-proxy.schaefer.zone:13000/health

# Membuka halaman
curl -X POST http://browser-proxy.schaefer.zone:13000/navigate \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}'
```

## Kasus Penggunaan Umum

### Web scraping

```python
# Via MCP (Claude Desktop)
"Use browser_navigate to open https://news.ycombinator.com, 
 then extract the top 10 story titles."
```

### Otomasi form

```python
# Via MCP
"Use browser_navigate to open the login page,
 browser_type to fill username and password,
 browser_click to submit the form."
```

### Tangkapan tangkapan layar

```python
# Via MCP
"Take a screenshot of https://example.com and save it."
```

## Layanan Terkait

| Layanan | Port | Tujuan |
|---------|------|---------|
| Synapse API | 12800 | Memori, chat, tugas |
| Synapse MCP | 13100 | MCP server (79 alat) |
| Browser Proxy | 13000 | Otomasi browser headless |
| SSH Proxy | 12900 | Akses SSH ke mesin remote |

## Langkah Berikutnya

- [Integrasi MCP](/docs/mcp/what-is-mcp) — cara menggunakan alat browser via MCP
- [Computer Control API](/docs/api/computers) — untuk otomasi GUI pada mesin terdaftar
