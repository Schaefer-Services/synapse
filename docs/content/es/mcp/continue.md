---
title: "MCP en Continue.dev"
slug: "continue"
category: "mcp"
summary: "Conecte Synapse a Continue.dev — asistente de codificación de IA de código abierto para VS Code y JetBrains."
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# MCP en Continue.dev

Continue.dev es un asistente de codificación con IA de código abierto para VS
Code y IDEs JetBrains. Con Synapse MCP, Continue gana memoria persistente entre
sesiones.

## Requisitos previos

- VS Code o IDE JetBrains
- Extensión Continue.dev instalada
- Node.js 18+
- Su Mind Key de Synapse

## Configuración

### Paso 1: Abrir la configuración de Continue

En VS Code o JetBrains:

1. Abra la barra lateral de la extensión Continue
2. Haga clic en el icono de engranaje → "Open config.json"

O edite `~/.continue/config.json` directamente.

### Paso 2: Añadir el servidor MCP de Synapse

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

### Paso 3: Recargar Continue

Recargue la ventana de VS Code (Cmd+Shift+P → "Reload Window") o reinicie su
IDE.

## Verifique que funciona

En el chat de Continue:

```
recall all my memories
```

Continue debería llamar a `memory_recall` y responder con sus memorias
almacenadas.

## Patrones comunes

### Contexto del proyecto

```
recalling project context for this codebase
```

Continue llama a `memory_recall`, ve sus memorias del proyecto y continúa el
trabajo donde lo dejó.

### Patrones de revisión de código

```
search memories: "code review checklist"
```

Continue encuentra sus patrones de revisión de código almacenados y los aplica.

### Memoria de pair programming

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

Continue lo almacena como una memoria `preference`.

## Solución de problemas

### El servidor MCP no conecta

1. Compruebe que `~/.continue/config.json` es JSON válido
2. Verifique Node.js: `node --version`
3. Revise el panel de salida de Continue (View → Output → Continue)
4. Reinicie el IDE

### Las herramientas no aparecen

- Verifique que la versión de Continue admite MCP (≥ 0.9.x)
- Compruebe que la variable de entorno `SYNAPSE_MIND_KEY` está establecida en la configuración
- Busque errores MCP en los logs de Continue

## Próximos pasos

- [Configuración de Claude Desktop](/docs/mcp/claude-desktop)
- [Cliente MCP personalizado](/docs/mcp/custom-client)
