---
title: "Budowa niestandardowego klienta MCP"
slug: "custom-client"
category: "mcp"
summary: "Połączenie z serwerem Synapse MCP z własnej aplikacji przy użyciu SDK MCP."
audience: ["human", "llm"]
tags: ["mcp", "custom", "sdk", "development"]
difficulty: "advanced"
updated: "2026-06-27"
---

# Budowa niestandardowego klienta MCP

Jeśli buduje się własną aplikację LLM, można połączyć się z serwerem Synapse MCP
bezpośrednio, używając oficjalnego SDK MCP. Daje to aplikacji dostęp do wszystkich
79 narzędzi Synapse.

## SDK

| Język | Pakiet |
|----------|---------|
| TypeScript/JavaScript | `@modelcontextprotocol/sdk` |
| Python | `mcp` |

## Przykład w TypeScript

### Instalacja

```bash
npm install @modelcontextprotocol/sdk
```

### Połączenie przez stdio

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

// Lista wszystkich dostępnych narzędzi
const { tools } = await client.listTools();
console.log(`Available tools: ${tools.length}`);
for (const tool of tools) {
  console.log(`- ${tool.name}: ${tool.description}`);
}

// Wywołanie narzędzia
const result = await client.callTool({
  name: "memory_recall",
  arguments: {},
});
console.log(result.content);

// Zapis wspomnienia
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

### Połączenie przez HTTP/SSE (zdalne)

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
// ... użycie jak wyżej
```

## Przykład w Pythonie

### Instalacja

```bash
pip install mcp
```

### Połączenie przez stdio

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

        # Lista narzędzi
        tools = await session.list_tools()
        print(f"Available tools: {len(tools.tools)}")

        # Wywołanie narzędzia
        result = await session.call_tool("memory_recall", {})
        print(result.content)

        # Zapis wspomnienia
        await session.call_tool("memory_store", {
            "category": "fact",
            "key": "python_client_test",
            "content": "Built a Python MCP client",
            "tags": ["test", "mcp", "python"],
            "priority": "normal",
        })
```

## Profile narzędzi

Podczas łączenia można zażądać konkretnego profilu narzędzi przez nagłówek
`Mcp-Tool-Profile` (HTTP/SSE) lub zmienną środowiskową `MCP_PROFILE` (stdio):

```typescript
// stdio: ustawienie zmiennej środowiskowej
env: {
  SYNAPSE_MIND_KEY: "mk_...",
  MCP_PROFILE: "minimal",  // 8 narzędzi zamiast 119
}

// HTTP/SSE: ustawienie nagłówka
requestInit: {
  headers: {
    Authorization: "Bearer mk_...",
    "Mcp-Tool-Profile": "minimal",
  },
}
```

## Obsługa błędów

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

## Przypadki użycia

- **Niestandardowi asystenci AI** — budowa własnego agenta z trwałą pamięcią
- **Automatyzacja przepływu pracy** — łańcuch narzędzi Synapse w własnych przepływach
- **Potoki danych** — ekstrakcja wspomnień, transformacja, ładowanie gdzie indziej
- **Panele monitoringu** — wyświetlanie statystyk pamięci, historii czatu, zadań

## Następne kroki

- [Specyfikacja MCP](https://spec.modelcontextprotocol.io)
- [Repozytorium Synapse MCP](https://gitlab.com/schaefer-services/synapse-mcp)
- [Przegląd API](/docs/api/overview)
