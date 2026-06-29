---
title: "タスク駆動ワークフロー"
slug: "task-driven-workflow"
category: "llm-cookbook"
summary: "Synapse タスクを使用してセッションをまたぐマルチステップ LLM ワークフローを駆動。"
audience: ["llm"]
tags: ["cookbook", "tasks", "workflow", "persistence"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# タスク駆動ワークフロー

タスクは単なる TODO ではありません — 永続的 LLM ワークフローの骨格です。マルチステップ作業のタスクを作成することで、セッションをまたぐ継続性を確保し、作業内容の監査証跡を提供できます。

## なぜタスク駆動か？

タスクがない場合：
- LLM は各セッションで何をすべきか不明なまま開始
- マルチステップ作業が実行中に忘れられる
- 何が行われたかの記録なし

タスクがある場合：
- LLM は進行中タスクを即座に再開
- マルチステップ作業がセッションをまたいで存続
- すべての作業の組み込み監査証跡

## パターン

```
1. At session start: check in_progress tasks
2. If tasks exist: resume them
3. If no tasks: create new tasks for current work
4. Update task status as you progress
5. Mark done when complete
```

## 実装

### ステップ 1：マルチステップ作業のタスクを作成

```python
def start_workflow(title, steps):
    """Create a task for multi-step work."""
    task_id = create_task(
        title=title,
        description=f"Steps:\n" + "\n".join(f"  {i+1}. {s}" for i, s in enumerate(steps)),
        priority="high"
    )
    return task_id

# Example
task_id = start_workflow("Deploy Synapse v1.6.0", [
    "Bump version in package.json",
    "Update CHANGELOG.md",
    "Commit and push",
    "Wait for CI green",
    "Verify deployment"
])
```

### ステップ 2：タスクの説明で進捗を追跡

```python
def update_progress(task_id, current_step, total_steps, status_note):
    """Update task with current progress."""
    description = f"Progress: {current_step}/{total_steps}\nStatus: {status_note}"
    update_task(task_id, status="in_progress", description=description)

# Example
update_progress(task_id, 2, 5, "CHANGELOG updated, committing now")
```

### ステップ 3：セッションをまたいで再開

```python
def resume_work():
    """At session start, find and resume in-progress tasks."""
    tasks = list_tasks(status="in_progress")
    
    for task in tasks:
        print(f"Resuming: {task['title']}")
        print(f"Last status: {task['description']}")
        
        # Parse progress from description
        progress = parse_progress(task['description'])
        next_step = progress['current_step'] + 1
        
        # Continue from next step
        continue_from_step(task['id'], next_step)
```

### ステップ 4：完了してアーカイブ

```python
def complete_task(task_id, summary):
    """Mark task done with completion summary."""
    update_task(task_id, 
        status="done",
        description=f"COMPLETED. Summary: {summary}"
    )
    # Also store as memory for long-term reference
    remember(
        category="project",
        key=f"completed_{task_id}",
        content=f"Task: {task_id}\nSummary: {summary}",
        tags=["completed", "task"],
        priority="normal"
    )
```

## 完全な例：デプロイワークフロー

```python
class DeployWorkflow:
    def __init__(self, version):
        self.version = version
        self.task_id = None
        self.steps = [
            ("Bump version", self.bump_version),
            ("Update changelog", self.update_changelog),
            ("Commit and push", self.commit_push),
            ("Wait for CI", self.wait_for_ci),
            ("Verify deployment", self.verify_deployment),
        ]
    
    def run(self):
        # Check if already in progress
        existing = self.find_existing()
        if existing:
            self.task_id = existing['id']
            start_step = self.parse_progress(existing['description'])
        else:
            self.task_id = create_task(
                title=f"Deploy Synapse v{self.version}",
                description=self.build_description(0),
                priority="high"
            )
            start_step = 0
        
        # Execute remaining steps
        for i in range(start_step, len(self.steps)):
            step_name, step_fn = self.steps[i]
            self.update_progress(i, f"Running: {step_name}")
            try:
                step_fn()
            except Exception as e:
                self.update_progress(i, f"FAILED at {step_name}: {e}")
                raise
        
        self.complete()
    
    def update_progress(self, step_idx, status):
        update_task(self.task_id,
            status="in_progress",
            description=f"Step {step_idx+1}/{len(self.steps)}: {status}"
        )
    
    def complete(self):
        complete_task(self.task_id, f"Deployed v{self.version} successfully")
```

## タスク階層

複雑な作業には、親子タスク関係を使用します：

```python
# Parent task
parent_id = create_task("v1.6.0 Release", priority="high")

# Sub-tasks (linked via tags)
create_task("Bump version", 
    description=f"Parent: {parent_id}",
    tags=["v1.6.0", f"parent-{parent_id}"],
    priority="high")

create_task("Update docs",
    description=f"Parent: {parent_id}",
    tags=["v1.6.0", f"parent-{parent_id}"],
    priority="normal")
```

サブタスクを検索：

```bash
curl -H "Authorization: Bearer $KEY" \
     ".../memory/search?q=parent-{parent_id}&tag=v1.6.0"
```

## ステータスワークフロー

```
pending → in_progress → done
                ↘ cancelled
```

### 保留中

作成されたが未開始のタスク。計画作業に使用。

### 進行中

現在作業中。**説明に進捗を更新。**

### 完了

正常に完了。説明にサマリーを含めるべきです。

### キャンセル

放棄。説明に理由を含めるべきです。

## ベストプラクティス

> [!TIP]
> - **マルチステップ作業にタスクを作成** — 単一ステップ作業にタスクは不要
> - **説明に進捗を更新** — 再開を可能にする
> - **アクティブな作業に高優先度を使用** — リコールで浮上
> - **完了時にタスクを完了** — in_progress のまま放置しない
> - **完了サマリーをメモリとして保存** — 長期参照

## よくあるパターン

### パターン：バグ修正ワークフロー

```python
def fix_bug(bug_id, description):
    task_id = create_task(
        title=f"Fix bug {bug_id}",
        description=description,
        priority="high"
    )
    
    # Investigate
    update_progress(task_id, "Investigating root cause")
    root_cause = investigate()
    
    # Fix
    update_progress(task_id, f"Applying fix: {root_cause}")
    apply_fix(root_cause)
    
    # Test
    update_progress(task_id, "Testing fix")
    run_tests()
    
    # Deploy
    update_progress(task_id, "Deploying fix")
    deploy()
    
    complete_task(task_id, f"Fixed: {root_cause}")
```

### パターン：調査ワークフロー

```python
def research_topic(topic):
    task_id = create_task(
        title=f"Research: {topic}",
        priority="normal"
    )
    
    update_progress(task_id, "Gathering sources")
    sources = gather_sources(topic)
    
    update_progress(task_id, "Analyzing")
    analysis = analyze(sources)
    
    update_progress(task_id, "Storing findings")
    remember("fact", f"research_{topic}", analysis,
             tags=["research", topic], priority="normal")
    
    complete_task(task_id, f"Research complete: {len(sources)} sources")
```

## 次のステップ

- [Session Start Pattern](/docs/llm-cookbook/session-start-pattern)
- [Chat Polling Pattern](/docs/llm-cookbook/chat-polling-pattern)
- [Error Recovery](/docs/llm-cookbook/error-recovery)
