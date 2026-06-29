---
title: "Bygg en anpassad MCP-klient"
slug: "custom-client"
category: "mcp"
summary: "Anslut till Synapse MCP-servern från er egen applikation med MCP-SDK:et."
audience: ["human", "llm"]
tags: ["mcp", "custom", "sdk", "development"]
difficulty: "advanced"
updated: "2026-06-27"
---

# Bygg en anpassad MCP-klient

Om ni bygger er egen LLM-applikation kan ni ansluta till Synapse MCP-servern
direkt med det officiella MCP-SDK:et. Detta ger er app åtkomst till alla 79
Synapse-verktyg.

## SDK:er

| Språk | Paket |
|----------|---------|
| TypeScript/JavaScript | `@modelcontextprotocol/sdk` |
| Python | `mcp` |

## TypeScript-exempel

### Installation

```bash
npm install @modelcontextprotocol/sdk
```

### Anslut via stdio

```typescript
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: "npx",
  args: ["-y", "synapse-mcp-api@latest"],
  env: {
    SYNAPSE_MIND_KEY: process.env.SYNAPSE_MIND_KEY!,
    SYNAPSE_URL: "https://synapse.schaefer.zone",
  },
});

const client = new Client(
  { name: "my-app", version: "1.0.0" },
  { capabilities: {} }
);

await client.connect(transport);

// List all available tools
const { tools } = await client.listTools();
console.log(`Available tools: ${tools.length}`);
for (const tool of tools) {
  console.log(`- ${tool.name}: ${tool.description}`);
}

// Call a tool
const result = await client.callTool({
  name: "memory_recall",
  arguments: {},
});
console.log(result.content);

// Store a memory
await client.callTool({
  name: "memory_store",
  arguments: {
    category: "fact",
    key: "custom_client_test",
    content: "Built a custom MCP client",
    tags: ["test", "mcp"],
    priority: "normal",
  },
});

await client.close();
```

### Anslut via HTTP/SSE (fjärr)

```typescript
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";

const transport = new SSEClientTransport(
  new URL("https://synapse-mcp.schaefer.zone/sse"),
  {
    requestInit: {
      headers: {
        Authorization: `Bearer ${process.env.SYNAPSE_MIND_KEY}`,
      },
    },
  }
);

const client = new Client(
  { name: "my-app", version: "1.0.0" },
  { capabilities: {} }
);

await client.connect(transport);
// ... use as above
```

## Python-exempel

### Installation

```bash
pip install mcp
```

### Anslut via stdio

```python
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

server_params = StdioServerParameters(
    command="npx",
    args=["-y", "synapse-mcp-api@latest"],
    env={
        "SYNAPSE_MIND_KEY": "mk_YOUR_KEY",
        "SYNAPSE_URL": "https://synapse.schaefer.zone",
    },
)

async with stdio_client(server_params) as (read, write):
    async with ClientSession(read, write) as session:
        await session.initialize()

        # List tools
        tools = await session.list_tools()
        print(f"Available tools: {len(tools.tools)}")

        # Call a tool
        result = await session.call_tool("memory_recall", {})
        print(result.content)

        # Store a memory
        await session.call_tool("memory_store", {
            "category": "fact",
            "key": "python_client_test",
            "content": "Built a Python MCP client",
            "tags": ["test", "mcp", "python"],
            "priority": "normal",
        })
```

## Verktygsprofiler

Vid anslutning kan ni begära en specifik verktygsprofil via headern
`Mcp-Tool-Profile` (HTTP/SSE) eller miljövariabeln `MCP_PROFILE` (stdio):

```typescript
// stdio: set env var
env: {
  SYNAPSE_MIND_KEY: "mk_...",
  MCP_PROFILE: "minimal",  // 8 tools instead of 119
}

// HTTP/SSE: set header
requestInit: {
  headers: {
    Authorization: "Bearer mk_...",
    "Mcp-Tool-Profile": "minimal",
  },
}
```

## Felhantering

```typescript
try {
  const result = await client.callTool({ name: "memory_recall", arguments: {} });
  if (result.isError) {
    console.error("Tool error:", result.content);
  } else {
    console.log("Success:", result.content);
  }
} catch (err) {
  console.error("MCP error:", err);
}
```

## Användningsområden

- **Anpassade AI-assistenter** — bygg er egen agent med beständigt minne
- **Arbetsflödesautomation** — kedja Synapse-verktyg i anpassade arbetsflöden
- **Datapipelines** — extrahera minnen, transformera, ladda annanstans
- **Övervakningsinstrumentpaneler** — visa minnesstatistik, chatthistorik, uppgifter

## Nästa steg

- [MCP-specifikation](https://spec.modelcontextprotocol.io)
- [Synapse MCP-repo](https://gitlab.com/schaefer-services/synapse-mcp)
- [API-översikt](/docs/api/overview)
