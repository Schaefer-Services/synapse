---
title: "MCP di Continue.dev"
slug: "continue"
category: "mcp"
summary: "Hubungkan Synapse ke Continue.dev — asisten coding AI open-source untuk VS Code dan JetBrains."
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# MCP di Continue.dev

Continue.dev adalah asisten coding AI open-source untuk VS Code dan JetBrains
IDE. Dengan Synapse MCP, Continue mendapatkan memori persisten lintas sesi.

## Prasyarat

- VS Code atau JetBrains IDE
- Ekstensi Continue.dev terpasang
- Node.js 18+
- Mind Key Synapse Anda

## Pengaturan

### Langkah 1: Buka Konfigurasi Continue

Di VS Code atau JetBrains:

1. Buka sidebar ekstensi Continue
2. Klik ikon gear → "Open config.json"

Atau edit `~/.continue/config.json` langsung.

### Langkah 2: Tambahkan Synapse MCP Server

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

### Langkah 3: Muat Ulang Continue

Muat ulang jendela VS Code (Cmd+Shift+P → "Reload Window") atau mulai ulang IDE Anda.

## Verifikasi Berfungsi

Di chat Continue:

```
recall all my memories
```

Continue harus memanggil `memory_recall` dan merespons dengan memori tersimpan Anda.

## Pola Umum

### Konteks proyek

```
recalling project context for this codebase
```

Continue memanggil `memory_recall`, melihat memori proyek Anda, dan melanjutkan
pekerjaan dari tempat Anda berhenti.

### Pola review kode

```
search memories: "code review checklist"
```

Continue menemukan pola review kode tersimpan Anda dan menerapkannya.

### Memori pair programming

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

Continue menyimpannya sebagai memori `preference`.

## Troubleshooting

### MCP server tidak terhubung

1. Periksa `~/.continue/config.json` adalah JSON yang valid
2. Verifikasi Node.js: `node --version`
3. Periksa panel output Continue (View → Output → Continue)
4. Mulai ulang IDE

### Alat tidak muncul

- Verifikasi versi Continue mendukung MCP (≥ 0.9.x)
- Periksa env var `SYNAPSE_MIND_KEY` diatur dalam konfigurasi
- Cari error MCP di log Continue

## Langkah Berikutnya

- [Pengaturan Claude Desktop](/docs/mcp/claude-desktop)
- [Klien MCP Khusus](/docs/mcp/custom-client)
