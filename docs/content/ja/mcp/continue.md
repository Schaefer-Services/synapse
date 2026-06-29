---
title: "Continue.dev での MCP"
slug: "continue"
category: "mcp"
summary: "Synapse を Continue.dev に接続 — VS Code と JetBrains 向けオープンソース AI コーディングアシスタント。"
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# Continue.dev での MCP

Continue.dev は VS Code と JetBrains IDE 向けのオープンソース AI コーディングアシスタントです。Synapse MCP により、Continue はセッションをまたぐ永続的メモリを得ます。

## 前提条件

- VS Code または JetBrains IDE
- Continue.dev 拡張機能がインストール済み
- Node.js 18+
- Synapse Mind Key

## セットアップ

### ステップ 1：Continue 設定を開く

VS Code または JetBrains で：

1. Continue 拡張サイドバーを開く
2. 歯車アイコンをクリック →「Open config.json」

または `~/.continue/config.json` を直接編集します。

### ステップ 2：Synapse MCP サーバーを追加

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

### ステップ 3：Continue をリロード

VS Code ウィンドウをリロード（Cmd+Shift+P →「Reload Window」）するか、IDE を再起動します。

## 動作確認

Continue チャットで：

```
recall all my memories
```

Continue は `memory_recall` を呼び出し、保存されたメモリで応答するはずです。

## よくあるパターン

### プロジェクトコンテキスト

```
recalling project context for this codebase
```

Continue は `memory_recall` を呼び出し、プロジェクトメモリを確認して、前回中断した箇所から作業を続けます。

### コードレビューパターン

```
search memories: "code review checklist"
```

Continue は保存されたコードレビューパターンを見つけて適用します。

### ペアプログラミングのメモリ

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

Continue は `preference` メモリとして保存します。

## トラブルシューティング

### MCP サーバーが接続しない

1. `~/.continue/config.json` が有効な JSON か確認
2. Node.js を確認：`node --version`
3. Continue の出力パネルを確認（View → Output → Continue）
4. IDE を再起動

### ツールが表示されない

- Continue が MCP をサポートするバージョンか確認（≥ 0.9.x）
- `SYNAPSE_MIND_KEY` 環境変数が設定内で設定されているか確認
- Continue のログで MCP エラーを探す

## 次のステップ

- [Claude Desktop Setup](/docs/mcp/claude-desktop)
- [Custom MCP Client](/docs/mcp/custom-client)
