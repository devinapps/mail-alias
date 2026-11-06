---
review_of: SPEC-1
version: 1.0.0
reviewed_hash: sha256:8ae3f22f19879db50fa37418
---

# Review SPEC-1 1.0.0 (revision major: R-15 thông báo đặt lại báo 1 lần, SRC-59)

- Reviewer: subagent Claude mới, chỉ đọc, không có lịch sử hội thoại
- Ngày: 2026-11-06
- Tệp đã đọc: specs/spec/SPEC-1-dang-nhap-phien-mat-khau-va-vai-tro.rev.md (diff với bản 0.2.2), specs/brief/BRIEF-1-alias-mail-app.md (G-06, C-83, C-87), specs/src/SRC-59, SRC-6, SRC-7, SRC-8, SRC-10, reference/spec-logic.md

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Giải quyết |
|---|---|---|---|---|
| R-14 | 3 Contradiction | R-14 vẫn nói thông báo hiện ở mọi lần đăng nhập trong 30 ngày | Đặt lại 09:00, đăng nhập mật khẩu tự đặt 10:00 rồi 11:00: R-14 đòi hiện lúc 11:00 | Đã sửa: R-14 trỏ về R-15 mới |
| R-15 | 1 Unsupported / 4 Hidden decision | "Đăng nhập bằng mật khẩu tạm không tính" và nghĩa của "lần đầu" không có trong SRC-59 | Đọc chữ SRC-59: lần đăng nhập mật khẩu tạm của admin (AC-114) tiêu mất thông báo, phá G-06 | Đã giải quyết: owner "Xác nhận" (SRC-59#L30), R-15 trích dòng đó |
| R-15 nguồn | 3 Contradiction | Vẫn trích SRC-10#L22 (hiện mọi lần) | Người đọc theo SRC-10#L22 ra hành vi cũ | Mở: owner quyết khi duyệt; SRC-10#L22 giữ vì phần 30 ngày và không tắt được vẫn từ đó |
| R-15 / G-06 | 2 Missing path | Phiên báo thông báo mất ngay (đóng tab) thì alias không thấy | Đăng nhập 10:00, tab đóng trước khi đọc | Mở: hỏi owner lịch sử bảo mật có đủ là dấu vết G-06 không |
| Flow bước 7 | 5 Ambiguity | Nạp lại trang trong phiên đã báo có còn thông báo không | F5 sau khi đăng nhập | Đã giải quyết ở DSN-1/RZ-15: thông báo còn tới khi phiên kết thúc |
| AC-96 | 6 Weak AC | Không phân biệt "đã báo" với "quá 30 ngày" | Hiện thực chỉ theo cửa sổ 30 ngày vẫn qua | AC-113 và AC-115 thử dấu đã báo |
| AC-113 | 2 Missing path | Thiếu ca hai lần đặt lại | Đặt lại 09:00 đã báo, 12:00 đặt lại nữa | Đã thêm AC-115 |
| AC-114 | 6 Weak AC | Không thử lần đăng nhập mật khẩu tự đặt sau đó | Đánh dấu đã báo lúc đổi mật khẩu vẫn qua | Đã sửa: thêm lần 10:30 bằng mật khẩu mới vẫn hiện |
| AC-30, 81, 82, 95 | 6 Weak AC (inference) | Chỉ thử đăng nhập mật khẩu tạm | — | Giữ; AC-113, 114, 115 thử "1 lần" |
| R-15 màn hình | 8 Missing screen state | Không có AC cho danh sách dài | 10 lần đặt lại trong 30 ngày | Giữ; ngoài phạm vi thay đổi này |

## Ba điểm hàng đầu
1. R-14 mâu thuẫn R-15 mới: đã sửa trong cùng revision.
2. Ngoại lệ mật khẩu tạm là quyết định chưa có nguồn: chờ owner xác nhận.
3. AC chưa chứng minh "1 lần": đã sửa AC-114, thêm AC-115.

## Re-stamps

| Date | From | To | Note |
| --- | --- | --- | --- |
| 2026-11-06 | sha256:d794dd4602f339b77bf7cd1e | sha256:8ae3f22f19879db50fa37418 | R-15 thêm trích SRC-59#L30 (owner xác nhận ngoại lệ mật khẩu tạm); chỉ đổi nguồn trích, Claude kiểm |
