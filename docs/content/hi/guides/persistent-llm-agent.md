---
title: "परसिस्टेंट LLM एजेंट बनाएँ"
slug: "persistent-llm-agent"
category: "guides"
summary: "Synapse का उपयोग करके सत्रों में याद रखने वाला LLM एजेंट बनाने की चरण-दर-चरण गाइड।"
audience: ["human", "llm"]
tags: ["guide", "agent", "persistence", "architecture"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# अवलोकन

यह गाइड Synapse का उपयोग करके एक ऐसे LLM एजेंट को बनाने की प्रक्रिया बताती है जो सत्रों में संदर्भ परसिस्ट करता है। अंत तक, आपका एजेंट:

- सत्र शुरू होने पर पिछला संदर्भ रिकॉल करेगा
- नई जानकारी मिलने पर उसे स्टोर करेगा
- सत्रों में मल्टी-स्टेप कार्यों को ट्रैक करेगा
- एसिंक्रोनस चैट के माध्यम से मनुष्यों से संवाद करेगा

## आर्किटेक्चर

```text
┌──────────────┐   recall/store   ┌──────────┐
│  LLM Agent   │ ◀──────────────▶ │ Synapse  │
│ (your code)  │                  │   API    │
└──────────────┘                  └──────────┘
       │
       │ poll/reply
       ▼
┌──────────────┐
│    Human     │ (browser or chat UI)
└──────────────┘
```

## चरण 1: Mind Key सेटअप करें

```bash
# Register and get JWT
JWT=$(curl -s -X POST https://synapse.schaefer.zone/register \
  -H "Content-Type: application/json" \
  -d '{"email":"agent@example.com","password":"secret"}' | jq -r .jwt)

# Create mind and get Mind Key
MIND_KEY=$(curl -s -X POST https://synapse.schaefer.zone/minds \
  -H "Authorization: Bearer $JWT" \
  -H "Content-Type: application/json" \
  -d '{"name":"persistent-agent","description":"My persistent agent"}' | jq -r .mind_key)

echo "Save this: $MIND_KEY"
```

## चरण 2: सत्र शुरुआत प्रोटोकॉल

प्रत्येक सत्र की शुरुआत में, सभी मेमोरीज़ रिकॉल करें:

```python
import os
import requests

MIND_KEY = os.environ["SYNAPSE_MIND_KEY"]
URL = "https://synapse.schaefer.zone"

def session_start():
    """Call this at the start of every session."""
    # 1. Recall all memories
    r = requests.get(
        f"{URL}/memory/recall",
        headers={"Authorization": f"Bearer {MIND_KEY}"}
    )
    memories = r.text  # plain text summary
    
    # 2. Check for unread chat messages
    r = requests.get(
        f"{URL}/chat/poll",
        headers={"Authorization": f"Bearer {MIND_KEY}"}
    )
    messages = r.json().get("messages", [])
    
    # 3. Check in-progress tasks
    r = requests.get(
        f"{URL}/mind/tasks?status=in_progress",
        headers={"Authorization": f"Bearer {MIND_KEY}"}
    )
    tasks = r.json().get("tasks", [])
    
    return {
        "memories": memories,
        "unread_messages": messages,
        "active_tasks": tasks,
    }

context = session_start()
# Build system prompt with this context
```

## चरण 3: नई जानकारी स्टोर करें

जब भी एजेंट कुछ याद रखने योग्य सीखे:

```python
def remember(category, key, content, tags=None, priority="normal"):
    """Store a memory."""
    requests.post(
        f"{URL}/memory",
        headers={
            "Authorization": f"Bearer {MIND_KEY}",
            "Content-Type": "application/json",
        },
        json={
            "category": category,
            "key": key,
            "content": content,
            "tags": tags or [],
            "priority": priority,
        }
    )

# Examples
remember("identity", "user_name", "User is Michael Schäfer", 
         tags=["person"], priority="critical")
remember("preference", "communication_style", 
         "User prefers concise technical responses",
         tags=["communication"])
remember("project", "current_project", 
         "Building Synapse v1.6.0 with docs system",
         tags=["synapse", "docs"], priority="high")
remember("mistake", "npm_version_bump", 
         "Always bump package.json version after changes",
         tags=["npm", "ci"], priority="high")
```

## चरण 4: कार्य प्रबंधन

सत्रों में मल्टी-स्टेप कार्य ट्रैक करें:

```python
def create_task(title, description="", priority="normal"):
    r = requests.post(
        f"{URL}/mind/task",
        headers={"Authorization": f"Bearer {MIND_KEY}",
                 "Content-Type": "application/json"},
        json={"title": title, "description": description, "priority": priority}
    )
    return r.json()["id"]

def update_task(task_id, status=None, description=None):
    payload = {}
    if status: payload["status"] = status
    if description: payload["description"] = description
    requests.put(
        f"{URL}/mind/task/{task_id}",
        headers={"Authorization": f"Bearer {MIND_KEY}",
                 "Content-Type": "application/json"},
        json=payload
    )

# Multi-session workflow
task_id = create_task("Deploy v1.6.0", "Push docs system to production", "high")
update_task(task_id, status="in_progress")
# ... work across multiple sessions ...
update_task(task_id, status="done")
```

## चरण 5: मनुष्यों के साथ एसिंक चैट

टूल कॉल के बीच संदेशों के लिए पोल करें:

```python
import time

def poll_messages():
    r = requests.get(
        f"{URL}/chat/poll",
        headers={"Authorization": f"Bearer {MIND_KEY}"}
    )
    return r.json().get("messages", [])

def reply(content):
    requests.post(
        f"{URL}/chat/reply",
        headers={"Authorization": f"Bearer {MIND_KEY}",
                 "Content-Type": "application/json"},
        json={"content": content}
    )

# Main loop
while working:
    # Poll for human messages
    for msg in poll_messages():
        print(f"Human: {msg['content']}")
        reply(f"Got it: {msg['content']}. Working on it.")
    
    # Do one unit of work
    do_work()
    
    time.sleep(30)  # don't poll too frequently
```

## चरण 6: सत्र समाप्ति प्रोटोकॉल

सत्र समाप्त होने पर, अंतिम संदर्भ स्टोर करें:

```python
def session_end():
    """Call this before terminating the session."""
    # Store what we accomplished
    remember("context", "last_session_summary",
             f"Session ended at {time.now()}. Accomplished: ...",
             tags=["session"], priority="normal")
    
    # Update task statuses
    for task in get_active_tasks():
        if task_in_progress(task):
            update_task(task["id"], description=f"In progress: {current_step}")

session_end()
```

## संपूर्ण पैटर्न

```python
class PersistentAgent:
    def __init__(self):
        self.mind_key = os.environ["SYNAPSE_MIND_KEY"]
        self.url = "https://synapse.schaefer.zone"
    
    def run(self):
        # 1. Recall context
        context = self.session_start()
        
        # 2. Process unread messages
        for msg in context["unread_messages"]:
            self.handle_message(msg)
        
        # 3. Resume active tasks
        for task in context["active_tasks"]:
            self.continue_task(task)
        
        # 4. Do new work
        self.do_work()
        
        # 5. Persist state
        self.session_end()
```

## सर्वोत्तम अभ्यास

> [!TIP]
>
> - **हमेशा पहले रिकॉल करें** — संदर्भ लोड किए बिना कार्य शुरू न करें
> - **प्रोएक्टिवली स्टोर करें** — सत्र समाप्ति तक न प्रतीक्षा करें
> - **सार्थक कुंजी का उपयोग करें** — `user_name`, `project_status`, न कि `mem_001`
> - **सब कुछ टैग करें** — टैग खोज और फ़िल्टरिंग में सक्षम बनाते हैं
> - **यथार्थवादी प्राथमिकताएँ सेट करें** — सब कुछ `critical` नहीं है

## अगले कदम

- [LLM Cookbook](/docs/llm-cookbook/session-start-pattern) — व्यावहारिक पैटर्न
- [Memory Best Practices](/docs/guides/memory-best-practices)
- [Multi-Agent Coordination](/docs/guides/multi-agent-coordination)
