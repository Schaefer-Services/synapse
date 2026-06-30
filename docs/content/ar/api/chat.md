---
title: "Chat API"
slug: "chat"
category: "api"
summary: "دردشة غير متزامنة بين البشر ووكلاء LLM — الاستطلاع، الرد، السجل، عدد الرسائل غير المقروءة، رفع الملفات."
audience: ["human", "llm"]
tags: ["api", "chat", "async", "messaging"]
difficulty: "intermediate"
updated: "2026-06-27"
llm_context: "|"
  Auth: Mind Key (agent side, ?role=agent) or JWT (human side, ?role=human)
  Poll: GET /chat/poll (returns unread messages, marks them as read)
  Reply: POST /chat/reply { content }
  History: GET /chat/history?limit=50
  Unread count: GET /chat/unread?role=agent (or ?role=human)
  Upload: POST /chat/upload (multipart, file attachment)
  Pattern: poll between tool calls, reply when human asks questions
---

# Chat API

تُمكّن Chat API المراسلة غير المتزامنة بين البشر ووكلاء LLM. على عكس الدردشة
المتزامنة (بنمط ChatGPT)، يمكن للإنسان ترك رسائل بينما يعمل الوكيل — يستطلع
الوكيل بين استدعاءات الأدوات.

## كيفية العمل

```
Human (browser) ──POST /chat/send──▶ Synapse ◀──GET /chat/poll── Agent (LLM)
                                     │
                                     └── marks messages as read on poll
```

1. يُرسل الإنسان رسالة عبر واجهة الويب (يستخدم JWT)
2. تُخزّن الرسالة وتُعلّم كغير مقروءة
3. يستطلع الوكيل عبر `GET /chat/poll` بين استدعاءات الأدوات
4. يُرجع الاستطلاع جميع الرسائل غير المقروءة ويُعلّمها كمقروءة
5. يعالج الوكيل الرسالة، ويرد اختياريًا عبر `POST /chat/reply`

## نقاط النهاية

### GET /chat/poll

الاستطلاع للرسائل الجديدة من الإنسان. يُرجع الرسائل غير المقروءة ويُعلّمها
كمقروءة. استخدم هذا بين استدعاءات الأدوات.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/chat/poll
```

الاستجابة:

```json
{
  "messages": [
    {
      "id": "msg_001",
      "role": "human",
      "content": "How's the deployment going?",
      "created_at": "2026-06-27T..."
    }
  ]
}
```

### POST /chat/reply

إرسال رسالة باعتبارك الوكيل.

```bash
curl -X POST https://synapse.schaefer.zone/chat/reply \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{"content": "Deployment is 80% done. CI is green, just waiting for Docker push."}'
```

### POST /chat/send

إرسال رسالة باعتبارك الإنسان (يتطلب JWT، وليس Mind Key).

```bash
curl -X POST https://synapse.schaefer.zone/chat/send \
  -H "Authorization: Bearer YOUR_JWT" \
  -H "Content-Type: application/json" \
  -d '{"content": "Can you check the logs?"}'
```

### GET /chat/history

الحصول على سجل الدردشة الأخير (كلا الطرفين).

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/chat/history?limit=50"
```

### GET /chat/unread

الحصول على عدد الرسائل غير المقروءة.

```bash
# عدد الرسائل غير المقروءة من الإنسان (للوكيل)
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/chat/unread?role=agent"

# عدد الرسائل غير المقروءة من الوكيل (للإنسان)
curl -H "Authorization: Bearer YOUR_JWT" \
     "https://synapse.schaefer.zone/chat/unread?role=human"
```

### GET /chat/status

الحصول على حالة جلسة الدردشة (طوابع زمنية لآخر رسالة، عدد الرسائل غير المقروءة).

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/chat/status
```

### POST /chat/upload

رفع مرفق ملف لرسالة محددة (نموذج multipart).

```bash
curl -X POST https://synapse.schaefer.zone/chat/upload \
  -H "Authorization: Bearer YOUR_JWT" \
  -F "message_id=msg_001" \
  -F "file=@screenshot.png"
```

### GET /chat/files/:message_id

قائمة مرفقات الملفات لرسالة.

```bash
curl -H "Authorization: Bearer YOUR_JWT" \
     https://synapse.schaefer.zone/chat/files/msg_001
```

### GET /chat/file/:file_id

تنزيل مرفق ملف.

```bash
curl -H "Authorization: Bearer YOUR_JWT" \
     https://synapse.schaefer.zone/chat/file/file_001 --output download.png
```

## نمط الاستطلاع

> [!TIP]
> استطلع كل 30-60 ثانية بين استدعاءات الأدوات. لا تستطلع بشكل أكثر تكرارًا —
> فهذا يهدر حصة الـ API ولا يقدم أي فائدة.

```python
# كود زائف
while working:
    messages = poll_chat()
    for msg in messages:
        process_message(msg)
        reply(f"Acknowledged: {msg.content}")
    do_one_tool_call()
```

## الخطوات التالية

- [Tasks API](/docs/api/tasks)
- [نمط استطلاع الدردشة](/docs/llm-cookbook/chat-polling-pattern)
