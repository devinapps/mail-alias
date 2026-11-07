# Đưa alias trở lại hộp thư thật

Quy trình vận hành của SPEC-3/F-11 (SPEC-3/R-32, SPEC-3/AC-130; DSN-1/API-86, DSN-1/API-87, DSN-1/RZ-76).

## Khi nào chạy

F-11 chỉ chạy ngoài giờ làm việc. App không có cơ chế chặn theo giờ: admin tự chọn thời điểm.

## Đoạn thời gian thư có thể bị trả lại

Từ lúc alias bị gỡ khỏi hub tới lúc tài khoản thật nhận địa chỉ (đổi tên tài khoản cũ về địa chỉ, hoặc tạo tài khoản mới khi tài khoản cũ đã xóa), địa chỉ không có nơi nhận. Thư gửi tới địa chỉ trong đoạn này có thể bị trả lại cho người gửi. Mỗi bước Google chỉ xong khi đọc lại thấy có hiệu lực, tối đa 10 phút.

## Các bước

Gọi `POST /api/admin/aliases/{aliasId}/return-to-mailbox`, rồi theo dõi `GET /api/admin/aliases/{aliasId}/return-to-mailbox/{runId}`: mỗi bước kèm thời điểm xong.

- Tài khoản cũ còn: `copied` (chép vào tài khoản đã đổi tên, alias còn trên hub) → `alias_removed` → `renamed` (tài khoản cũ về địa chỉ) → `caught_up` (chép bù thư hub nhận trong lúc chuyển, không chép trùng).
- Tài khoản cũ đã xóa: `alias_removed` → `created` (tài khoản mới mang địa chỉ, mật khẩu ngẫu nhiên, buộc đổi ở lần đăng nhập đầu) → `copied` (chép toàn bộ).

Admin báo mật khẩu tạm của tài khoản mới cho nhân viên bằng cách đặt lại mật khẩu trong Google Admin.
