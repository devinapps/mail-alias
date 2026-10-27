# Phát hiện review còn mở, chuyển sang DSN hoặc bản sửa sau (2026-10-27)

Owner chọn phương án A (SRC-13): vòng hỏi cuối chỉ xử lý mâu thuẫn và marker mở; SPEC-1 0.2.1, SPEC-2 0.2.0, SPEC-3 0.2.0, SPEC-4 0.1.0 duyệt với `--skip-review`. Các phát hiện dưới đây lấy từ báo cáo review vòng 4 (specs/review/), chưa được text SPEC hiện tại giải quyết.

Phân loại:
- **DSN**: cơ chế, đồng thời, đường lỗi kỹ thuật; quyết trong DSN, không đổi hành vi quan sát được.
- **Owner**: hành vi quan sát được; cần câu hỏi cho owner rồi revision SPEC (luồng change). Mỗi câu hỏi phải kèm đề xuất dựa trên SPEC, BRIEF hoặc SRC.
- **AC**: thiếu AC hoặc sửa câu chữ, hành vi đã nêu; sửa ở revision sau, không cần owner quyết.

## SPEC-1 (specs/review/SPEC-1-0.2.1.md)

| # | Mục | Nội dung | Loại |
| --- | --- | --- | --- |
| 7 | R-12 | Hai lần sai đồng thời khi bộ đếm ở 4: chỉ một lần khóa | DSN |
| 8 | R-08, AC-78, AC-109 | "Tối đa một email mỗi giờ" là cửa sổ trượt 60 phút hay theo giờ đồng hồ | Owner |
| 9 | R-14, R-15, AC-96 | Biên đúng 30 ngày của thông báo đặt lại mật khẩu | Owner |
| 10 | R-16, AC-31 | Mã HTTP khi admin gọi chức năng hộp thư (SRC-1#L317 chỉ nói "refused") | Owner |
| 11 | AC-45, N-01 | p95 production 7 ngày (SRC-1#L333) đặt ở SPEC-1 hay SPEC-4 | Owner |
| 12 | X-08, R-12, AC-72 | Mật khẩu tạm có gỡ khóa theo IP không | Owner |

## SPEC-2 (specs/review/SPEC-2-0.2.0.md)

| # | Mục | Nội dung | Loại |
| --- | --- | --- | --- |
| 1 | Change log | Dòng 0.2.0 còn tả thứ tự cũ "thêm hub đích trước" và ngoại lệ đối soát | AC |
| 2 | R-15 | Mạo danh hộp thư đang chuyển đổi (SRC-8#L41) vượt SRC-1#L314, chưa ghi và chưa có AC | Owner |
| 3 | N-02 | "Khoảng 1 s" so với thử lại tới 10 phút | Owner |
| 4 | R-06 | Back-off send-as dừng sau 4 lần hay chạy tới 10 phút | Owner |
| 5 | R-03 | Cách app chứng minh group là của chính alias | DSN |
| 6 | R-13 | Thêm hub không chặn hộp thư kiểm tra hay hộp thư liên kết | Owner |
| 7 | R-08, R-10 | Alias có vai trò admin có tính là "admin enabled khác" | Owner |
| 8 | R-04 | Không có AC cho tạo đồng thời khi còn nhiều chỗ | AC |
| 9 | Bảng R-11 | Bảng chưa tính chỗ đã giữ (tải + giữ < sức chứa) | AC |
| 10 | R-23, AC-02 | Lời gọi bị 403 có ghi audit không | Owner |
| 11 | R-14, AC-110 | Lượt 02:00 bị lỡ thì chạy bù thế nào | Owner (cơ chế lịch: DSN) |
| 12 | R-21 | Preview retire có cộng dồn tải của các alias đã gợi ý | Owner |
| 13 | R-04, R-08 | "Giao dịch có khóa" là cách xây, không phải hành vi | DSN |
| 14 | R-02 | Thiếu AC cho hub ID không tồn tại | AC |

## SPEC-3 (specs/review/SPEC-3-0.2.0.md)

| # | Mục | Nội dung | Loại |
| --- | --- | --- | --- |
| G2 | R-06 | "Spam xác định lúc thư tới" chưa có mốc kiểm được | Owner |
| G3 | X-08, DF-04 | Xóa từ Spam rồi Restore làm đếm lại 30 ngày, spam có thể ở mãi | Owner |
| G4 | R-05, R-17 | Undo hay Restore trả lại thư nào khi một hội thoại bị xóa nhiều lần | Owner |
| G5 | X-09, S-01 | X-09 xuất phát từ active, tên sự kiện bỏ sót thư đã archive | AC |
| G6 | R-31 | UNREAD thành chưa đọc cho mọi alias sở hữu, kể cả alias gửi | Owner |
| G7 | P-08 | Ô Admin chưa trích R-32; thiếu AC alias gọi chức năng quay lại bị từ chối | AC |
| G8 | Lưới trạng thái | Thiếu AC cho thư Imported bị gắn SPAM sau | AC |
| G9 | R-07 | Hiển thị khi thư đúng 24 giờ tuổi | Owner |
| G10 | F9 vòng 4 | Alias sở hữu đã bị purge có tính là "đã xóa" trong bảng R-17 | Owner |
| – | R-32 | Chép cả thư Imported trước cutover, rộng hơn SRC-1#L146 (theo SRC-10#L40) | Owner xác nhận |
| – | R-32 | Trạng thái gắn sao được chép nguyên khi quay lại hộp thư thật | Owner xác nhận |

## SPEC-4 (specs/review/SPEC-4-0.1.0.md)

| # | Mục | Nội dung | Loại |
| --- | --- | --- | --- |
| 1 | R-12, AC-133 | Một lỗi mạo danh tạm (503) có đặt dấu ngay không | Owner |
| 2 | X-10, X-12, F-02 | Thao tác đồng thời: hai rollback, rollback trong lúc chạy lại kiểm live | DSN |
| 3 | R-18, AC-51, AC-103 | Bản ghi audit feature switch khi phát hành lỗi, ở S-08 hay bị rollback | Owner |
| 4 | R-10 | Câu 18:00–08:00 trái AC-67, AC-68; ai gửi thông báo bảo trì | Owner |
| 5 | R-11 | Mốc của "nhắc mỗi giờ"; sự cố hết đúng lúc nhắc | DSN |
| 6 | AC-26 | Đo lịch tuần và Drive chưa gắn giai đoạn phát hành (SRC-6#L24) | Owner |
| 7 | AC-83, R-17 | Thiếu AC xóa log sau 90 ngày và "cấu hình được" | AC |
| 8 | R-23, Scope | BRIEF-1/C-53 chưa có trong Scope; nửa "mỗi lần phát hành kiểm lại bằng chứng với giả mạo thật" chưa SPEC nào nhận | Owner |
| 9 | P-06, R-18 | Ai được commit cấu hình production, bảo vệ nhánh | DSN |
| – | R-23 | Công tắc không bị phát hành ghi đè, là ngoại lệ của SRC-1#L368 (owner chấp nhận ở SRC-11#L40, SRC-13#L21) | Ghi nhận |

## Máy kiểm thứ hai (audit.mjs, plugin skyline-guard 0.4.0)

Báo 56 lỗi: 53 T03 (rule không có AC) và 3 G07 (duyệt không review), đều trên các bản outline 0.1.0 đã duyệt của SPEC-2 và SPEC-3, nơi phương pháp không đòi AC hay review. Hai máy kiểm đọc lệch nhau ở điểm này; đây là lỗi plugin cần báo, không phải lỗi spec. Các lỗi này hết khi revision full được duyệt.
