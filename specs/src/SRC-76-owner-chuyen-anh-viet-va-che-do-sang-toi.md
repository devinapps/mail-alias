---
id: SRC-76
title: Owner: chuyển Anh/Việt và chế độ sáng/tối
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-07
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-07
approved_hash: sha256:c59b0a113a11c7ff4c47ab50
---
Owner (HoaNguyen), chat ngày 2026-11-07, trên staging chọn menu tài khoản (Đổi mật khẩu, Lịch sử bảo mật, Đăng xuất), gửi kèm ảnh, và viết:
"thêm en\vi và light/dark mode"

Claude hỏi: "Chuyển Anh/Việt và chế độ sáng/tối là tính năng mới (cần spec mới, dịch toàn bộ chữ giao diện và bộ màu tối cho design system). Hạn MVP là 15/11. Làm khi nào?" với hai lựa chọn: làm ngay, trước 15/11 (viết spec và làm ngay; các task MVP khác chờ), hoặc sau MVP.
Owner trả lời:
"làm trước luôn"

Claude hỏi: "Chữ tiếng Anh cho toàn bộ giao diện lấy từ đâu?" với hai lựa chọn: Claude dịch, bạn duyệt (Claude soạn bản Anh cho mọi chuỗi hiện có, ghi thành SRC để bạn duyệt một lần), hoặc bạn cung cấp.
Owner chọn:
"Claude dịch, bạn duyệt (Recommended)"

Claude hỏi: "Chế độ sáng/tối và ngôn ngữ mặc định thế nào?" với hai lựa chọn: theo máy, nhớ trên trình duyệt (sáng/tối theo cài đặt máy; ngôn ngữ mặc định Việt; menu tài khoản có chọn Tiếng Việt / English và Sáng / Tối / Theo hệ thống; lựa chọn nhớ trên trình duyệt đó), hoặc nhớ theo tài khoản (lưu lựa chọn trên server, theo tài khoản qua mọi máy).
Owner chọn:
"Theo máy, nhớ trên trình duyệt (Recommended)"

Sau review SPEC-5 1.4.0, Claude hỏi tiếp ba câu.

Claude hỏi: "Review thấy một số hành vi trong spec là đề xuất của Claude, chưa có lời bạn. Bạn đồng ý cả gói này không? Đổi ngôn ngữ/giao diện áp ngay, không tải lại, không mất thư đang soạn hay hộp thoại đang mở; trang đăng nhập dùng lựa chọn đã lưu; admin có cùng hai nhóm chọn trong menu tài khoản; thông báo lỗi có mã từ server theo ngôn ngữ; nội dung thư, tên tệp, tên sự kiện, tên hub, địa chỉ không dịch; trình duyệt chặn lưu trữ thì dùng mặc định và vẫn đổi được trong phiên; đổi ở tab khác và máy đổi sáng/tối thì áp theo." với hai lựa chọn: đồng ý cả gói, hoặc có điểm khác.
Owner chọn:
"Đồng ý cả gói (Recommended)"

Claude hỏi: "Ở tiếng Anh, ngày hiển thị kiểu nào?" với hai lựa chọn: giữ dd/mm (như tiếng Việt: 07/11, 07/11/2026; tên thứ, tên tháng bằng tiếng Anh (Sat, Nov)), hoặc kiểu Mỹ mm/dd.
Owner chọn:
"Giữ dd/mm (Recommended)"

Claude hỏi: "Nút chính ở chế độ tối (#5a5c5c) hơi chìm trên nền tối (tương phản 2.4, dưới mức 3 cho nút). Đổi thế nào?" với hai lựa chọn: nút cam logo #ef5023, chữ trắng (nút chính ở chế độ tối dùng màu cam của logo, nổi rõ trên nền tối), hoặc nút xám sáng #e8e6e3, chữ tối.
Owner chọn:
"Nút cam logo #ef5023, chữ trắng (Recommended)"

Claude báo: chữ trắng trên nút cam #ef5023 chỉ đạt tương phản 3.6, dưới mức 4.5; hỏi "Giữ nút cam #ef5023 dù chữ trắng chỉ đạt 3.6?" với hai lựa chọn: đậm hơn, đạt 4.5, hoặc giữ #ef5023.
Owner trả lời:
"Đậm hơn, đạt 4.5"
