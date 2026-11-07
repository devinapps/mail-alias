---
review_of: SPEC-3
version: 0.4.0
reviewed_hash: sha256:18346dc7cf51c8735f15c1c8
---

# Review SPEC-3 0.4.0 (R-32 mật khẩu tài khoản tạo lại, AC-144; SRC-70)

- Reviewer: subagent Claude mới, chỉ đọc (2026-11-07), chung với DSN-1 0.5.0
- Tệp đã đọc: SPEC-3 revision 0.4.0 (diff với 0.3.0), SRC-70, apps/api/src/mail-import/return-steps.service.ts, migration 0049

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Giải quyết |
|---|---|---|---|---|
| R-32 | — | Mật khẩu ngẫu nhiên, buộc đổi có nguồn SRC-70#L20 | Không có | Giữ |
| AC-128 / F-11 | 6 Weak AC | Chưa có AC kiểm mật khẩu và buộc đổi | Tài khoản mới nhận mật khẩu cố định mà không AC nào bắt | Đã sửa: thêm AC-144, PLAN-4/TK-63 |

## Ba điểm hàng đầu
1. Hướng nghiệp vụ đúng nguồn, không chặn duyệt.
2. Thiếu AC: đã thêm AC-144.
3. Không còn mục mở.
