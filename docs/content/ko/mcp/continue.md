---
title: "Continue.dev에서 MCP"
slug: "continue"
category: "mcp"
summary: "Synapse를 Continue.dev에 연결 — VS Code 및 JetBrains용 오픈 소스 AI 코딩 어시스턴트."
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# Continue.dev에서 MCP

Continue.dev는 VS Code 및 JetBrains IDE용 오픈 소스 AI 코딩 어시스턴트입니다.
Synapse MCP를 사용하면 Continue가 세션 간에 영구 메모리를 얻습니다.

## 사전 요구 사항

- VS Code 또는 JetBrains IDE
- Continue.dev 확장 설치
- Node.js 18+
- 귀하의 Synapse Mind Key

## 설정

### 1단계: Continue 구성 열기

VS Code 또는 JetBrains에서:

1. Continue 확장 사이드바 열기
2. 기어 아이콘 클릭 → "Open config.json"

또는 `~/.continue/config.json`을 직접 편집하십시오.

### 2단계: Synapse MCP 서버 추가

```json
{
  "mcpServers": {
    "synapse": {
      "command": "npx",
      "args": ["-y", "synapse-mcp-api@latest"],
      "env": {
        "SYNAPSE_MIND_KEY": "mk_YOUR_MIND_KEY_HERE",
        "SYNAPSE_URL": "https://synapse.schaefer.zone"
      }
    }
  }
}
```

### 3단계: Continue 다시 로드

VS Code 창 다시 로드 (Cmd+Shift+P → "Reload Window") 또는 IDE 재시작.

## 작동 확인

Continue 채팅에서:

```
recall all my memories
```

Continue이 `memory_recall`을 호출하고 저장된 메모리로 응답해야 합니다.

## 일반적인 패턴

### 프로젝트 컨텍스트

```
recalling project context for this codebase
```

Continue이 `memory_recall`을 호출하여 프로젝트 메모리를 보고, 중단한 곳에서
작업을 계속합니다.

### 코드 리뷰 패턴

```
search memories: "code review checklist"
```

Continue이 저장된 코드 리뷰 패턴을 찾아 적용합니다.

### 페어 프로그래밍 메모리

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

Continue이 `preference` 메모리로 저장합니다.

## 문제 해결

### MCP 서버가 연결되지 않음

1. `~/.continue/config.json`이 유효한 JSON인지 확인
2. Node.js 확인: `node --version`
3. Continue의 출력 패널 확인 (View → Output → Continue)
4. IDE 재시작

### 도구가 나타나지 않음

- Continue 버전이 MCP를 지원하는지 확인 (≥ 0.9.x)
- 구성에서 `SYNAPSE_MIND_KEY` 환경 변수가 설정되었는지 확인
- Continue의 로그에서 MCP 오류 확인

## 다음 단계

- [Claude Desktop 설정](/docs/mcp/claude-desktop)
- [커스텀 MCP 클라이언트](/docs/mcp/custom-client)
