---
title: "Zelfherstellende test-pijplijnen"
slug: "self-healing-tests"
category: "guides"
summary: "Bouw test-pijplijnen die leren van fouten en zich automatisch aanpassen met Synapse-memory."
audience: ["human", "llm"]
tags: ["guide", "testing", "self-healing", "ci"]
difficulty: "advanced"
updated: "2026-06-27"
---

# Zelfherstellende test-pijplijnen

Traditionele test-suites breken wanneer de UI verandert. Zelfherstellende tests gebruiken
Synapse-memory om te leren van eerdere fouten en zich aan te passen — wat flaky tests
en onderhoudslast vermindert.

## Concept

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

1. Test draait
2. Als het faalt, sla de fout op (wat ging er mis, waarom, hoe te fixen)
3. Volgende run: haal relevante fouten op vóór uitvoering
4. Pas bekende fixes automatisch toe

## Implementatie

### Stap 1: Test-wrapper

Wikkel elke test met memory-recall/opslag:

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

### Stap 2: Adaptieve testlogica

Binnen de test, controleer op bekende fouten en pas fixes toe:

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

### Stap 3: Herstelstrategieën

Sla herstelstrategieën op als herinneringen:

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

### Stap 4: CI-integratie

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

### Stap 5: Fout-analyse-dashboard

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

## Best practices

> [!TIP]
> - **Sla tracebacks op** — ze bevatten de exacte regel die faalde
> - **Tag op testnaam** — maakt snelle filtering mogelijk
> - **Gebruik `mistake`-categorie** — scheidt van gewone herinneringen
> - **Stel `high` prioriteit in** — fouten mogen nooit vergeten worden
> - **Periodieke opschoning** — verwijder herinneringen voor opgeloste problemen
> - **Sla geen gevoelige data op** — credentials, PII

## Veelvoorkomende foutpatronen om op te slaan

| Fouttype | Wat op te slaan |
|----------|-----------------|
| Element niet gevonden | Gebruikte selector, paginastaat, schermafbeelding |
| Timeout | Wachttijd, waarop gewacht werd |
| Assertion mislukt | Verwachte vs werkelijke waarde |
| Netwerkfout | URL, statuscode, responsebody |
| Toestemming geweigerd | Vereiste toestemming, huidige gebruikersrol |

## Volgende stappen

- [Geautomatiseerde iOS-testen](/docs/guides/automated-testing-ios)
- [Memory-best-practices](/docs/guides/memory-best-practices)
- [Error-recovery-cookbook](/docs/llm-cookbook/error-recovery)
