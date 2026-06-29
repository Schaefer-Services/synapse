---
title: "Workflow orientado por tarefas"
slug: "task-driven-workflow"
category: "llm-cookbook"
summary: "Use tarefas do Synapse para conduzir workflows LLM multi-etapas que sobrevivem entre sessões."
audience: ["llm"]
tags: ["cookbook", "tasks", "workflow", "persistence"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# Workflow orientado por tarefas

Tarefas não são apenas todos — elas são a espinha dorsal de workflows LLM
persistentes. Ao criar tarefas para trabalho multi-etapas, você garante
continuidade entre sessões e fornece trilhas de auditoria do que foi feito.

## Por que orientado por tarefas?

Sem tarefas:
- O LLM começa cada sessão sem saber o que fazer
- Trabalho multi-etapas é esquecido no meio da execução
- Sem registro do que foi feito

Com tarefas:
- O LLM retoma tarefas em andamento imediatamente
- Trabalho multi-etapas sobrevive entre sessões
- Trilha de auditoria embutida de todo o trabalho

## O padrão

```
1. At session start: check in_progress tasks
2. If tasks exist: resume them
3. If no tasks: create new tasks for current work
4. Update task status as you progress
5. Mark done when complete
```

## Implementação

### Passo 1: crie uma tarefa para trabalho multi-etapas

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

### Passo 2: rastreie progresso na descrição da tarefa

```python
def update_progress(task_id, current_step, total_steps, status_note):
    """Update task with current progress."""
    description = f"Progress: {current_step}/{total_steps}\nStatus: {status_note}"
    update_task(task_id, status="in_progress", description=description)

# Example
update_progress(task_id, 2, 5, "CHANGELOG updated, committing now")
```

### Passo 3: retome entre sessões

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

### Passo 4: conclua e arquive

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

## Exemplo completo: workflow de deploy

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

## Hierarquia de tarefas

Para trabalho complexo, use relacionamentos pai-filho de tarefas:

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

Busque subtarefas:

```bash
curl -H "Authorization: Bearer $KEY" \
     ".../memory/search?q=parent-{parent_id}&tag=v1.6.0"
```

## Workflow de status

```
pending → in_progress → done
                ↘ cancelled
```

### Pending

Tarefa criada mas não iniciada. Use para trabalho planejado.

### In Progress

Sendo trabalhada no momento. **Atualize a descrição com o progresso.**

### Done

Concluída com sucesso. A descrição deve incluir o resumo.

### Cancelled

Abandonada. A descrição deve incluir o motivo.

## Melhores práticas

> [!TIP]
> - **Crie tarefas para trabalho multi-etapas** — trabalho de etapa única não precisa de tarefa
> - **Atualize a descrição com o progresso** — permite retomada
> - **Use prioridade alta para trabalho ativo** — aparece no recall
> - **Conclua tarefas quando terminadas** — não as deixe in_progress
> - **Armazene resumos de conclusão como memórias** — referência de longo prazo

## Padrões comuns

### Padrão: workflow de correção de bug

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

### Padrão: workflow de pesquisa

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

## Próximos passos

- [Padrão de início de sessão](/docs/llm-cookbook/session-start-pattern)
- [Padrão de poll de chat](/docs/llm-cookbook/chat-polling-pattern)
- [Recuperação de erros](/docs/llm-cookbook/error-recovery)
