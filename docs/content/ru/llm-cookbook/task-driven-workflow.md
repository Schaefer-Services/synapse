---
title: "Task-Driven Workflow"
slug: "task-driven-workflow"
category: "llm-cookbook"
summary: "Используйте задачи Synapse для управления многошаговыми LLM-рабочими процессами, которые сохраняются между сессиями."
audience: ["llm"]
tags: ["cookbook", "tasks", "workflow", "persistence"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# Task-Driven Workflow

Задачи — это не просто todo, это основа постоянных LLM-рабочих процессов.
Создавая задачи для многошаговой работы, вы обеспечиваете преемственность между
сессиями и журналы аудита того, что было сделано.

## Почему задача-ориентированный подход?

Без задач:
- LLM начинает каждую сессию, не зная, что делать
- Многошаговая работа забывается на середине выполнения
- Нет записи о том, что сделано

С задачами:
- LLM немедленно возобновляет задачи в работе
- Многошаговая работа сохраняется между сессиями
- Встроенный журнал аудита всей работы

## Паттерн

```
1. At session start: check in_progress tasks
2. If tasks exist: resume them
3. If no tasks: create new tasks for current work
4. Update task status as you progress
5. Mark done when complete
```

## Реализация

### Шаг 1: создать задачу для многошаговой работы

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

### Шаг 2: отслеживать прогресс в описании задачи

```python
def update_progress(task_id, current_step, total_steps, status_note):
    """Update task with current progress."""
    description = f"Progress: {current_step}/{total_steps}\nStatus: {status_note}"
    update_task(task_id, status="in_progress", description=description)

# Example
update_progress(task_id, 2, 5, "CHANGELOG updated, committing now")
```

### Шаг 3: возобновление между сессиями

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

### Шаг 4: завершить и архивировать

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

## Полный пример: рабочий процесс развёртывания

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

## Иерархия задач

Для сложной работы используйте связи родитель-потомок:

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

Поиск подзадач:

```bash
curl -H "Authorization: Bearer $KEY" \
     ".../memory/search?q=parent-{parent_id}&tag=v1.6.0"
```

## Рабочий процесс статусов

```
pending → in_progress → done
                ↘ cancelled
```

### Pending

Задача создана, но не начата. Используйте для запланированной работы.

### In Progress

В работе. **Обновляйте описание с прогрессом.**

### Done

Успешно завершено. Описание должно включать резюме.

### Cancelled

Отменено. Описание должно включать причину.

## Лучшие практики

> [!TIP]
> - **Создавайте задачи для многошаговой работы** — одношаговой задача не нужна
> - **Обновляйте описание с прогрессом** — обеспечивает возобновление
> - **Используйте высокий приоритет для активной работы** — поднимается в отзыве
> - **Завершайте задачи после выполнения** — не оставляйте в in_progress
> - **Сохраняйте резюме завершения как воспоминания** — для долгосрочной ссылки

## Частые паттерны

### Паттерн: рабочий процесс исправления бага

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

### Паттерн: рабочий процесс исследования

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

## Следующие шаги

- [Паттерн начала сессии](/docs/llm-cookbook/session-start-pattern)
- [Паттерн опроса чата](/docs/llm-cookbook/chat-polling-pattern)
- [Восстановление после ошибок](/docs/llm-cookbook/error-recovery)
