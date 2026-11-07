---
review_of: DSN-1
version: 0.4.0
reviewed_hash: sha256:7238e15d86df511acb62ec73
---

# Review DSN-1 0.4.0 (RZ-36, RZ-39, RZ-71, RZ-76, DM-33, DM-48, API-50..52, API-82, API-84..86; SRC-65..69)

- Reviewer: subagent Claude mới, chỉ đọc, bốn lượt (2026-11-07), chung với SPEC-2 0.4.0 và SPEC-3 0.3.0
- Tệp đã đọc: DSN-1, SPEC-2, SPEC-3 (revision), SRC-65..69, reference/spec-logic.md

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Giải quyết |
|---|---|---|---|---|
| API-84 / RZ-39 | 3 Contradiction | Hai chuỗi chuyển địa chỉ | — | API-84, API-85 không còn route; RZ-39 là đường duy nhất (SRC-67) |
| API-52 / API-86 | 3 Contradiction | Hai đường chiều ngược | — | API-52 không còn route (SRC-68#L19) |
| RZ-76 | 2 / 3 | "Tài khoản cũ còn" qua dòng conversion không có ở đường SPEC-3 | Tạo lan@ mới khi .old còn | Đường duy nhất tạo alias từ hộp thư là RZ-39 nên luôn có conversion |
| RZ-36 | 2 Missing path | Allowlist thiếu đích chép bù | Bước chép bù bị chặn | Thêm địa chỉ alias và tài khoản mới trong lượt API-86 |
| DM-48 / RZ-39 | 2 Missing path | Thiếu mốc cho 10 phút, chạy lại, thấy thư thật | Tiến trình chết sau khi chốt tên | Thêm step (thứ tự cố định), wait_started_at, renamed_at, hub_holds_at, step_error, accepted_message_ids |
| DM-46 | 3 Contradiction | subject_kind address vi phạm CHECK; khóa đổi giữa các lần chạy | Sự cố không bao giờ đóng | Khóa (account, conversion.account_id, convert:<bước>), mở khi dừng, đóng khi qua bước |
| API-50 | 1 Unsupported | Boolean chấp nhận mọi thư lỗi | Thư lỗi mới bị bỏ ngầm | accepted_message_ids, chỉ id đã liệt kê (SRC-68#L25) |
| RZ-39 thư thử 3 | 3 Contradiction | Dùng probe RZ-28 hạn 10 phút | Phút 7 | Tách riêng, hạn 5 phút |

Còn mở (inference, không chặn): lựa chọn gửi lại thư thử mỗi phút; chạy lại không bắt buộc password.

## Ba điểm hàng đầu
1. Một đường cho mỗi chiều: đã giải quyết.
2. Dữ liệu bước đủ cho chạy lại và điều kiện xóa: đã giải quyết.
3. Khóa cảnh báo ổn định: đã giải quyết.
