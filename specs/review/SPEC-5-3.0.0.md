---
reviewer: claude
date: 2026-11-18
review_of: SPEC-5
version: 3.0.0
reviewed_hash: sha256:7c53d5bc18bf6f9244195af3
---

# Review SPEC-5 3.0.0

- Reviewer: subagent Claude mới, chỉ đọc bộ revision SPEC-5 3.0.0, SPEC-8 2.0.0, DSN-2 0.4.0, SRC-98 và các SRC được trích.
- Ngày: 2026-11-18
- Reviewer khác model: Codex chạy lỗi (codex exit 1, 0 phát hiện; đầu ra thô ở ~/.skyline-guard/reports/mailalias/2026-11-18-codex-SPEC-5-3.0.0.md). Đây là lỗi lượt review, không phải "không thấy vấn đề".

## Tệp đã đọc

- specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md
- specs/spec/SPEC-8-lich-calendar-meet.rev.md
- specs/src/SRC-98-owner-answers-2026-11-18-chip-tep-tu-invite-ics-.md
- specs/src/SRC-87..SRC-97

## Phát hiện

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Cách giải quyết |
| --- | --- | --- | --- | --- |
| AC-100, AC-104, AC-109, AC-111, AC-113, AC-114, AC-115 | 3, 6 | Tiền đề vẫn là "sự kiện có tệp" dù R-20 lấy từ ATTACH của thư | Mã đọc từ lịch vẫn qua AC | Các AC đổi tiền đề thành "invite.ics có ATTACH" |
| R-20, AC-103 | 4 | Nguồn của "đã hủy" chưa rõ | Thư cũ chưa đồng bộ mà sự kiện đã hủy | Owner: thư METHOD:CANCEL hoặc sự kiện trên lịch đã hủy (SRC-99#L18); AC-116 |
| R-20 | 2 | Đọc lịch lỗi | Mất chip | Owner: vẫn hiện chip từ thư (SRC-99#L18); AC-117 |
| R-20 | 2 | ATTACH nhị phân hay tệp lịch hỏng (inference) | Không rõ thẻ hiện gì | Bộ đọc ICS chỉ nhận ATTACH https (SPEC-8/R-27); tệp lịch hỏng thì thẻ không có dữ liệu như SPEC-8/R-25 đã có; không thêm AC |

## Ba điểm hàng đầu

1. Tiền đề AC chưa theo nguồn mới (đã sửa).
2. Nguồn trạng thái hủy (đã chốt).
3. Đọc lịch lỗi (đã chốt).
