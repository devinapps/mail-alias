---
id: SRC-72
title: Owner: giao diện ba cột theo kiểu Gmail
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-07
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-07
approved_hash: sha256:fe5baf467d821da4e38818db
---
Owner (HoaNguyen), chat ngày 2026-11-07, gửi kèm ảnh chụp màn hình Gmail (cột icon Mail, Chat, Meet bên trái; cột menu Compose, Inbox, Starred, Snoozed, Sent, Drafts, Categories, More, Labels; danh sách thư ở giữa; ô "Ask Gmail" ở thanh trên).

Owner viết:
"chỉnh lại UI theo kiểu 3 column:

1. nhỏ : mail, calendar, drive icons
2. context menu
3. content 
4. search in header"

Claude hỏi: "Ô tìm kiếm ở thanh trên (header) tìm gì? Hiện chỉ có tìm thư (Hộp thư) và tìm file (Drive); Lịch chưa có tìm." với hai lựa chọn: theo app đang mở (Hộp thư: "Tìm thư"; Drive: "Tìm trong Drive"; Lịch: không hiện ô (không làm tính năng mới)), hoặc chỉ tìm thư (ô tìm chỉ có ở Hộp thư).
Owner chọn:
"Theo app đang mở (Recommended)"

Claude hỏi: "Ở màn hình điện thoại (rộng 375) bố cục ba cột hiển thị thế nào?" với hai lựa chọn: như Gmail mobile (ẩn cột icon và cột menu; nút ☰ ở thanh trên mở ngăn kéo chứa ba app và menu của app; nội dung chiếm hết bề rộng), hoặc giữ thanh dưới (giữ bottom bar năm view như hiện tại cho Hộp thư, thêm ba app vào ngăn kéo).
Owner chọn:
"Như Gmail mobile (Recommended)"

Claude hỏi: "Cột menu (cột 2) ở màn hình rộng có thu gọn được không?" với hai lựa chọn: có, nút ☰ (nút ☰ ở thanh trên ẩn/hiện cột menu như Gmail), hoặc luôn hiện (không có nút thu gọn).
Owner chọn:
"Có, nút ☰ (Recommended)"

Sau review SPEC-5 1.2.0, Claude hỏi tiếp hai câu.

Claude hỏi: "Khung ba cột áp cho những màn hình nào?" với hai lựa chọn: mọi màn alias trừ đổi mật khẩu bắt buộc (Hộp thư (kể cả soạn thư, hội thoại), Lịch, Drive, Đổi mật khẩu, Lịch sử bảo mật. Phiên mật khẩu tạm bị buộc đổi thì chỉ có thanh trên. Admin giữ khung quản trị riêng), hoặc chỉ Hộp thư, Lịch, Drive (các trang tài khoản và admin giữ như hiện tại).
Owner chọn:
"Mọi màn alias trừ đổi mật khẩu bắt buộc (Recommended)"

Claude hỏi: "Cột icon và mục đang chọn trông thế nào? (Sẽ thay hai dòng điều hướng cũ của bộ quy tắc giao diện SRC-62.)" với hai lựa chọn: như Gmail, màu logo (cột icon rộng 72px, icon lucide 24px có nhãn nhỏ bên dưới; mục đang mở và mục menu đang chọn nền #fff4ed chữ #9a3412 (accent-soft hiện có); cột menu rộng 256px), hoặc chỉ icon, không nhãn (cột 56px, chỉ icon có tooltip; còn lại như trên).
Owner chọn:
"Như Gmail, màu logo (Recommended)"
