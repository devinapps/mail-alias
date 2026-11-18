---
reviewer: claude
date: 2026-11-18
review_of: DSN-2
version: 0.4.0
reviewed_hash: sha256:579d9b1c4ea508833403422b
---

# Review DSN-2 0.4.0

- Reviewer: subagent Claude mới, chỉ đọc bộ revision và SRC-98.
- Ngày: 2026-11-18
- Reviewer khác model: Codex chạy lỗi (codex exit 1, 0 phát hiện; đầu ra thô ở ~/.skyline-guard/reports/mailalias/2026-11-18-codex-DSN-2-0.4.0.md). Đây là lỗi lượt review, không phải "không thấy vấn đề".

## Tệp đã đọc

- specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md
- specs/spec/SPEC-8-lich-calendar-meet.rev.md
- specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md
- specs/src/SRC-98-owner-answers-2026-11-18-chip-tep-tu-invite-ics-.md

## Phát hiện

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Cách giải quyết |
| --- | --- | --- | --- | --- |
| RZ-25 | 3 | "đọc lịch lỗi thì attachments rỗng" trái với API-11 lấy tệp từ thư | Calendar 500 làm mất chip | Sửa thành "attachments vẫn từ thư" (SRC-99#L18) |
| API-11 | 5 | "bỏ trùng tên và link" mơ hồ; `cancelled` mô tả khác RZ-25 | Bỏ trùng chỉ theo tên làm sai SPEC-5/AC-109 | Sửa thành "trùng cả tên lẫn link"; `cancelled` gồm thư METHOD:CANCEL và sự kiện trên lịch đã hủy |
| RZ-25 | 8 | Trạng thái thu gọn | Nhiều thư dùng chung trạng thái | State riêng của từng MessageCard, không lưu; nội dung rỗng không có nút (SRC-99#L18) |

## Ba điểm hàng đầu

1. Mất chip khi đọc lịch lỗi (đã sửa).
2. Định nghĩa trùng và cancelled (đã sửa).
3. Trạng thái thu gọn (đã chốt).
