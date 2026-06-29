---
title: "Continue.dev में MCP"
slug: "continue"
category: "mcp"
summary: "Synapse को Continue.dev से कनेक्ट करें — VS Code और JetBrains के लिए ओपन-सोर्स AI कोडिंग सहायक।"
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# Continue.dev में MCP

Continue.dev VS Code और JetBrains IDEs के लिए एक ओपन-सोर्स AI कोडिंग सहायक है। Synapse MCP के साथ, Continue सत्रों में परसिस्टेंट मेमोरी प्राप्त करता है।

## पूर्वापेक्षाएँ

- VS Code या JetBrains IDE
- Continue.dev एक्सटेंशन इंस्टॉल
- Node.js 18+
- आपकी Synapse Mind Key

## सेटअप

### चरण 1: Continue कॉन्फ़िग खोलें

VS Code या JetBrains में:

1. Continue एक्सटेंशन साइडबार खोलें
2. गियर आइकन पर क्लिक करें → "Open config.json"

या सीधे `~/.continue/config.json` एडिट करें।

### चरण 2: Synapse MCP Server जोड़ें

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

### चरण 3: Continue रीलोड करें

VS Code विंडो रीलोड करें (Cmd+Shift+P → "Reload Window") या अपना IDE पुनः आरंभ करें।

## सत्यापित करें कि यह काम करता है

Continue चैट में:

```
recall all my memories
```

Continue को `memory_recall` कॉल करना चाहिए और आपकी संग्रहीत मेमोरीज़ के साथ प्रतिक्रिया देनी चाहिए।

## सामान्य पैटर्न

### प्रोजेक्ट संदर्भ

```
recalling project context for this codebase
```

Continue `memory_recall` कॉल करता है, आपकी प्रोजेक्ट मेमोरीज़ देखता है, और जहाँ छोड़ा था वहाँ काम जारी रखता है।

### कोड समीक्षा पैटर्न

```
search memories: "code review checklist"
```

Continue आपकी संग्रहीत कोड समीक्षा पैटर्न ढूँढता है और उन्हें लागू करता है।

### पेयर प्रोग्रामिंग मेमोरी

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

Continue इसे `preference` मेमोरी के रूप में स्टोर करता है।

## समस्या निवारण

### MCP server कनेक्ट नहीं हो रहा

1. जाँचें कि `~/.continue/config.json` वैध JSON है
2. Node.js सत्यापित करें: `node --version`
3. Continue के आउटपुट पैनल की जाँच करें (View → Output → Continue)
4. IDE पुनः आरंभ करें

### टूल दिखाई नहीं दे रहे

- सत्यापित करें कि Continue संस्करण MCP का समर्थन करता है (≥ 0.9.x)
- जाँचें कि कॉन्फ़िग में `SYNAPSE_MIND_KEY` env var सेट है
- Continue के लॉग में MCP त्रुटियाँ देखें

## अगले कदम

- [Claude Desktop Setup](/docs/mcp/claude-desktop)
- [Custom MCP Client](/docs/mcp/custom-client)
