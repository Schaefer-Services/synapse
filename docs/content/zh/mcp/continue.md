---
title: "Continue.dev 中的 MCP"
slug: "continue"
category: "mcp"
summary: "把 Synapse 接入 Continue.dev — VS Code 与 JetBrains 的开源 AI 编码助手。"
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# Continue.dev 中的 MCP

Continue.dev 是面向 VS Code 与 JetBrains IDE 的开源 AI 编码助手。借助 Synapse MCP，Continue 在会话之间获得持久化记忆。

## 前置条件

- VS Code 或 JetBrains IDE
- 已安装 Continue.dev 扩展
- Node.js 18+
- 你的 Synapse Mind Key

## 配置

### 第 1 步：打开 Continue 配置

在 VS Code 或 JetBrains 中：

1. 打开 Continue 扩展侧边栏
2. 点击齿轮图标 → “Open config.json”

或直接编辑 `~/.continue/config.json`。

### 第 2 步：添加 Synapse MCP Server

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

### 第 3 步：重新加载 Continue

重新加载 VS Code 窗口（Cmd+Shift+P → “Reload Window”），或重启 IDE。

## 验证可用

在 Continue 聊天中：

```
recall all my memories
```

Continue 应调用 `memory_recall` 并返回你已存储的记忆。

## 常见模式

### 项目上下文

```
recalling project context for this codebase
```

Continue 调用 `memory_recall`，查看你的项目记忆，并从中断处继续工作。

### 代码审查模式

```
search memories: "code review checklist"
```

Continue 找出你存储的代码审查模式并应用它们。

### 结对编程记忆

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

Continue 把它存为 `preference` 记忆。

## 故障排查

### MCP Server 未连接

1. 检查 `~/.continue/config.json` 是否为有效 JSON
2. 验证 Node.js：`node --version`
3. 查看 Continue 的输出面板（View → Output → Continue）
4. 重启 IDE

### 工具未出现

- 确认 Continue 版本支持 MCP（≥ 0.9.x）
- 检查配置中的 `SYNAPSE_MIND_KEY` 环境变量是否已设置
- 在 Continue 的日志中查找 MCP 错误

## 下一步

- [Claude Desktop 配置](/docs/mcp/claude-desktop)
- [自定义 MCP 客户端](/docs/mcp/custom-client)
