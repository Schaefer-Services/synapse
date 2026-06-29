---
title: "MCP في Continue.dev"
slug: "continue"
category: "mcp"
summary: "اربط Synapse بـ Continue.dev — مساعد برمجة ذكي مفتوح المصدر لـ VS Code و JetBrains."
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# MCP في Continue.dev

Continue.dev مساعد برمجة ذكي مفتوح المصدر لـ VS Code و JetBrains
IDEs. مع Synapse MCP، يكتسب Continue ذاكرة دائمة عبر الجلسات.

## المتطلبات المسبقة

- VS Code أو JetBrains IDE
- امتداد Continue.dev مثبت
- Node.js 18+
- Mind Key الخاص بـ Synapse

## الإعداد

### الخطوة 1: افتح إعداد Continue

في VS Code أو JetBrains:

1. افتح الشريط الجانبي لامتداد Continue
2. انقر أيقونة الترس → "Open config.json"

أو حرّر `~/.continue/config.json` مباشرة.

### الخطوة 2: أضف خادم Synapse MCP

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

### الخطوة 3: أعد تحميل Continue

أعد تحميل نافذة VS Code (Cmd+Shift+P → "Reload Window") أو أعد تشغيل IDE.

## تحقق أنه يعمل

في دردشة Continue:

```
recall all my memories
```

يجب أن يستدعي Continue `memory_recall` ويرد بذكرياتك المخزّنة.

## الأنماط الشائعة

### سياق المشروع

```
recalling project context for this codebase
```

يستدعي Continue `memory_recall`، يرى ذكريات مشروعك، ويواصل
العمل من حيث توقفت.

### أنماط مراجعة الكود

```
search memories: "code review checklist"
```

يجد Continue أنماط مراجعة الكود المخزّنة ويطبّقها.

### ذاكرة البرمجة الزوجية

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

يخزّنها Continue كذاكرة `preference`.

## استكشاف الأخطاء

### خادم MCP لا يتصل

1. تحقق أن `~/.continue/config.json` JSON صالح
2. تحقق من Node.js: `node --version`
3. تحقق من لوحة مخرجات Continue (View → Output → Continue)
4. أعد تشغيل IDE

### الأدوات لا تظهر

- تحقق أن إصدار Continue يدعم MCP (≥ 0.9.x)
- تحقق أن متغير البيئة `SYNAPSE_MIND_KEY` مُعيين في الإعداد
- ابحث عن أخطاء MCP في سجلات Continue

## الخطوات التالية

- [إعداد Claude Desktop](/docs/mcp/claude-desktop)
- [عميل MCP مخصص](/docs/mcp/custom-client)
