---
title: "一般 FAQ"
slug: "general"
category: "faq"
summary: "Synapse に関するよくある質問 — 概要、仕組み、対象者。"
audience: ["human", "llm"]
tags: ["faq", "general", "intro"]
difficulty: "beginner"
updated: "2026-06-27"
---

# 一般 FAQ

Synapse に関するよくある質問です。

## Synapse とは何ですか？

Synapse は LLM エージェント向けの永続メモリ API です。AI アシスタントにセッションをまたいで存続する永続的かつクエリ可能な「脳」を与えます。チャットが閉じてもすべてを忘れるのではなく、LLM はシンプルな HTTP API でメモリを保存・取得します。

**詳細：** [What is Synapse?](/docs/getting-started/what-is-synapse)

## Synapse の対象者は？

- 永続状態が必要な **LLM エージェント開発者**
- ローカル LLM とカスタムエージェントを動かす **パワーユーザー**
- 共有メモリを持つ AI アシスタントを構築する **チーム**
- セッションをまたいで LLM 呼び出しを連鎖させる **自動化エンジニア**

## Synapse は無料ですか？

Synapse は <https://synapse.schaefer.zone> でホストされており、個人利用は無料です。セルフホストについては [リポジトリ](https://gitlab.com/schaefer-services/synapse) を参照してください。

## ChatGPT Memory との違いは？

| 機能 | ChatGPT Memory | Synapse |
|---------|---------------|---------|
| ストレージ | OpenAI サーバー | あなたのサーバー |
| API アクセス | なし | あり（REST + MCP） |
| マルチテナント | なし | あり（minds） |
| カスタムカテゴリ | なし | あり（8 カテゴリ） |
| フルテキスト検索 | 限定的 | FTS5 + セマンティック |
| セルフホスト可能 | なし | あり |

## Synapse はどの LLM で動作しますか？

HTTP 呼び出しや MCP を使用できる任意の LLM で動作します。

- Claude（Anthropic）— MCP または直接 API 経由
- GPT-4 / GPT-3.5（OpenAI）— function calling + API 経由
- Gemini（Google）— function calling + API 経由
- Llama / Mistral（ローカル）— カスタム連携経由
- Synapse MCP サーバー経由で任意の LLM

## 自分で Synapse をホストする必要がありますか？

いいえ。<https://synapse.schaefer.zone> のホスト版が公開利用可能です。セルフホストはオプションです（プライバシー、カスタマイズ、エアギャップ環境向け）。

## どれくらいのデータを保存できますか？

ホスト版にハードリミットはありません。典型的な利用：

- mind ごとに 100〜1000 メモリ
- メモリごとに 1〜10 KB（content フィールド）
- 合計：mind あたり約 10 MB

より大規模な用途にはセルフホストしてください。

## データはプライベートですか？

はい。各 mind は分離されています（[Multi-Tenancy](/docs/concepts/multi-tenancy) を参照）。他のユーザーはあなたのデータを見られません。ホスティングプロバイダー（Schaefer Services）はアクセス権を持ちますが、ユーザーデータを閲覧しません。

最大限のプライバシーには、セルフホストしてください。

## データをエクスポートできますか？

はい。`GET /memory/mind-export` で全メモリを JSON としてエクスポートできます。[Backup & Restore](/docs/guides/backup-restore) を参照。

## Mind Key を失くしたらどうなりますか？

Mind Key は作成時に一度しか表示されません。失くした場合：

1. メール/パスワードでログインして JWT を取得
2. `POST /minds` で新しい mind を作成
3. 新しい Mind Key を保存
4. （オプション）`DELETE /minds/:id` で古い mind を削除

キーを失くした mind からメモリを復元することはできません。

## 複数の LLM エージェントが 1 つの mind を共有できますか？

はい。同じ Mind Key を使用するすべてのエージェントがその mind のデータを共有します。協調マルチエージェント作業については [Multi-Agent Coordination](/docs/guides/multi-agent-coordination) を参照してください。

## Synapse はオフラインで動作しますか？

いいえ。Synapse はサーバー（ホスト版またはセルフホスト版）へのインターネット接続が必要です。オフライン LLM には、Synapse をローカルで動かしてください。

## メモリ検索の速度は？

- FTS5 キーワード検索：1000 メモリで 10ms 未満
- セマンティック検索：1000 メモリで 50〜100ms
- 完全再取得：1000 メモリで 50ms 未満

詳しくは [FTS5 Search](/docs/concepts/fts5-search) を参照。

## LLM なしで Synapse を使えますか？

はい。Synapse は汎用メモリ API です。カテゴリとタグを持つ永続的で検索可能なキーバリューストレージが有益な任意のアプリケーションから使用できます。

## 次のステップ

- [What is Synapse?](/docs/getting-started/what-is-synapse)
- [Quick Start](/docs/getting-started/quick-start)
- [API FAQ](/docs/faq/api-faq)
