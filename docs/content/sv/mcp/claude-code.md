---
title: "MCP i Claude Code"
slug: "claude-code"
category: "mcp"
summary: "Använd Synapse-verktyg från Claude Codes terminalagent — beständigt minne för kodsessioner."
audience: ["human", "llm"]
tags: ["mcp", "claude-code", "terminal", "coding"]
difficulty: "intermediate"
updated: "2026-06-27"
llm_context: "|"
  Claude Code config: ~/.claude/config.json (or via `claude mcp add` command)
  Command: npx -y synapse-mcp-api@latest
  Env: SYNAPSE_MIND_KEY (required), SYNAPSE_URL (optional)
  Alternative: `claude mcp add synapse -- npx -y synapse-mcp-api@latest`
  Then: set SYNAPSE_MIND_KEY env var in your shell
  Test: in claude code, type "recall all my memories"
---

# MCP i Claude Code

Claude Code är Anthropics terminalbaserade kodagent. Med Synapse MCP får Claude
Code beständigt minne över kodsessioner — den minns er projektkontext, tidigare
beslut och kodmönster.

## Konfiguration

### Metod 1: CLI-kommando (rekommenderas)

```bash
# Add Synapse as an MCP server
claude mcp add synapse -- npx -y synapse-mcp-api@latest

# Set your Mind Key as env var (add to ~/.bashrc or ~/.zshrc)
export SYNAPSE_MIND_KEY="mk_YOUR_MIND_KEY_HERE"
export SYNAPSE_URL="https://synapse.schaefer.zone"  # optional, defaults to synapse.schaefer.zone
```

### Metod 2: Redigera konfigurationsfil

Redigera `~/.claude/config.json`:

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

## Verifiera att det fungerar

Starta Claude Code:

```bash
claude
```

I Claude Code-prompten, skriv:

```
recall all my memories
```

Claude bör anropa `memory_recall` och svara med era lagrade minnen.

## Vanliga mönster

### Projektkontext-beständighet

I början av en kodsession:

```
recalling my memories — what projects am I working on?
```

Claude anropar `memory_recall`, ser er projektlista och fortsätter arbetet
där ni slutade.

### Kodbeslut

När ni fattar ett arkitektoniskt beslut:

```
store this: "We chose PostgreSQL over SQLite because of concurrent write
performance. Decision made on 2026-06-27."
```

Claude anropar `memory_store` med kategori `project`, prioritet `high`.

### Undvika tidigare misstag

```
what mistakes have I made with this codebase?
```

Claude söker minnen med kategori `mistake` och påminner om tidigare fel.

### Uppgiftsspårning

```
create a task: "Refactor auth module to use JWT refresh tokens"
```

Claude anropar `task_create` och uppgiften persistens över sessioner.

## Verktygsprofiler

För kodsessioner där ni inte behöver alla 119 verktyg:

```bash
# Set profile via env var
export MCP_PROFILE="standard"  # 25 tools, ~2500 tokens

# Or in config.json
"env": {
  "SYNAPSE_MIND_KEY": "mk_...",
  "MCP_PROFILE": "standard"
}
```

## Felsökning

### MCP-server startar inte

```bash
# Test the MCP server manually
npx -y synapse-mcp-api@latest

# Should print:
# [info] synapse-mcp Streamable HTTP server ready
# [info]   MCP:      http://localhost:13100/mcp
```

### Mind Key känns inte igen

```bash
# Verify env var is set
echo $SYNAPSE_MIND_KEY

# Test directly
curl -H "Authorization: Bearer $SYNAPSE_MIND_KEY" \
     https://synapse.schaefer.zone/memory/recall
```

### Claude Code ser inte verktyg

- Starta om Claude Code efter konfigurationsändringar
- Kontrollera `claude mcp list` för att verifiera att Synapse är registrerad
- Se [MCP-felsökning](/docs/mcp/troubleshooting)

## Nästa steg

- [Claude Desktop-konfiguration](/docs/mcp/claude-desktop)
- [Cursor-konfiguration](/docs/mcp/cursor)
- [Guide för beständig LLM-agent](/docs/guides/persistent-llm-agent)
