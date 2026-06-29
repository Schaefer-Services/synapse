---
title: "คำถามทั่วไป"
slug: "general"
category: "faq"
summary: "คำถามทั่วไปเกี่ยวกับ Synapse — คืออะไร, ทำงานอย่างไร, สำหรับใคร"
audience: ["human", "llm"]
tags: ["faq", "general", "intro"]
difficulty: "beginner"
updated: "2026-06-27"
---

# คำถามทั่วไป

คำถามทั่วไปเกี่ยวกับ Synapse

## Synapse คืออะไร?

Synapse เป็น persistent memory API สำหรับ LLM agent มอบสมองถาวรที่ query ได้ให้ AI assistant ของคุณซึ่งอยู่รอดข้าม session แทนที่จะลืมทุกอย่างเมื่อแช็ตปิด LLM เก็บและดึง memory ผ่าน HTTP API ที่เรียบง่าย

**เรียนรู้เพิ่มเติม:** [Synapse คืออะไร?](/docs/getting-started/what-is-synapse)

## Synapse สำหรับใคร?

- **นักพัฒนา LLM agent** ที่ต้องการ state ถาวร
- **Power user** ที่รัน local LLM พร้อม custom agent
- **ทีม** ที่สร้าง AI assistant พร้อม shared memory
- **วิศวกร automation** ที่เชื่อม LLM call ข้าม session

## Synapse ฟรีไหม?

Synapse โฮสต์ที่ <https://synapse.schaefer.zone> และฟรีสำหรับการใช้งานส่วนบุคคล สำหรับ self-host ดู [repo](https://gitlab.com/schaefer-services/synapse)

## Synapse ต่างจาก ChatGPT Memory อย่างไร?

| คุณสมบัติ | ChatGPT Memory | Synapse |
|---------|---------------|---------|
| Storage | เซิร์ฟเวอร์ OpenAI | เซิร์ฟเวอร์ของคุณ |
| API access | ไม่ | ใช่ (REST + MCP) |
| Multi-tenant | ไม่ | ใช่ (mind) |
| Custom category | ไม่ | ใช่ (8 category) |
| Full-text search | จำกัด | FTS5 + semantic |
| Self-hostable | ไม่ | ใช่ |

## LLM ใดทำงานกับ Synapse ได้?

LLM ใดที่เรียก HTTP ได้หรือใช้ MCP:

- Claude (Anthropic) — ผ่าน MCP หรือ direct API
- GPT-4 / GPT-3.5 (OpenAI) — ผ่าน function calling + API
- Gemini (Google) — ผ่าน function calling + API
- Llama / Mistral (local) — ผ่าน custom integration
- LLM ใดก็ตามผ่าน Synapse MCP server

## ฉันต้องโฮสต์ Synapse เองไหม?

ไม่ เวอร์ชันโฮสต์ที่ <https://synapse.schaefer.zone> พร้อมใช้งานสาธารณะ self-host เป็นตัวเลือก (สำหรับ privacy, การปรับแต่ง หรือสภาพแวดล้อม air-gapped)

## ฉันเก็บข้อมูลได้มากแค่ไหน?

ไม่มีขีดจำกัดแบบ hard บนเวอร์ชันโฮสต์ การใช้งานทั่วไป:

- 100-1000 memory ต่อ mind
- 1-10 KB ต่อ memory (ฟิลด์ content)
- รวม: ~10 MB ต่อ mind

สำหรับสเกลใหญ่กว่า ให้ self-host

## ข้อมูลของฉันเป็นส่วนตัวไหม?

ใช่ แต่ละ mind ถูกแยก (ดู [Multi-Tenancy](/docs/concepts/multi-tenancy)) ผู้ใช้อื่นไม่เห็นข้อมูลของคุณ ผู้ให้บริการโฮสต์ (Schäfer Services) มีสิทธิ์เข้าถึงแต่ไม่ดูข้อมูลผู้ใช้

เพื่อ privacy สูงสุด ให้ self-host

## ฉัน export ข้อมูลได้ไหม?

ได้ ใช้ `GET /memory/mind-export` เพื่อ export memory ทั้งหมดเป็น JSON ดู [Backup & Restore](/docs/guides/backup-restore)

## ถ้าฉันสูญเสีย Mind Key จะเกิดอะไรขึ้น?

Mind Key แสดงเพียงครั้งเดียวตอนสร้าง หากสูญหาย:

1. ล็อกอินด้วย email/password เพื่อรับ JWT
2. สร้าง mind ใหม่ผ่าน `POST /minds`
3. บันทึก Mind Key ใหม่
4. (ตัวเลือก) ลบ mind เก่าผ่าน `DELETE /minds/:id`

คุณไม่สามารถกู้คืน memory จาก mind ที่ key สูญหายได้

## LLM agent หลายตัวแชร์ mind ได้ไหม?

ได้ agent ทั้งหมดที่ใช้ Mind Key เดียวกันจะแชร์ข้อมูล mind นั้น สำหรับการทำงานหลาย agent ประสานกัน ดู [Multi-Agent Coordination](/docs/guides/multi-agent-coordination)

## Synapse ทำงานออฟไลน์ได้ไหม?

ไม่ Synapse ต้องการการเชื่อมต่ออินเทอร์เน็ตไปยังเซิร์ฟเวอร์ (โฮสต์หรือ self-host) สำหรับ LLM ออฟไลน์ ให้รัน Synapse ในเครื่อง

## การค้นหา memory เร็วแค่ไหน?

- FTS5 keyword search: < 10ms สำหรับ 1000 memory
- Semantic search: 50-100ms สำหรับ 1000 memory
- Full recall: < 50ms สำหรับ 1000 memory

ดูรายละเอียดที่ [FTS5 Search](/docs/concepts/fts5-search)

## ฉันใช้ Synapse โดยไม่มี LLM ได้ไหม?

ได้ Synapse เป็น memory API ทั่วไป คุณสามารถใช้จากแอปใดก็ตามที่ได้ประโยชน์จาก key-value storage ที่ถาวร, ค้นหาได้ พร้อม category และ tag

## ขั้นตอนถัดไป

- [Synapse คืออะไร?](/docs/getting-started/what-is-synapse)
- [Quick Start](/docs/getting-started/quick-start)
- [คำถามที่พบบ่อยเกี่ยวกับ API](/docs/faq/api-faq)
