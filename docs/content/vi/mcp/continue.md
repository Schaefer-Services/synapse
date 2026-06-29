---
title: "MCP trong Continue.dev"
slug: "continue"
category: "mcp"
summary: "Kết nối Synapse với Continue.dev — trợ lý lập trình AI mã nguồn mở cho VS Code và JetBrains."
audience: ["human"]
tags: ["mcp", "continue", "vscode", "jetbrains"]
difficulty: "intermediate"
updated: "2026-06-27"
---

# MCP trong Continue.dev

Continue.dev là trợ lý lập trình AI mã nguồn mở cho VS Code và JetBrains IDE.
Với Synapse MCP, Continue có bộ nhớ cố định qua các phiên.

## Điều kiện tiên quyết

- VS Code hoặc JetBrains IDE
- Tiện ích mở rộng Continue.dev đã cài đặt
- Node.js 18+
- Synapse Mind Key của bạn

## Thiết lập

### Bước 1: Mở cấu hình Continue

Trong VS Code hoặc JetBrains:

1. Mở thanh bên tiện ích mở rộng Continue
2. Nhấp biểu tượng bánh răng → "Open config.json"

Hoặc chỉnh sửa `~/.continue/config.json` trực tiếp.

### Bước 2: Thêm Synapse MCP Server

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

### Bước 3: Tải lại Continue

Tải lại cửa sổ VS Code (Cmd+Shift+P → "Reload Window") hoặc khởi động lại IDE.

## Xác minh nó hoạt động

Trong chat Continue:

```
recall all my memories
```

Continue sẽ gọi `memory_recall` và phản hồi với bộ nhớ đã lưu của bạn.

## Mẫu phổ biến

### Ngữ cảnh dự án

```
recalling project context for this codebase
```

Continue gọi `memory_recall`, thấy bộ nhớ dự án của bạn và tiếp tục công việc
nơi bạn đã dừng.

### Mẫu review code

```
search memories: "code review checklist"
```

Continue tìm mẫu review code đã lưu của bạn và áp dụng chúng.

### Bộ nhớ lập trình cặp

```
store this: "User prefers functional style over OOP for this project.
Decided 2026-06-27."
```

Continue lưu nó dưới dạng bộ nhớ `preference`.

## Khắc phục sự cố

### MCP server không kết nối

1. Kiểm tra `~/.continue/config.json` là JSON hợp lệ
2. Xác minh Node.js: `node --version`
3. Kiểm tra bảng điều khiển output của Continue (View → Output → Continue)
4. Khởi động lại IDE

### Công cụ không xuất hiện

- Xác minh phiên bản Continue hỗ trợ MCP (≥ 0.9.x)
- Kiểm tra biến môi trường `SYNAPSE_MIND_KEY` được đặt trong cấu hình
- Tìm lỗi MCP trong nhật ký Continue

## Bước tiếp theo

- [Thiết lập Claude Desktop](/docs/mcp/claude-desktop)
- [Client MCP tùy chỉnh](/docs/mcp/custom-client)
