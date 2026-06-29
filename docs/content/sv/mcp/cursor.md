---
title: "MCP i Cursor"
slug: "cursor"
category: "mcp"
summary: "Anslut Synapse till Cursor IDE för beständigt projektminne över kodsessioner."
audience: ["human"]
tags: ["mcp", "cursor", "ide", "coding"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# MCP i Cursor

Cursor är en AI-driven IDE baserad på VS Code. Med Synapse MCP får Cursor
beständigt minne över sessioner — den minns era projektbeslut, kodmönster och
tidigare felsökningssessioner.

## Förutsättningar

- Cursor IDE installerad (<https://cursor.com>)
- Node.js 18+
- Er Synapse Mind Key

## Konfiguration

### Steg 1: Öppna Cursor-inställningar

I Cursor:

1. Öppna Inställningar (Cmd+, på macOS, Ctrl+, på Windows/Linux)
2. Sök efter "MCP" eller navigera till `Cursor Settings → MCP Servers`

### Steg 2: Lägg till Synapse MCP-server

Klicka "Add MCP Server" och konfigurera:

| Fält | Värde |
|-------|-------|
| Name | `synapse` |
| Type | `stdio` |
| Command | `npx -y synapse-mcp-api@latest` |
| Env | `SYNAPSE_MIND_KEY=mk_YOUR_KEY, SYNAPSE_URL=https://synapse.schaefer.zone` |

### Steg 3: Redigera config.json direkt (alternativ)

Cursor lagrar MCP-konfiguration i `~/.cursor/config.json`:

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

### Steg 4: Starta om Cursor

Starta om Cursor helt (Cmd+Q och öppna igen på macOS).

## Verifiera att det fungerar

I Cursors chattpanel (Cmd+L):

```
recall all my memories
```

Cursor bör anropa `memory_recall` och svara med era lagrade minnen.

## Vanliga mönster

### Projekt-onboarding

När ni öppnar ett nytt projekt:

```
recalling project context — what do I know about this codebase?
```

Cursor anropar `memory_recall` och fortsätter arbetet där ni slutade.

### Arkitekturbeslut

```
store this decision: "Using Fastify instead of Express for this project
because of schema validation. Date: 2026-06-27."
```

Cursor lagrar det som ett `project`-minne med `high` prioritet.

### Felsökningshistorik

```
what bugs have I hit in this codebase?
```

Cursor söker efter `mistake`-minnen och påminner om tidigare fixar.

### Kodmönster över sessioner

```
search memories: "authentication pattern"
```

Cursor hittar minnen om auth-implementeringar ni har gjort tidigare.

## Felsökning

### MCP-server ansluter inte

1. Verifiera Node.js: `node --version` (≥ 18)
2. Testa MCP-server: `npx -y synapse-mcp-api@latest` (borde starta utan fel)
3. Kontrollera Cursors MCP-loggar (View → Output → MCP)
4. Starta om Cursor helt

### Verktyg visas inte

- Kontrollera att `~/.cursor/config.json` är giltig JSON
- Verifiera att `SYNAPSE_MIND_KEY`-miljövariabel är satt
- Kontrollera att Cursor-version stöder MCP (≥ 0.42)

### Ogiltig Mind Key

```bash
# Test your Mind Key directly
curl -H "Authorization: Bearer mk_YOUR_KEY" \
     https://synapse.schaefer.zone/memory/recall
```

## Nästa steg

- [Claude Desktop-konfiguration](/docs/mcp/claude-desktop)
- [Continue.dev-konfiguration](/docs/mcp/continue)
- [Guide för beständig LLM-agent](/docs/guides/persistent-llm-agent)
