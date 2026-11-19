---
reviewer: claude
date: 2026-11-19
review_of: DSN-2
version: 0.6.0
reviewed_hash: sha256:4d8b4191a660ec15de030153
---

# Review DSN-2 0.6.0

- Reviewer: subagent Claude mới, cùng lượt với SPEC-8 2.2.0; chỉ đọc API-03, API-04, API-12, RZ-29, SPEC-8/R-29, SRC-102, SRC-103, SPEC-9 và DSN-3.
- Ngày: 2026-11-19
- Reviewer khác model: Codex chạy cho SPEC-8 2.2.0 (báo cáo specs/review/SPEC-8-2.2.0.md); không chạy riêng cho DSN-2.

## Phát hiện

| Mục | Loại | Phát hiện | Cách giải quyết |
| --- | --- | --- | --- |
| RZ-29 | 3 | Không đọc lại quyền đã cấp (SPEC-9/R-06) | RZ-29 đọc lại bằng listPermissions như DSN-3/RZ-06 (SRC-104#L18) |
| API-03, API-04 | 3, 2 | `outcome.shareFailed` không khớp enum; thiếu 422, 404 | `shareFailed` là trường riêng; 422 quá 5 tệp hoặc scope=this, 404 tệp của alias khác |
| API-04 | 5 | attachments với scope=this | Chỉ nhận với scope=all (SRC-104#L18) |
| API-12 | 2 | Thử lại cho khách đã gỡ | Chỉ khách hiện tại (SRC-104#L18) |
| RZ-29 | 2 | fileId trùng | Giữ một (SRC-104#L18) |
