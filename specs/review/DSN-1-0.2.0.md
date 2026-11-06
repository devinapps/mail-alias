---
review_of: DSN-1
version: 0.2.0
reviewed_hash: sha256:79cce2265b08d48b2696446e
---

# Review DSN-1 0.2.0 (realize SPEC-1/R-15 1.0.0, SRC-59)

- Reviewer: subagent Claude mới, chỉ đọc, không có lịch sử hội thoại
- Ngày: 2026-11-06
- Tệp đã đọc: specs/design/DSN-1-kien-truc-alias-mail-app.rev.md (diff với 0.1.2), SPEC-1 revision 1.0.0, SRC-59

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Giải quyết |
|---|---|---|---|---|
| RZ-15 | 3 Contradiction | Trigger chặn UPDATE/DELETE không nêu bảng, trong khi cần UPDATE `acknowledged_at` | Trigger áp lên `password_reset_notice` làm đăng nhập lỗi | Đã sửa: trigger trên `security_history`; `password_reset_notice` chỉ cho UPDATE `acknowledged_at` từ NULL |
| DM-13 / DM-09 | 4 Hidden decision | `acknowledged_at >= session.created_at` cần cùng `now()` | `created_at` lấy giờ app, lớn hơn 1 ms, phiên báo mất thông báo | Đã sửa: DM-09 gán `now()` của giao dịch, RZ-15 nêu cùng `now()` |
| API-01 / API-03 | 6 / 3 | Không nói API-01 đọc trước hay sau UPDATE | Đọc sau UPDATE với giờ lệch thì mất thông báo | Đã sửa: API-01 đọc sau UPDATE trong cùng giao dịch |
| RZ-15 | 2 Missing path (inference) | Hai đăng nhập mật khẩu tự đặt cùng lúc | Một phiên có thông báo, một không | Mở: hỏi owner có chấp nhận không |
| RZ-15 | 4 Hidden decision | `must_change_password` = false làm đại diện "mật khẩu alias tự đặt" | Tài khoản admin tạo hay chuyển dữ liệu | Giữ: các tài khoản đó không có dòng `password_reset_notice` |

## Ba điểm hàng đầu
1. Trigger có thể chặn chính UPDATE đánh dấu: đã sửa.
2. Hai mốc thời gian phải cùng `now()`: đã sửa.
3. Đăng nhập đồng thời: chờ owner.
