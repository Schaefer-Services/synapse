---
title: "Continue.dev'de MCP"
slug: "continue"
category: "mcp"
summary: "Synapse'i Continue.dev'e bağlayın — VS Code ve JetBrains için açık kaynaklı AI kodlama asistanı."
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# Continue.dev'de MCP

Continue.dev, VS Code ve JetBrains IDE'leri için açık kaynaklı bir AI kodlama asistanıdır. Synapse MCP ile Continue, oturumlar arasında kalıcı bellek kazanır.

## Önkoşullar

- VS Code veya JetBrains IDE
- Continue.dev uzantısı yüklü
- Node.js 18+
- Synapse Mind Key'iniz

## Kurulum

### Adım 1: Continue Yapılandırmasını Açın

VS Code veya JetBrains'te:

1. Continue uzantısı kenar çubuğunu açın
2. Dişli simgesine tıklayın → "Open config.json"

Veya `~/.continue/config.json` dosyasını doğrudan düzenleyin.

### Adım 2: Synapse MCP Sunucusu Ekleyin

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

### Adım 3: Continue'u Yeniden Yükleyin

VS Code penceresini yeniden yükleyin (Cmd+Shift+P → "Reload Window") veya IDE'nizi yeniden başlatın.

## Çalıştığını Doğrula

Continue sohbetinde:

```
recall all my memories
```

Continue `memory_recall` çağırmalı ve sakladığınız belleklerle yanıt vermelidir.

## Yaygın Desenler

### Proje bağlamı

```
recalling project context for this codebase
```

Continue `memory_recall` çağırır, proje belleklerinizi görür ve kaldığınız yerden devam eder.

### Kod inceleme desenleri

```
search memories: "code review checklist"
```

Continue sakladığınız kod inceleme desenlerini bulur ve uygular.

### Eşli programlama belleği

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

Continue bunu bir `preference` belleği olarak saklar.

## Sorun Giderme

### MCP sunucusu bağlanmıyor

1. `~/.continue/config.json`'un geçerli JSON olduğunu kontrol edin
2. Node.js'i doğrulayın: `node --version`
3. Continue'un çıktı panelini kontrol edin (View → Output → Continue)
4. IDE'yi yeniden başlatın

### Araçlar görünmüyor

- Continue sürümünün MCP'yi desteklediğini doğrulayın (≥ 0.9.x)
- Yapılandırmada `SYNAPSE_MIND_KEY` env değişkeninin ayarlandığını kontrol edin
- Continue'un loglarında MCP hatalarını arayın

## Sonraki Adımlar

- [Claude Desktop Kurulumu](/docs/mcp/claude-desktop)
- [Özel MCP İstemcisi](/docs/mcp/custom-client)
