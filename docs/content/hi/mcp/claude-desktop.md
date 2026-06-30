---
title: "Claude Desktop में MCP"
slug: "claude-desktop"
category: "mcp"
summary: "Synapse को Claude Desktop से 2 मिनट में कनेक्ट करें। Claude को नेटिव रूप से 79 Synapse टूल मिलते हैं।"
audience: ["human", "llm"]
tags: ["mcp", "claude", "desktop", "integration"]
difficulty: "beginner"
updated: "2026-06-27"
llm_context: "|"
  Config file: ~/Library/Application Support/Claude/claude_desktop_config.json (macOS)
               %APPDATA%\Claude\claude_desktop_config.json (Windows)
  MCP server command: npx -y synapse-mcp-api@latest
  Env vars: SYNAPSE_MIND_KEY (required), SYNAPSE_URL (optional, default https://synapse.schaefer.zone)
  After config: restart Claude Desktop, check for 🔌 icon with "79 tools"
  Test: type "memory_recall aufrufen" in a new chat
  Troubleshooting: Node.js ≥ 18, check Mind Key, see /docs/mcp/troubleshooting
---

# Claude Desktop में MCP

Claude Desktop Anthropic का macOS और Windows के लिए डेस्कटॉप ऐप है। Synapse
MCP server कॉन्फ़िगर करने के साथ, Claude सभी 79 Synapse टूल तक नेटिव पहुँच प्राप्त
करता है — यह मेमोरीज़ स्टोर कर सकता है, उन्हें रिकॉल कर सकता है, कार्य प्रबंधित कर सकता
है, आपसे चैट कर सकता है, और बहुत कुछ।

## पूर्वापेक्षाएँ

- Claude Desktop ऐप (macOS या Windows)
- Node.js 18+ इंस्टॉल (`node --version`)
- आपकी Synapse Mind Key

## चरण 1: कॉन्फ़िग फ़ाइल खोलें

- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`

यदि फ़ाइल मौजूद नहीं है, तो इसे बनाएँ।

## चरण 2: Synapse MCP Server जोड़ें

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

> [!TIP]
> यदि आपके पास पहले से अन्य MCP servers कॉन्फ़िगर हैं, तो बस `"synapse"`
> ब्लॉक को मौजूदा `"mcpServers"` ऑब्जेक्ट के अंदर जोड़ें।

## चरण 3: Claude Desktop पुनः आरंभ करें

1. Claude Desktop पूरी तरह से बंद करें (macOS पर Cmd+Q, केवल विंडो बंद न करें)
2. Claude Desktop फिर से खोलें
3. नई चैट शुरू करें
4. नीचे-बाएँ 🔌 प्लग आइकन की तलाश करें — इसमें "79 tools" लिखा होना चाहिए

## चरण 4: इसे टेस्ट करें

नई चैट में टाइप करें:

```
memory_recall aufrufen
```

Claude को `memory_recall` टूल कॉल करना चाहिए और आपकी संग्रहीत मेमोरीज़ के साथ सारांश के साथ प्रतिक्रिया देनी चाहिए (या यदि आपका mind खाली है तो "No memories yet")।

## उपलब्ध टूल (चयन)

| टूल | विवरण |
|------|-------------|
| `memory_recall` | सभी मेमोरीज़ रिकॉल करें |
| `memory_store` | नई मेमोरी स्टोर करें |
| `memory_search` | मेमोरीज़ खोजें |
| `task_list` | कार्य सूचीबद्ध करें |
| `task_create` | कार्य बनाएँ |
| `chat_poll` | नए संदेशों की जाँच करें |
| `chat_reply` | संदेश का उत्तर दें |
| `browser_new` | ब्राउज़र टैब खोलें |
| `computer_list` | पंजीकृत कंप्यूटर सूचीबद्ध करें |

पूरी सूची: [What is MCP?](/docs/mcp/what-is-mcp)

## समस्या निवारण

### Claude Desktop में कोई टूल दिखाई नहीं देता

1. Node.js संस्करण सत्यापित करें: `node --version` (≥ 18 होना चाहिए)
2. जाँचें कि कॉन्फ़िग फ़ाइल वैध JSON है (कोई ट्रेलिंग कॉमा नहीं)
3. Claude Desktop पूरी तरह पुनः आरंभ करें (Cmd+Q, केवल बंद नहीं)
4. Claude Desktop लॉग जाँचें: `~/Library/Logs/Claude/mcp.log` (macOS)

### "Mind Key invalid" त्रुटि

- सत्यापित करें कि `SYNAPSE_MIND_KEY` `mk_` से शुरू होता है
- `POST /minds` के माध्यम से नई कुंजी प्राप्त करें (`/login` से JWT की आवश्यकता)
- JSON में कुंजी के चारों ओर कोई उद्धरण नहीं

### npx नहीं मिला

- Node.js 18+ इंस्टॉल करें: <https://nodejs.org/>
- इंस्टॉल के बाद टर्मिनल पुनः आरंभ करें
- Homebrew के साथ macOS पर: `brew install node`

### टूल दिखाई देते हैं लेकिन कॉल विफल होते हैं

- जाँचें कि `SYNAPSE_URL` पहुँच योग्य है: `curl https://synapse.schaefer.zone/health`
- सत्यापित करें कि आपकी Mind Key काम करती है: `curl -H "Authorization: Bearer mk_..." https://synapse.schaefer.zone/memory/recall`
- [MCP Troubleshooting](/docs/mcp/troubleshooting) देखें

## टूल प्रोफाइल (टोकन बचाएँ)

यदि आप किसी छोटे LLM का उपयोग कर रहे हैं या संदर्भ टोकन बचाना चाहते हैं, तो टूल प्रोफाइल सेट करें:

```json
{
  "mcpServers": {
    "synapse": {
      "command": "npx",
      "args": ["-y", "synapse-mcp-api@latest"],
      "env": {
        "SYNAPSE_MIND_KEY": "mk_...",
        "SYNAPSE_URL": "https://synapse.schaefer.zone",
        "MCP_PROFILE": "standard"
      }
    }
  }
}
```

प्रोफाइल: `minimal` (8 टूल), `standard` (25), `full` (119, डिफ़ॉल्ट)।

## अगले कदम

- [Claude Code Setup](/docs/mcp/claude-code)
- [Cursor Setup](/docs/mcp/cursor)
- [MCP Troubleshooting](/docs/mcp/troubleshooting)
