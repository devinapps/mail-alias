---
review_of: DSN-1
version: 0.10.0
reviewed_hash: sha256:3e65fca1e6256711261a40c6
---

# Review DSN-1 0.10.0 (xóa hẳn hub, rich-content, chữ ký)

- Reviewer: subagent Claude mới, chỉ đọc
- Ngày: 2026-11-30
- Phần chữ ký đã review ở nhánh change/alias-signature (DSN-1 1.1.0, 13 phát hiện đã sửa trước khi chép); RZ-65, RZ-66 đã review ở nhánh change/rich-content (DSN-1 1.0.0). Lượt này soát phần chép và phần xóa hẳn hub (SRC-85) chưa từng được review.

## Tệp đã đọc

- specs/design/DSN-1-kien-truc-alias-mail-app.rev.md và bản 0.9.0
- specs/spec/SPEC-2 rev (R-24, AC-175..AC-181), SPEC-3 rev
- specs/src/SRC-85, SRC-142..SRC-147

## Phát hiện

| Mục | Vị trí | Loại | Phát hiện | Cách giải quyết |
| --- | --- | --- | --- | --- |
| Đánh số | DSN-1 rev | — | API-101..105, RZ-102..106 liền mạch, không tham chiếu số cũ | Không cần sửa |
| RZ-105 | DSN-1 rev | 7/5 | "các API trả lời, chuyển tiếp" không có mã | Đã sửa: chỉ API-76 (trả lời, chuyển tiếp qua `reply`) |
| RZ-101 | DSN-1 rev:308 | 3 | Trỏ bảng `message_index`, `mail_sync_cursor` và cột `admin_job.target_hub_id` không có DM nào định nghĩa | Còn mở: phần SRC-85, chưa sửa ở lượt này |
| RZ-101/DM-35 | DSN-1 rev:90 | 4 | "Xóa mọi bảng có FK tới hub" có thể xóa bản ghi sở hữu của alias đã chuyển hub | Còn mở: phần SRC-85 |
| RZ-101/DM-48 | DSN-1 rev:103 | 4 | Xóa admin_job kéo theo xóa conversion (lịch sử chuyển nhân viên) | Còn mở: phần SRC-85 |
| API-100 | DSN-1 rev:197 | 1 | Chặn cả job queued, SPEC-2/R-24 chỉ nói job đang chạy | Còn mở: phần SRC-85 |
| RZ-101 | DSN-1 rev:308 | 6 | Rollback và audit khi bị từ chối ít AC | Còn mở: phần SRC-85 |
| DM-07 | DSN-1 rev:62 | 5 | RESTRICT của DM-22, DM-35 có thể chặn xóa | Còn mở: phần SRC-85 |
| Lịch sử | DSN-1 rev | 5 | Dòng lịch sử 0.10.0 chỉ nói SRC-85 | revision_reason đã nêu đủ; dòng change log do lệnh approve viết |

## Ba điểm hàng đầu

1. Phần xóa hẳn hub (RZ-101) trỏ bảng, cột chưa định nghĩa và có thể xóa quá phạm vi SPEC-2/R-24 (còn mở, SRC-85).
2. API-100 chặn job queued khác SPEC-2/R-24 (còn mở, SRC-85).
3. Phần chữ ký và rich-content chép đúng.
