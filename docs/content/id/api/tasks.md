---
title: "Tasks API"
slug: "tasks"
category: "api"
summary: "Manajemen tugas untuk agen LLM — buat, daftar, perbarui, selesaikan, hapus tugas dengan prioritas."
audience: ["human", "llm"]
tags: ["api", "tasks", "todo", "management"]
difficulty: "beginner"
updated: "2026-06-27"
llm_context: "|"
  Auth: Mind Key
  List: GET /mind/tasks?status=pending|in_progress|done|cancelled|all
  Create: POST /mind/task { title, description?, priority?, due_at? }
  Update: PUT /mind/task/:id { title?, description?, priority?, status?, due_at? }
  Complete: GET /mind/task/:id/complete
  Delete: GET /mind/task/:id/delete
  Priorities: low, normal, high, critical
  Statuses: pending, in_progress, done, cancelled
  Pattern: create tasks for multi-step work, update status as you progress
---

# Tasks API

Tasks API memberi agen LLM cara terstruktur untuk melacak pekerjaan multi-langkah.
Tugas dicakup ke mind saat ini dan bertahan di seluruh sesi, sehingga agen dapat
melanjutkan pekerjaan dari tempat ia berhenti.

## Endpoint

### GET /mind/tasks

Mendaftar semua tugas untuk mind saat ini.

```bash
# Semua tugas
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/mind/tasks

# Filter berdasarkan status
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/mind/tasks?status=pending"
```

Respons:

```json
{
  "tasks": [
    {
      "id": "task_001",
      "title": "Deploy v1.5.0",
      "description": "Push to production after CI green",
      "priority": "high",
      "status": "in_progress",
      "due_at": "2026-06-28T...",
      "created_at": "2026-06-27T..."
    }
  ]
}
```

### POST /mind/task

Membuat tugas baru.

```bash
curl -X POST https://synapse.schaefer.zone/mind/task \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Update documentation",
    "description": "Add v1.5.0 changelog entries",
    "priority": "normal",
    "due_at": "2026-06-30T00:00:00Z"
  }'
```

### GET /mind/task (parameter query)

Membuat tugas melalui GET (untuk alat yang hanya menggunakan URL).

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/mind/task?title=Test+task&priority=high"
```

### PUT /mind/task/:id

Memperbarui tugas yang ada.

```bash
curl -X PUT https://synapse.schaefer.zone/mind/task/task_001 \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "status": "in_progress",
    "description": "Currently deploying, CI is green"
  }'
```

### GET /mind/task/:id/complete

Menandai tugas sebagai selesai.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/mind/task/task_001/complete
```

### GET /mind/task/:id/delete

Menghapus tugas secara permanen.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/mind/task/task_001/delete
```

## Prioritas

- `low` — tidak mendesak
- `normal` — default
- `high` — penting
- `critical` — harus segera dilakukan

## Status

- `pending` — dibuat, belum dimulai
- `in_progress` — sedang dikerjakan
- `done` — selesai
- `cancelled` — dibatalkan

## Pola: Alur Kerja Berbasis Tugas

```python
# Di awal sesi
tasks = list_tasks(status="in_progress")
if tasks:
    print(f"Resuming: {tasks[0].title}")

# Rencanakan pekerjaan multi-langkah
for step in plan:
    task = create_task(title=step)

# Perbarui saat Anda maju
update_task(task.id, status="in_progress")
# ... lakukan pekerjaan ...
update_task(task.id, status="done")
```

## Langkah Berikutnya

- [Alur Kerja Berbasis Tugas](/docs/llm-cookbook/task-driven-workflow)
- [Cron & Scheduler](/docs/api/cron)
