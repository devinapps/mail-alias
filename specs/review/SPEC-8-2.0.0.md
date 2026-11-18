---
reviewer: claude
date: 2026-11-18
review_of: SPEC-8
version: 2.0.0
reviewed_hash: sha256:6f83f4872687e99ef5f93725
---

# Review SPEC-8 2.0.0

- Reviewer: subagent Claude mới, chỉ đọc bộ revision SPEC-5 3.0.0, SPEC-8 2.0.0, DSN-2 0.4.0, SRC-98 và các SRC được trích.
- Ngày: 2026-11-18
- Reviewer khác model: Codex chạy lỗi (codex exit 1, 0 phát hiện; đầu ra thô ở ~/.skyline-guard/reports/mailalias/2026-11-18-codex-SPEC-8-2.0.0.md). Đây là lỗi lượt review, không phải "không thấy vấn đề".

## Tệp đã đọc

- specs/spec/SPEC-8-lich-calendar-meet.rev.md
- specs/src/SRC-98-owner-answers-2026-11-18-chip-tep-tu-invite-ics-.md
- specs/src/SRC-94..SRC-97

## Phát hiện

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Cách giải quyết |
| --- | --- | --- | --- | --- |
| AC-120 | 3 | AC nói đọc lịch lỗi thì không có chip, trái với SRC-98#L19 (chip lấy từ thư) | Calendar lỗi làm mất chip dù invite.ics có ATTACH | Owner: đọc lịch lỗi vẫn hiện chip từ thư (SRC-99#L18); AC-120 sửa |
| R-25, AC-121 | 8 | Không nói trạng thái thu gọn giữ thế nào với nhiều thư, mở lại, nội dung rỗng | Bấm Hiện ở một thư làm mọi thư mở | Owner: mỗi thư riêng, mở lại thì thu gọn, nội dung rỗng không có nút (SRC-99#L18); AC-123 |

## Ba điểm hàng đầu

1. Chip mất khi đọc lịch lỗi (đã sửa).
2. Trạng thái thu gọn với nhiều thư (đã chốt, AC-123).
3. Mục khác của SPEC-8 không đổi trong revision này.
