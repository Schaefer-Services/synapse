---
title: "일반 FAQ"
slug: "general"
category: "faq"
summary: "Synapse에 대한 일반적인 질문 — 무엇인지, 어떻게 작동하는지, 누구를 위한 것인지."
audience: ["human", "llm"]
tags: ["faq", "general", "intro"]
difficulty: "beginner"
updated: "2026-06-27"
---

# 일반 FAQ

Synapse에 대한 일반적인 질문입니다.

## Synapse란 무엇입니까?

Synapse는 LLM 에이전트를 위한 영구 메모리 API입니다. AI 어시스턴트에게
세션 간에 유지되는 영구적이고 쿼리 가능한 뇌를 제공합니다. 채팅이
닫힐 때 모든 것을 잊어버리는 대신, LLM은 단순한 HTTP API를 통해 메모리를
저장하고 검색합니다.

**자세히 알아보기:** [Synapse란 무엇입니까?](/docs/getting-started/what-is-synapse)

## Synapse는 누구를 위한 것입니까?

- 영구 상태가 필요한 **LLM 에이전트 개발자**
- 커스텀 에이전트로 로컬 LLM을 실행하는 **파워 유저**
- 공유 메모리로 AI 어시스턴트를 구축하는 **팀**
- 세션 간 LLM 호출을 연결하는 **자동화 엔지니어**

## Synapse는 무료입니까?

Synapse는 <https://synapse.schaefer.zone>에서 호스팅되며 개인 사용은
무료입니다. 자체 호스팅의 경우 [저장소](https://gitlab.com/schaefer-services/synapse)를 참조하십시오.

## Synapse는 ChatGPT Memory와 어떻게 다릅니까?

| 기능 | ChatGPT Memory | Synapse |
|---------|---------------|---------|
| 저장소 | OpenAI 서버 | 본인 서버 |
| API 접근 | 아니오 | 예 (REST + MCP) |
| 다중 테넌트 | 아니오 | 예 (minds) |
| 커스텀 카테고리 | 아니오 | 예 (8개 카테고리) |
| 전문 검색 | 제한적 | FTS5 + 의미론적 |
| 자체 호스팅 | 아니오 | 예 |

## 어떤 LLM이 Synapse와 함께 작동합니까?

HTTP 호출을 하거나 MCP를 사용할 수 있는 모든 LLM:

- Claude (Anthropic) — MCP 또는 직접 API를 통해
- GPT-4 / GPT-3.5 (OpenAI) — function calling + API를 통해
- Gemini (Google) — function calling + API를 통해
- Llama / Mistral (로컬) — 커스텀 통합을 통해
- Synapse MCP 서버를 통한 모든 LLM

## Synapse를 직접 호스팅해야 합니까?

아니오. <https://synapse.schaefer.zone>의 호스팅 버전은 공용 사용 가능합니다.
자체 호스팅은 선택 사항입니다 (프라이버시, 사용자 정의, 또는 폐쇄망 환경용).

## 얼마나 많은 데이터를 저장할 수 있습니까?

호스팅 버전에는 엄격한 제한이 없습니다. 일반적인 사용:

- 마인드당 100-1000개 메모리
- 메모리당 1-10 KB (content 필드)
- 합계: 마인드당 ~10 MB

더 큰 규모의 경우, 자체 호스팅하십시오.

## 데이터가 비공개입니까?

네. 각 마인드는 격리되어 있습니다 ([다중 테넌시](/docs/concepts/multi-tenancy) 참조).
다른 사용자는 귀하의 데이터를 볼 수 없습니다. 호스팅 제공자 (Schäfer
Services)는 접근 권한이 있지만 사용자 데이터를 열람하지 않습니다.

최대 프라이버시를 위해, 자체 호스팅하십시오.

## 데이터를 내보낼 수 있습니까?

네. `GET /memory/mind-export`를 사용하여 모든 메모리를 JSON으로 내보내십시오.
[백업 및 복원](/docs/guides/backup-restore)을 참조하십시오.

## Mind Key를 분실하면 어떻게 됩니까?

Mind Key는 생성 시 한 번만 표시됩니다. 분실한 경우:

1. 이메일/비밀번호로 로그인하여 JWT 획득
2. `POST /minds`로 새 마인드 생성
3. 새 Mind Key 저장
4. (선택 사항) `DELETE /minds/:id`로 이전 마인드 삭제

키를 분실한 마인드의 메모리는 복구할 수 없습니다.

## 여러 LLM 에이전트가 마인드를 공유할 수 있습니까?

네. 동일한 Mind Key를 사용하는 모든 에이전트가 해당 마인드의 데이터를
공유합니다. 조정된 다중 에이전트 작업은 [다중 에이전트 조정](/docs/guides/multi-agent-coordination)을 참조하십시오.

## Synapse는 오프라인으로 작동합니까?

아니오, Synapse는 서버 (호스팅 또는 자체 호스팅)에 대한 인터넷 연결이
필요합니다. 오프라인 LLM의 경우, Synapse를 로컬로 실행하십시오.

## 메모리 검색은 얼마나 빠릅니까?

- FTS5 키워드 검색: 1000개 메모리에 대해 < 10ms
- 의미론적 검색: 1000개 메모리에 대해 50-100ms
- 전체 회상: 1000개 메모리에 대해 < 50ms

자세한 내용은 [FTS5 검색](/docs/concepts/fts5-search)을 참조하십시오.

## LLM 없이 Synapse를 사용할 수 있습니까?

네. Synapse는 일반 메모리 API입니다. 카테고리와 태그가 있는 영구적이고
검색 가능한 키-값 저장소의 이점을 얻을 수 있는 모든 애플리케이션에서
사용할 수 있습니다.

## 다음 단계

- [Synapse란 무엇입니까?](/docs/getting-started/what-is-synapse)
- [빠른 시작](/docs/getting-started/quick-start)
- [API FAQ](/docs/faq/api-faq)
