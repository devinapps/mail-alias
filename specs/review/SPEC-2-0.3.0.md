---
review_of: SPEC-2
version: 0.3.0
reviewed_hash: sha256:6d4b89bcc53b67eb1d0bc9ea
---

# Review SPEC-2 0.3.0 (R-18 chuyển hộp thư nhân viên thành alias, SRC-63)

- Reviewer: subagent Claude mới, chỉ đọc, không có lịch sử hội thoại
- Ngày: 2026-11-06
- Tệp đã đọc: SPEC-2 revision 0.3.0 (diff với 0.2.0), BRIEF-1, SRC-63, SRC-1 (L124, L356, L381, L385, L389), reference/spec-logic.md

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Giải quyết |
|---|---|---|---|---|
| R-18 | 2 Missing path | Thư đến sau lần chép đạt, trước khi hub giữ địa chỉ, nằm lại tài khoản cũ rồi mất khi xóa | Chép đạt 10:00, thư tới 10:02, hub gắn 10:05 | Owner chọn chép bù trước khi cho xóa (SRC-63#L33): R-18 sửa, thêm AC-159 |
| R-18 / AC-156 | 2 Missing path | Vòng chép không có giới hạn hay đường lỗi | Hộp thư nhận thư liên tục, job chạy mãi | Owner chọn 5 lượt hoặc 60 phút (SRC-63#L37): R-18 sửa, thêm AC-158 |
| R-18 | 2 Missing path | Tên `.old-<ngày>` có thể trùng | Chuyển đổi hai lần trong một ngày | Owner chọn hậu tố -2, -3 (SRC-63#L41): R-18 sửa, thêm AC-157 |
| AC-156 | 6 Weak AC | Không thử biên múi giờ | Bắt đầu 23:50 ngày 05/11, đổi tên 00:10 ngày 06/11 | Đã sửa: AC-156 có giờ cụ thể quanh nửa đêm |
| AC-87 | 4 Hidden decision | "<tên cũ>" chưa rõ là tên nào | Admin không nhận ra tài khoản | Owner chọn hiện cả hai (SRC-63#L45): R-18, AC-87 sửa |
| AC-87 | 8 Missing screen state | Thiếu ca Hủy, lỗi Google, xóa lần hai, hai admin | Hai admin cùng bấm Xóa | Một phần: DSN-1/API-51 nêu 404 và xóa lần hai trả 200; ca Hủy và lỗi Google để màn hình (TK-49) |
| AC-55 | 6 Weak AC | Thiếu ca hub giữ địa chỉ mà bản sao chưa kiểm | Xóa mở khi copy_verified false | Đã phủ bởi AC-159 (chép bù còn phần chưa chép thì từ chối xóa) |
| R-18 / AC-86 | 1 Unsupported / 2 Missing path | Chiều ngược thiếu bước chép theo ACC-035 và ca tài khoản cũ đã xóa | Chuyển ngược sau khi đã xóa tài khoản cũ | Mở: thuộc chiều ngược (PLAN-3/TK-46), hỏi owner khi làm task đó |
| R-18 | 2 Missing path | Hai lần chuyển đổi cùng địa chỉ | Hai job convert em.vo cùng lúc | Đã giải quyết ở DSN-1/RZ-39: giữ khóa địa chỉ suốt job, lần thứ hai 409 |
| Bảng trạng thái | 5 Ambiguity (inference) | Không có trạng thái "đang chuyển đổi" | Tạo alias em.vo trong lúc job chép | Đã giải quyết bằng khóa địa chỉ của RZ-25 bước 1 giữ suốt job |
| AC-54 | 6 Weak AC | Chạy thử không kiểm tên `.old-` dự kiến | Admin không biết trước tên mới | Mở: nhỏ, để TK-45 trả tên dự kiến trong `steps[]` |

## Ba điểm hàng đầu
1. Thư đến trong khoảng chờ: đã giải quyết bằng chép bù (SRC-63#L33).
2. Vòng chép không giới hạn và trùng tên: đã giải quyết (SRC-63#L37, #L41).
3. Chiều ngược thiếu bước chép: mở, xử lý ở TK-46.
