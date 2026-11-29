---
review_of: SPEC-11
version: 3.0.0
reviewed_hash: sha256:52f888c57bb3c3f0be10122b
---

# Review SPEC-11 revision 3.0.0

Reviewer: subagent độc lập (Claude, ngữ cảnh mới, chỉ đọc), ngày 2026-11-29. Phạm vi: R-14, R-15, AC-53, AC-81 (thư mục không mở trong Google, SRC-131). Codex không chạy lượt này.

## Reviewer Claude

| # | Mục | Loại | Phát hiện | Cách giải quyết |
| --- | --- | --- | --- | --- |
| 1 | R-15, SRC-1#L241 | 1 | R-15 vẫn trích SRC-1#L241 ("folders in the Drive folder view") nhưng không còn thực hiện vế thư mục; SRC-131 chưa duyệt, không ghi supersedes | Nới có chủ ý theo lựa chọn của owner (SRC-131); ghi trong báo cáo này và lý do của revision khi `approve`; SRC-131 duyệt cùng SPEC bằng `--with-sources` |
| 2 | R-15, R-13 | 4 | Thứ tự với R-13 không nêu: từ chối thư mục trước R-13 lộ loại mục | Đã sửa: R-15 nêu thư mục không qua R-13 nhận cùng câu "không tìm thấy"; chỉ thư mục đã qua R-13 bị từ chối vì là thư mục; DSN-4/RZ-25 đổi theo; thêm AC-105 |
| 3 | AC-81 | 6 | AC gộp hai việc, không nêu ai thấy gì | Đã sửa: tách AC-81 (màn hình) và AC-104 (gọi thẳng yêu cầu) |
| 4 | R-15, mockup | 8 | Mockup không vẽ dòng thư mục; thiếu AC cho nút ẩn kể cả chọn nhiều mục | AC-81 nay đo dòng thư mục và chọn nhiều mục; mockup SRC-115 chưa cập nhật (cần SRC mockup mới nếu owner muốn) |
| 5 | R-15 | 2 | Shortcut Drive và mimeType Google khác (Forms, Drawings) không được nêu | Ghi nhận; shortcut rơi vào "loại khác" mở trình xem Drive theo RZ-25; xử lý khi viết PLAN hoặc hỏi owner nếu cần |
| 6 | R-15, R-13 | 2 | Thư mục người ngoài chia sẻ trước đây mở được, nay bị từ chối | Đã sửa: R-15 nêu "kể cả thư mục người ngoài chia sẻ"; AC-105 |
| 7 | R-15 | 5 | Nơi người dùng thấy lý do khi gọi thẳng yêu cầu | Chấp nhận: chỉ là phản hồi API, không UI; AC-104 đo phản hồi |
| 8 | R-14 | 5 | R-14 không trích SRC-131 | Đã sửa: thêm SRC-131#L18, L21 |
| 9 | R-16, AC-56 | (không có mâu thuẫn) | Khớp R-14 mới | Không cần |

## Ba điểm hàng đầu

1. Thứ tự R-15 với R-13 (đã sửa: R-13 trước, rồi từ chối thư mục).
2. AC-81 gộp, mockup thiếu dòng thư mục (AC-81 đã tách; mockup chưa cập nhật).
3. R-15 trích SRC-1#L241 nhưng nới nó; ghi là nới có chủ ý.

## Cách giải quyết

Đã sửa 5 điểm (#2, #3, #4 một phần, #6, #8) và thêm AC-104, AC-105. #1 và #5 ghi nhận, #7 chấp nhận. Các thay đổi sau review áp dụng đúng đề xuất của reviewer, chưa có reviewer thứ hai kiểm lại.
