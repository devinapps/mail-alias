---
id: SRC-60
title: Owner: cải thiện giao diện theo Gmail, Drive, Calendar (chỉ UI)
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-06
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-06
approved_hash: sha256:e6d99a0fbcba57eb666a56b7
---
Owner (HoaNguyen), chat ngày 2026-11-06, về cải thiện giao diện.

Owner viết:
"trước mắt tập trung cải thiện UI/UX dựa vào Google mail / drive / calendar
chỉ update UI không làm tính năng mới nếu không có."

Claude hỏi: "Chọn các cải thiện giao diện muốn làm đợt này (chỉ đổi giao diện, không thêm tính năng):" với bốn mục:
- Khung chung 3 ứng dụng: thanh bên trái Hộp thư / Lịch / Drive luôn hiện ở cả 3 màn hình (hiện Lịch và Drive không có đường về Hộp thư), mỗi mục có icon như SRC-39 đã ghi.
- Danh sách & đọc thư: thư chưa đọc in đậm, đã đọc nền nhạt; nút xóa chỉ hiện khi rê chuột; tiêu đề đậm + đoạn trích nhạt một dòng; màn đọc thư có nút quay lại, tiêu đề nhỏ gọn hơn.
- Lịch: nút "Tạo sự kiện" bên trái (mở form có sẵn); thanh trên gọn: Hôm nay ‹ › tiêu đề tháng, chọn Ngày/Tuần/Tháng dạng nút gộp; dòng đồng bộ thu nhỏ.
- Drive: nút New dạng nút lớn có dấu +; icon theo loại tệp trong danh sách; dòng cao, thoáng hơn; dung lượng hiển thị thanh tiến độ.
Owner chọn:
"Khung chung 3 ứng dụng,Danh sách & đọc thư,Lịch,Drive"

Claude hỏi: "SRC-39 yêu cầu icon cho mục điều hướng nhưng chưa chốt bộ icon. Dùng gì?" với hai lựa chọn: lucide-react (thêm một dependency), hoặc SVG tự vẽ trong repo.
Owner chọn:
"lucide-react (Recommended)"

Claude hỏi về chữ giao diện đang trộn Anh và Việt; owner trả lời "anh/viet"; Claude hỏi lại ý nghĩa, owner chọn:
"Có nút chuyển Anh/Việt"
(Claude ghi chú: đây là tính năng mới, không thuộc đợt chỉ-UI này; chữ giao diện giữ nguyên trong đợt này.)

Sau khi xem bản đầu trên staging, owner chọn khối Hộp thư / Lịch / Drive ở thanh bên của Drive và viết:
"nên đưa lên trên và expand các sub menu bên trong ( collapse các category khác). giúp dễ nhìn hơn"
