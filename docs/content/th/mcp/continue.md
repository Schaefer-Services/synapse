---
title: "MCP ใน Continue.dev"
slug: "continue"
category: "mcp"
summary: "เชื่อมต่อ Synapse กับ Continue.dev — AI coding assistant แบบ open-source สำหรับ VS Code และ JetBrains"
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# MCP ใน Continue.dev

Continue.dev เป็น AI coding assistant แบบ open-source สำหรับ VS Code และ JetBrains IDE ด้วย Synapse MCP, Continue ได้ memory ถาวรข้าม session

## ข้อกำหนดเบื้องต้น

- VS Code หรือ JetBrains IDE
- ติดตั้ง Continue.dev extension
- Node.js 18+
- Synapse Mind Key ของคุณ

## การตั้งค่า

### ขั้นตอนที่ 1: เปิด Continue Config

ใน VS Code หรือ JetBrains:

1. เปิด Continue extension sidebar
2. คลิกไอคอน gear → "Open config.json"

หรือแก้ไข `~/.continue/config.json` โดยตรง

### ขั้นตอนที่ 2: เพิ่ม Synapse MCP Server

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

### ขั้นตอนที่ 3: โหลด Continue ใหม่

โหลดหน้าต่าง VS Code (Cmd+Shift+P → "Reload Window") หรือรีสตาร์ท IDE ของคุณ

## ตรวจสอบว่าทำงาน

ในแช็ต Continue:

```
recall all my memories
```

Continue ควรเรียก `memory_recall` และตอบกลับด้วย memory ที่เก็บไว้ของคุณ

## รูปแบบทั่วไป

### Context โปรเจกต์

```
recalling project context for this codebase
```

Continue เรียก `memory_recall`, เห็น memory โปรเจกต์ของคุณ และทำงานต่อจากที่ค้างไว้

### รูปแบบ code review

```
search memories: "code review checklist"
```

Continue หารูปแบบ code review ที่เก็บไว้ของคุณและปรับใช้

### Memory pair programming

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

Continue เก็บเป็น memory `preference`

## การแก้ปัญหา

### MCP server เชื่อมต่อไม่ได้

1. ตรวจ `~/.continue/config.json` เป็น JSON ที่ถูกต้อง
2. ตรวจ Node.js: `node --version`
3. ตรวจ output panel ของ Continue (View → Output → Continue)
4. รีสตาร์ท IDE

### tool ไม่ปรากฏ

- ตรวจเวอร์ชัน Continue รองรับ MCP (≥ 0.9.x)
- ตรวจ env var `SYNAPSE_MIND_KEY` ตั้งใน config
- หา error MCP ใน log ของ Continue

## ขั้นตอนถัดไป

- [Claude Desktop Setup](/docs/mcp/claude-desktop)
- [Custom MCP Client](/docs/mcp/custom-client)
