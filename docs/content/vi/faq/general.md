---
title: "FAQ chung"
slug: "general"
category: "faq"
summary: "Câu hỏi phổ biến về Synapse — nó là gì, hoạt động ra sao, dành cho ai."
audience: ["human", "llm"]
tags: ["faq", "general", "intro"]
difficulty: "beginner"
updated: "2026-06-27"
---

# FAQ chung

Các câu hỏi phổ biến về Synapse.

## Synapse là gì?

Synapse là API bộ nhớ cố định cho LLM agent. Nó cung cấp cho trợ lý AI của bạn
một bộ não vĩnh viễn, có thể truy vấn, tồn tại qua các phiên. Thay vì quên mọi
thứ khi chat đóng, LLM lưu và truy xuất bộ nhớ qua một HTTP API đơn giản.

**Tìm hiểu thêm:** [Synapse là gì?](/docs/getting-started/what-is-synapse)

## Synapse dành cho ai?

- **Nhà phát triển LLM agent** cần trạng thái cố định
- **Power user** chạy LLM cục bộ với agent tùy chỉnh
- **Nhóm** xây dựng trợ lý AI với bộ nhớ chung
- **Kỹ sư tự động hóa** xâu chuỗi lệnh gọi LLM qua các phiên

## Synapse có miễn phí không?

Synapse được lưu trữ tại <https://synapse.schaefer.zone> và miễn phí cho sử dụng
cá nhân. Để tự lưu trữ, xem [repo](https://gitlab.com/schaefer-services/synapse).

## Synapse khác với ChatGPT Memory như thế nào?

| Tính năng | ChatGPT Memory | Synapse |
|---------|---------------|---------|
| Lưu trữ | Server OpenAI | Server của bạn |
| Truy cập API | Không | Có (REST + MCP) |
| Multi-tenant | Không | Có (mind) |
| Danh mục tùy chỉnh | Không | Có (8 danh mục) |
| Tìm kiếm toàn văn | Hạn chế | FTS5 + ngữ nghĩa |
| Tự lưu trữ | Không | Có |

## LLM nào hoạt động với Synapse?

Bất kỳ LLM nào có thể thực hiện lệnh gọi HTTP hoặc sử dụng MCP:

- Claude (Anthropic) — qua MCP hoặc API trực tiếp
- GPT-4 / GPT-3.5 (OpenAI) — qua function calling + API
- Gemini (Google) — qua function calling + API
- Llama / Mistral (cục bộ) — qua tích hợp tùy chỉnh
- Bất kỳ LLM nào qua Synapse MCP server

## Tôi có cần tự lưu trữ Synapse không?

Không. Phiên bản được lưu trữ tại <https://synapse.schaefer.zone> có sẵn cho sử
dụng công khai. Tự lưu trữ là tùy chọn (cho quyền riêng tư, tùy chỉnh hoặc môi
trường air-gapped).

## Tôi có thể lưu bao nhiêu dữ liệu?

Không có giới hạn cứng trên phiên bản được lưu trữ. Sử dụng điển hình:

- 100-1000 bộ nhớ mỗi mind
- 1-10 KB mỗi bộ nhớ (trường content)
- Tổng: ~10 MB mỗi mind

Cho quy mô lớn hơn, tự lưu trữ.

## Dữ liệu của tôi có riêng tư không?

Có. Mỗi mind được cách ly (xem [Multi-Tenancy](/docs/concepts/multi-tenancy)).
Người dùng khác không thể thấy dữ liệu của bạn. Nhà cung cấp dịch vụ lưu trữ
(Schäfer Services) có quyền truy cập nhưng không xem dữ liệu người dùng.

Cho quyền riêng tư tối đa, tự lưu trữ.

## Tôi có thể xuất dữ liệu không?

Có. Sử dụng `GET /memory/mind-export` để xuất tất cả bộ nhớ dưới dạng JSON. Xem
[Sao lưu & Khôi phục](/docs/guides/backup-restore).

## Điều gì xảy ra nếu tôi mất Mind Key?

Mind Key chỉ hiển thị một lần khi tạo. Nếu mất:

1. Đăng nhập với email/mật khẩu để lấy JWT
2. Tạo mind mới qua `POST /minds`
3. Lưu Mind Key mới
4. (Tùy chọn) Xóa mind cũ qua `DELETE /minds/:id`

Bạn không thể khôi phục bộ nhớ từ một mind mà key đã mất.

## Nhiều LLM agent có thể chia sẻ một mind không?

Có. Tất cả agent sử dụng cùng Mind Key chia sẻ dữ liệu mind đó. Cho công việc
điều phối multi-agent, xem [Điều phối Multi-Agent](/docs/guides/multi-agent-coordination).

## Synapse có hoạt động ngoại tuyến không?

Không, Synapse yêu cầu kết nối internet đến server (hoặc được lưu trữ hoặc tự
lưu trữ). Cho LLM ngoại tuyến, chạy Synapse cục bộ.

## Tìm kiếm bộ nhớ nhanh như thế nào?

- Tìm kiếm từ khóa FTS5: < 10ms cho 1000 bộ nhớ
- Tìm kiếm ngữ nghĩa: 50-100ms cho 1000 bộ nhớ
- Thu hồi đầy đủ: < 50ms cho 1000 bộ nhớ

Xem [Tìm kiếm FTS5](/docs/concepts/fts5-search) để biết chi tiết.

## Tôi có thể sử dụng Synapse mà không có LLM không?

Có. Synapse là API bộ nhớ chung. Bạn có thể sử dụng nó từ bất kỳ ứng dụng nào
được lợi từ lưu trữ key-value cố định, có thể tìm kiếm với danh mục và tag.

## Bước tiếp theo

- [Synapse là gì?](/docs/getting-started/what-is-synapse)
- [Quick Start](/docs/getting-started/quick-start)
- [FAQ API](/docs/faq/api-faq)
