---
review_of: DSN-1
version: 0.1.2
reviewed_hash: sha256:8fa6f0c9aa7470101b4d516f
---

# Review DSN-1 revision 0.1.2 (draft) so với 0.1.1 (approved)

Reviewer: subagent độc lập (Claude, không có lịch sử hội thoại, chỉ đọc), ngày 2026-10-28. Báo cáo gốc được lưu lại dưới dạng bảng; cột "Cách giải quyết" do tác giả ghi sau khi sửa bản nháp.

## Các tệp đã đọc

- Artifact: `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md`; bản đối chiếu `specs/design/DSN-1-kien-truc-alias-mail-app.md` (0.1.1), có chạy `diff`.
- Trong DSN: CMP-13, DM-01..DM-19, DM-23..DM-26, DM-31..DM-34, DM-45, API-56/57/59/62, RZ-19, RZ-25, RZ-29, RZ-30, RZ-35, RZ-37, RZ-38, RZ-43, RZ-45, RZ-46, RZ-51, RZ-52, RZ-53, RZ-56, RZ-70, RZ-87, RZ-88, RZ-94, RZ-100, DEC-18, DEC-22, IC-04.
- SPEC cha: SPEC-2 (DF-06/07/08, R-08, R-09, R-14, R-17, R-19, R-21..23), SPEC-3 (R-01, R-05..R-09, R-12, R-26, R-30, R-31, N-01/N-02, DF-01..09), SPEC-4 (R-11, R-24, DF-11, T-01, T-10).
- Nguồn: SRC-1, SRC-17 (Q8), SRC-18 (Q4 đến Q6), SRC-20, SRC-21, SRC-23. Sổ tay: `spec-logic.md`.

## Kết luận của reviewer

Khẳng định của tác giả ở bản nháp đầu ("chỉ là chi tiết lưu trữ nội bộ, không đổi hành vi nhìn thấy được") **không đứng vững**: có năm chỗ đổi hành vi hoặc có thể vi phạm rule SPEC (DM-28, DM-21, DM-20, DM-22, DM-46). Bản nháp đầu cũng không trích SRC nào. Tác giả đã sửa lại như ở cột cuối, và change log 0.1.2 nay nêu từng thay đổi có ảnh hưởng hành vi để owner biết khi duyệt.

## Bảng phát hiện

| # | Mục | Loại | Phát hiện (tóm tắt) | Cách giải quyết trong bản nháp |
| --- | --- | --- | --- | --- |
| F-01 | DM-21 | 2 Missing path | `finished_at IS NULL` làm khóa bền theo admin nhưng không có đường nào đặt `finished_at` khi tiến trình gửi chết (deploy, reboot): admin bị 409 gần như vĩnh viễn | **Đã sửa**: bỏ cột `finished_at` và UNIQUE; RZ-38 dùng khóa tư vấn theo admin trên một kết nối giữ suốt đợt gửi, tự nhả khi kết nối đóng (cùng cơ chế RZ-25) |
| F-02 | DM-21, API-56 | 2 Missing path | Gửi lại không đánh dấu alias đã được gửi lại: bấm "gửi lại" lần hai gửi trùng; `announcement_failure` không có khóa chính | **Đã sửa**: khóa chính (announcement_id, account_id); gửi lại thành công thì xóa dòng failure tương ứng trong cùng giao dịch (DM-21, RZ-38) |
| F-03 | DM-21 | 1 Unsupported | UNIQUE từ chối cả đợt thứ hai khác nội dung của cùng admin; mã 409 không có câu chống đỡ trong SPEC-2/R-17 | **Giữ nguyên hành vi 0.1.1**: API-56 đã nêu 409 "đợt đang gửi" từ bản đã duyệt; bản này chỉ đổi cơ chế. Điểm "cấm cả đợt khác nội dung" là câu hỏi cho owner (xem cuối) |
| F-04 | DM-20 | 5 Ambiguity | `detail` không có định dạng: plain alias ở hai hub có thể gộp một dòng, account bị xóa cứng khi tài nguyên còn trên Google | **Đã sửa**: định dạng cố định theo `resource` (`<hub>/<alias>` cho plain_alias và send_as), mỗi tài nguyên một dòng |
| F-05 | DM-20, RZ-43, RZ-29 | 1, 3 | Trích dẫn R-08 và RZ-30 không chống đỡ câu mới; RZ-43 chưa nói lấy `detail` ở đâu; RZ-29 chạy lại theo bản ghi còn R-09 đòi hỏi Google | **Đã sửa một phần**: sửa trích dẫn; ghi rõ migrate (RZ-43) phải dựng `detail` đúng định dạng. **Còn mở**: retry của Delete đi theo `cleanup_leftover` hay theo liệt kê Google (RZ-29 so với SPEC-2/R-09) |
| F-06 | DM-22 | 5, 4 | `address NOT NULL` không hợp với `stored_load_mismatch` (theo hub); `text` cho `app_value`, `google_value` là lựa chọn không nguồn | **Đã sửa** `address` NULL khi và chỉ khi kind = stored_load_mismatch (CHECK). Kiểu `text` giữ, ghi là lựa chọn của DSN |
| F-07 | DM-22, API-59, RZ-35 | 1, 2 | 409 xác nhận lần hai, nguồn của tải lưu khi xác nhận, và việc "đã xem" có mang sang run kế tiếp không đều chưa có AC | **Đã sửa** câu trích sai (API-59 đã có 409 ở 0.1.1). **Còn mở**, thuộc SPEC-2/R-14: xác nhận lần hai là 409 hay idempotent; tải lưu lấy số đọc lại từ Google lúc xác nhận hay số trong item; "đã xem" mang sang run sau hay không |
| F-08 | DM-28 | 5, 4 | `received` là phần bù của `sent_by_alias`: thư tự gửi cho chính mình chỉ vào Sent, không vào Inbox; ảnh hưởng xếp hội thoại (AC-90) | **Còn mở**, thuộc SPEC-3: thư alias gửi cho chính mình ở Inbox, Sent hay cả hai |
| F-09 | DM-28, RZ-70, RZ-45 | 3 Contradiction | `sent_by_alias` suy từ label SENT và From = alias mâu thuẫn với SPEC-3/R-26 và AC-127 cho thư nhập từ hộp thư cũ (From khác, label SENT không được bảo đảm) | **Đã sửa**: cờ là cột `sent_by_alias` của `alias_message_state`, CMP-07 đặt khi tạo dòng, CMP-08 đặt theo kết quả nhập (R-26); không suy lại từ From |
| F-10 | DM-27, DM-35 | 4 Hidden decision | Khóa chính `(alias_id, gmail_message_id)` không có `hub_id` trong khi id Gmail chỉ duy nhất theo hub; chuyển hub (SPEC-2/R-19) làm trạng thái đọc, view và đồng hồ 30 ngày không rõ có được giữ | **Chưa đổi** (khóa của DM-27 là bản 0.1.1 đã duyệt). **Còn mở**, câu hỏi cho owner: trạng thái theo alias có được giữ khi chuyển hub không |
| F-11 | DM-27, RZ-50 | 2 | Không DEFAULT cho `read`; thứ tự ghi giữa CMP-07 và CMP-08 khi nhập chưa nói: ai chèn trước thắng, thư đã đọc ở nguồn có thể thành chưa đọc (trái R-26) | **Còn mở**, chuyển cho PLAN-4 (CMP-08 và CMP-07), cần AC thứ tự ghi |
| F-12 | DM-30, DM-46 | 5 | `DEFAULT now()` không nhất quán với DM-27, DM-28 và với RZ-87, RZ-100, SPEC-3 DF-04 (thời điểm vào view, thời điểm request đầu tiên) | **Đã sửa**: bỏ DEFAULT ở `entered_view_at` và `started_at`; ứng dụng đặt tường minh |
| F-13 | DM-35 | 5, 2 | Kiểu của `source` chưa nói; thiếu CHECK `import_run_id` không NULL khi và chỉ khi source = import_run; chạy lại nhập gặp xung đột khóa | **Đã sửa**: enum `message_ownership_source`, CHECK, ghi bằng ON CONFLICT DO NOTHING |
| F-14 | DM-35 | 4, 7 | Định nghĩa `message_index` nằm trong ô DM-35; kiểu khó đảo ngược; `from_address` chưa nói chuẩn hóa | **Đã sửa một phần**: chuẩn hóa `trim().toLowerCase()` như RZ-46 và CHECK cho `from_address`. Giữ định nghĩa trong DM-35; kiểu cột (bigint ms, text[], khóa (hub_id, id)) ghi là quyết định của DSN, owner duyệt cùng bản này |
| F-15 | RZ-74, RZ-51 | 6, 1 | RZ-74 viết như chỉ mục đã bảo đảm ngân sách N-01 trong khi chưa có số đo; ký hiệu `DESC` không đồng bộ | **Đã sửa**: RZ-74 nêu rõ đây là điểm khởi đầu, bằng chứng là phép đo staging của SPEC-3/AC-118 theo DEC-18; thêm `DESC` |
| F-16 | DM-46, RZ-87 | 3 | Ba định nghĩa khác nhau của `k` (k = 1, 2 so với k + 1 và `reminders_sent`) trong cùng ô | **Đã sửa**: công thức duy nhất `started_at + (reminders_sent + 1) giờ` |
| F-17 | DM-46, RZ-87 | 2 | Sau khi worker dừng lâu, mỗi lượt cron gửi một thư nhắc: dồn nhiều thư trái "nhắc lại mỗi giờ"; chưa nói lỗi gửi có tính vào bộ đếm không | **Đã sửa**: mỗi lượt gửi tối đa một thư và đặt `reminders_sent` = floor((now − started_at) / 1 giờ); lần gửi lỗi vẫn tính (lỗi chỉ log) |
| F-18 | DM-46, RZ-87, RZ-88 | 3, 2 | Insert thua có gửi thư bắt đầu không; sự cố "mạo danh" và "gmail" của cùng hub là một hay hai | **Đã sửa** vế đầu (chỉ INSERT thành công mới gửi). **Còn mở**, thuộc SPEC-4/R-11: một hay hai sự cố cho cùng một hub |
| F-19 | DM-46 | 4 | `incident_key` là chuỗi mờ, không truy vấn được theo hub | **Đã sửa**: ba cột `subject_kind`, `subject`, `check_name` |
| F-20 | DM-46 | 2 | `resource_alert_state` thiếu NOT NULL và giá trị khởi tạo | **Đã sửa**: `above_streak` và `below_streak` NOT NULL DEFAULT 0, `last_measured_at` NOT NULL (dòng chỉ sinh ra khi có lần đo đầu) |
| F-21 | Meta, change log, DM-29 | 3, 4 | `revision_reason` và change log mô tả không đúng ("không đổi hành vi"); không có SRC; DM-29 không đổi dù được nêu | **Đã sửa**: change log nêu trung thực từng thay đổi có ảnh hưởng hành vi, nói rõ không có SRC mới (lựa chọn thiết kế của tác giả, owner duyệt khi duyệt bản này) và DM-29 không đổi |

## Ba điểm hàng đầu của reviewer

1. **F-09 và F-08 (DM-28):** cách suy `sent_by_alias` mâu thuẫn trực tiếp với R-26 và AC-127 cho thư nhập; `received` là phần bù còn làm thư tự gửi mất khỏi Inbox. Đã giải quyết F-09; F-08 còn mở.
2. **F-01 và F-02 (DM-21):** khóa bền không tự nhả và không chống gửi lại trùng. Đã giải quyết cả hai.
3. **F-04 và F-05 (DM-20):** `detail` làm khóa mà không có định dạng có thể làm account bị xóa cứng khi tài nguyên còn trên Google. Đã giải quyết định dạng; điểm retry theo bản ghi hay theo Google còn mở.

## Điểm còn mở (cần owner hoặc SPEC, không chặn việc viết migration)

- F-03: cấm cả đợt gửi thứ hai khác nội dung của cùng admin khi đợt trước chưa xong (hành vi đã có ở API-56 0.1.1)?
- F-05: Delete chạy lại theo `cleanup_leftover` hay theo liệt kê từ Google?
- F-07: xác nhận chênh lệch lần hai (409 hay idempotent), nguồn của tải lưu khi xác nhận, "đã xem" có mang sang lần chạy sau không.
- F-08: thư alias gửi cho chính mình xuất hiện ở Inbox, Sent hay cả hai?
- F-10: khi chuyển hub, trạng thái theo alias (đã đọc, view, đồng hồ 30 ngày, sở hữu thư) có được giữ không? Câu trả lời có thể buộc khóa của `alias_message_state` và `message_ownership` thêm `hub_id`.
- F-11: thứ tự ghi `alias_message_state` giữa CMP-07 và CMP-08 khi nhập thư.
- F-18 (ii): sự cố "mạo danh" và "gmail" của cùng một hub là một hay hai sự cố.
