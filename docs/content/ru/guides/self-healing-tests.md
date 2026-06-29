---
title: "Самовосстанавливающиеся тестовые пайплайны"
slug: "self-healing-tests"
category: "guides"
summary: "Создавайте тестовые пайплайны, которые учатся на сбоях и адаптируются автоматически, используя память Synapse."
audience: ["human", "llm"]
tags: ["guide", "testing", "self-healing", "ci"]
difficulty: "advanced"
updated: "2026-06-27"
---

# Самовосстанавливающиеся тестовые пайплайны

Традиционные наборы тестов ломаются при изменении UI. Самовосстанавливающиеся
тесты используют память Synapse, чтобы учиться на прошлых сбоях и адаптироваться
— снижая количество «флакающих» тестов и нагрузку на поддержку.

## Концепция

```
┌─────────┐  fails   ┌──────────┐  store   ┌──────────┐
│  Test   │ ───────▶ │  Synapse │ ───────▶ │ Memories │
│  Run    │          │  Memory  │          │ (failures)│
└─────────┘          └──────────┘          └──────────┘
                           ▲                     │
                           │   recall            │
                           │  before next run    │
                           └─────────────────────┘
```

1. Тест запускается
2. При сбое сохраняется информация (что сломалось, почему, как исправить)
3. При следующем запуске: отзыв релевантных сбоев перед выполнением
4. Автоматическое применение известных исправлений

## Реализация

### Шаг 1: обёртка теста

Оберните каждый тест отзыва/сохранением памяти:

```python
import requests
from datetime import datetime

URL = "https://synapse.schaefer.zone"
MIND_KEY = "mk_..."

def self_healing_test(test_name, test_fn):
    """Decorator: wrap a test with self-healing memory."""
    def wrapper():
        # 1. Recall past failures for this test
        past_failures = requests.get(
            f"{URL}/memory/search?q={test_name}+failure",
            headers={"Authorization": f"Bearer {MIND_KEY}"}
        ).json()
        
        # 2. Run test with failure context
        try:
            test_fn(known_failures=past_failures)
        except Exception as e:
            # 3. Store the failure
            store_failure(test_name, e, traceback.format_exc())
            raise
    
    return wrapper

def store_failure(test_name, error, traceback_str):
    requests.post(f"{URL}/memory",
        headers={"Authorization": f"Bearer {MIND_KEY}",
                 "Content-Type": "application/json"},
        json={
            "category": "mistake",
            "key": f"test_failure_{test_name}_{datetime.now().isoformat()}",
            "content": f"Test: {test_name}\nError: {error}\nTrace:\n{traceback_str}",
            "tags": ["test", "failure", test_name],
            "priority": "high"
        })
```

### Шаг 2: адаптивная логика теста

Внутри теста проверяйте известные сбои и применяйте исправления:

```python
@self_healing_test
def test_login_page(browser, known_failures=None):
    browser.goto("https://app.com/login")
    
    # Check if we've seen this page change before
    if known_failures and known_failures.get("results"):
        for failure in known_failures["results"]:
            if "button moved" in failure["content"].lower():
                # Use accessibility label instead of coordinates
                browser.click(by_label="Login button")
                return
    
    # Default: use coordinates
    browser.click(x=150, y=400)
```

### Шаг 3: стратегии восстановления

Сохраняйте стратегии восстановления как воспоминания:

```python
def store_recovery(failure_type, strategy):
    requests.post(f"{URL}/memory",
        headers={"Authorization": f"Bearer {MIND_KEY}",
                 "Content-Type": "application/json"},
        json={
            "category": "skill",
            "key": f"recovery_{failure_type}",
            "content": strategy,
            "tags": ["test", "recovery", failure_type],
            "priority": "high"
        })

# Store recoveries for common failures
store_recovery("element_not_found",
    "When element not found by ID, try by CSS class, then by XPath, "
    "then by accessibility label. Take screenshot for debugging.")

store_recovery("timeout",
    "Increase timeout to 30s. If still fails, check if page is loading "
    "dynamically — wait for specific element instead of fixed time.")

store_recovery("stale_element",
    "Re-find element before each interaction. Don't cache element references "
    "across page transitions.")
```

### Шаг 4: интеграция с CI

```yaml
# .gitlab-ci.yml
test:self-healing:
  script:
    - export SYNAPSE_MIND_KEY=$SYNAPSE_TEST_MIND_KEY
    - pytest tests/ --self-healing
  after_script:
    # Summarize new failures
    - python scripts/synapse_failure_summary.py
```

### Шаг 5: панель анализа сбоев

```python
# Get all test failures from the last week
r = requests.get(
    f"{URL}/memory/search?q=test+failure",
    headers={"Authorization": f"Bearer {MIND_KEY}"}
)

# Group by test name
failures = {}
for mem in r.json().get("results", []):
    test_name = extract_test_name(mem["content"])
    failures.setdefault(test_name, []).append(mem)

# Report
for test, fails in sorted(failures.items(), key=lambda x: -len(x[1])):
    print(f"{test}: {len(fails)} failures")
```

## Лучшие практики

> [!TIP]
> - **Сохраняйте tracebacks** — они содержат точную строку сбоя
> - **Тегируйте по имени теста** — обеспечивает быструю фильтрацию
> - **Используйте категорию `mistake`** — отделяет от обычных воспоминаний
> - **Устанавливайте приоритет `high`** — сбои нельзя забывать
> - **Периодическая очистка** — удаляйте воспоминания о решённых проблемах
> - **Не храните чувствительные данные** — учётные данные, PII

## Частые паттерны сбоев для сохранения

| Тип сбоя | Что сохранять |
|--------------|---------------|
| Элемент не найден | Испробованный селектор, состояние страницы, снимок экрана |
| Тайм-аут | Время ожидания, чего ждали |
| Утверждение не выполнено | Ожидаемое и фактическое значение |
| Сетевая ошибка | URL, код состояния, тело ответа |
| Доступ запрещён | Требуемое разрешение, текущая роль пользователя |

## Следующие шаги

- [Автоматизированное тестирование iOS](/docs/guides/automated-testing-ios)
- [Лучшие практики работы с памятью](/docs/guides/memory-best-practices)
- [Cookbook восстановления после ошибок](/docs/llm-cookbook/error-recovery)
