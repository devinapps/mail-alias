---
review_of: SPEC-2
version: 0.4.0
reviewed_hash: sha256:bc889f06a34be2c27266479f
---

# Review SPEC-2 0.4.0 (R-18 một đường chuyển đổi, R-15, AC-160..167; SRC-65..69)

- Reviewer: subagent Claude mới, chỉ đọc, bốn lượt (2026-11-07), chung với SPEC-3 0.3.0 và DSN-1 0.4.0
- Tệp đã đọc: SPEC-2, SPEC-3, DSN-1 (revision), SRC-1, SRC-63, SRC-65, SRC-66, SRC-67, SRC-68, SRC-69, reference/spec-logic.md

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Giải quyết |
|---|---|---|---|---|
| R-18 / SPEC-3 R-27 | 3 Contradiction | Hai đường chuyển địa chỉ (SPEC-2 job và SPEC-3 cutover) lệch nhau | Cùng một hộp thư, hai quy tắc dừng khác nhau | Owner gộp về R-18 (SRC-67#L20) |
| R-18 chiều ngược | 3 Contradiction | API-52 không chép thư, API-86 có chép | Alias trở lại mất thư | Owner chọn một đường có chép thư (SRC-68#L19) |
| R-18 chạy lại | 2 Missing path | Mốc 10 phút gắn lúc đổi tên, chạy lại kẹt | Chạy lại 22:20 dừng ngay | Owner: thêm 10 phút mới (SRC-68#L23); AC-163 |
| R-18 thư hỏng | 2 Missing path | Thư hỏng vĩnh viễn chặn job | Không bao giờ qua bước chép | Owner: admin xác nhận đúng các thư đã liệt kê (SRC-68#L27); AC-165 |
| R-18 xóa | 3 / 1 | Thư đã bỏ mâu thuẫn điều kiện xóa; "thấy thư thật" trích sai dòng | Xóa làm mất bản gốc duy nhất | Owner: cho xóa, hộp thoại nêu số thư sẽ mất (SRC-69#L19); trích SRC-1#L146; AC-87, AC-166 |
| R-18 thư thử | 5 / 6 | Thư thử nào, chờ bao lâu, biên | Thư thử sau gắn hub tới phút 7 | Owner: 3 thư, mỗi thư 5 phút (SRC-66#L27); biên theo R-06; AC-161, AC-164, AC-167 |
| R-15 | 3 Contradiction | Luồng trở lại hộp thư thật không có trong danh sách mạo danh | Chép vào .old bị chặn | Đã thêm (SRC-65#L17, #L19) |
| R-18 file, lịch chiều ngược | 1 / 2 | SRC-1#L356 chép cả file và lịch | Alias trở lại thấy 0 file | Owner: sau MVP (SRC-69#L23) |

Còn mở (inference, không chặn): biên đúng mốc theo R-06 do thiết kế chọn; thư thử gửi lại mỗi phút là lựa chọn DSN.

## Ba điểm hàng đầu
1. Một đường chuyển đổi và một đường chiều ngược: đã giải quyết (SRC-67, SRC-68).
2. Chạy lại và thư hỏng: đã giải quyết (SRC-68).
3. Điều kiện xóa tài khoản cũ: đã giải quyết (SRC-69).
