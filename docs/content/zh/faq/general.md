---
title: "通用常见问题"
slug: "general"
category: "faq"
summary: "关于 Synapse 的常见问题 — 它是什么、如何工作、面向谁。"
audience: ["human", "llm"]
tags: ["faq", "general", "intro"]
difficulty: "beginner"
updated: "2026-06-27"
---

# 通用常见问题

关于 Synapse 的常见问题。

## Synapse 是什么？

Synapse 是为 LLM Agent 提供的持久化记忆 API。它为你的 AI 助手提供一个永久的、可查询的大脑，跨会话保留。LLM 不再在聊天关闭时遗忘一切，而是通过简单的 HTTP API 存储和检索记忆。

**了解更多：** [Synapse 是什么？](/docs/getting-started/what-is-synapse)

## Synapse 面向谁？

- 需要持久状态的 **LLM Agent 开发者**
- 运行本地 LLM 与自定义 Agent 的 **重度用户**
- 构建带共享记忆 AI 助手的 **团队**
- 跨会话串联 LLM 调用的 **自动化工程师**

## Synapse 免费吗？

Synapse 托管在 <https://synapse.schaefer.zone>，供个人免费使用。如需自托管，请参见 [仓库](https://gitlab.com/schaefer-services/synapse)。

## Synapse 与 ChatGPT Memory 有何不同？

| 特性 | ChatGPT Memory | Synapse |
|---------|---------------|---------|
| 存储 | OpenAI 服务器 | 你的服务器 |
| API 访问 | 否 | 是（REST + MCP） |
| 多租户 | 否 | 是（Mind） |
| 自定义分类 | 否 | 是（8 种分类） |
| 全文搜索 | 有限 | FTS5 + 语义 |
| 可自托管 | 否 | 是 |

## 哪些 LLM 与 Synapse 兼容？

任何能发起 HTTP 调用或使用 MCP 的 LLM：

- Claude（Anthropic）— 通过 MCP 或直接 API
- GPT-4 / GPT-3.5（OpenAI）— 通过 function calling + API
- Gemini（Google）— 通过 function calling + API
- Llama / Mistral（本地）— 通过自定义集成
- 任何 LLM 通过 Synapse MCP Server

## 我需要自己托管 Synapse 吗？

不需要。托管版本 <https://synapse.schaefer.zone> 供公众使用。自托管是可选的（出于隐私、定制或离线环境考虑）。

## 能存多少数据？

托管版本没有硬性限制。典型用法：

- 每个 Mind 100-1000 条记忆
- 每条记忆 1-10 KB（content 字段）
- 总计：每个 Mind 约 10 MB

如需更大规模，请自托管。

## 我的数据私密吗？

是的。每个 Mind 相互隔离（参见 [多租户](/docs/concepts/multi-tenancy)）。其他用户看不到你的数据。托管服务商（Schäfer Services）有访问权限，但不会查看用户数据。

如需最高隐私，请自托管。

## 能导出我的数据吗？

可以。使用 `GET /memory/mind-export` 将所有记忆导出为 JSON。参见 [备份与恢复](/docs/guides/backup-restore)。

## 如果丢失了 Mind Key 怎么办？

Mind Key 在创建时只显示一次。如果丢失：

1. 用邮箱/密码登录获取 JWT
2. 通过 `POST /minds` 创建新 Mind
3. 保存新的 Mind Key
4. （可选）通过 `DELETE /minds/:id` 删除旧 Mind

你无法恢复丢失了 key 的 Mind 中的记忆。

## 多个 LLM Agent 能共享一个 Mind 吗？

可以。所有使用同一 Mind Key 的 Agent 共享该 Mind 的数据。关于多 Agent 协作，请参见 [多 Agent 协调](/docs/guides/multi-agent-coordination)。

## Synapse 能离线工作吗？

不能，Synapse 需要连接到服务器（托管或自托管）。对于离线 LLM，请在本地运行 Synapse。

## 记忆搜索有多快？

- FTS5 关键词搜索：1000 条记忆 < 10ms
- 语义搜索：1000 条记忆 50-100ms
- 完整回放：1000 条记忆 < 50ms

详见 [FTS5 搜索](/docs/concepts/fts5-search)。

## 没有 LLM 也能用 Synapse 吗？

可以。Synapse 是通用的记忆 API。任何能从持久化、可搜索、带分类和标签的键值存储中受益的应用都可以使用它。

## 下一步

- [Synapse 是什么？](/docs/getting-started/what-is-synapse)
- [快速开始](/docs/getting-started/quick-start)
- [API 常见问题](/docs/faq/api-faq)
