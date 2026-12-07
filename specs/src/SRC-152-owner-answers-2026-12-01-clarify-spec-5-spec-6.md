---
id: SRC-152
title: Owner answers 2026-12-01 clarify SPEC-5 SPEC-6
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-12-01
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-01
approved_hash: sha256:4a1f3ee48d3de1203e4de424
---
Owner answers, clarify SPEC-5 và SPEC-6 (revision 4.0.0), 2026-12-01 (owner: HoaNguyen)

Q1 (A, SPEC-5/R-01, R-23): Ở w1280, URL khung đọc: bấm một dòng ở Sent rồi tải lại (F5) hoặc gửi link thì cột danh sách ở view nào? Route hội thoại hiện có không mang view.
A1: Thêm ?view= vào route (Recommended). Route hiện có thêm tham số view; F5 và link giữ đúng view. Sau Mark unread, URL về route danh sách để không bị SPEC-3/R-16 đánh dấu đã đọc lại.

Q2 (B, SPEC-5/R-17): Ngưỡng 768 (bố cục ba cột) có áp cho Hộp thư, Lịch, Drive không? Ở 768 khung đọc chỉ còn khoảng 220px (208 sidebar + 340 danh sách).
A2: Áp 768 cho cả ba (Recommended). Cùng ngưỡng với trang quản trị, shell không lệch ở 768 đến 1279. Chấp nhận khung đọc hẹp ở dải này, thêm AC biên 767/768.

Q3 (C, SPEC-5/R-15): Ở w375 khi đọc thư, nút quay lại và hai nút icon (Mark unread, Chuyển vào Trash) nằm ở đâu? Thanh trên shell chỉ còn một hàng 52px (logo, icon tìm, tài khoản).
A3: Thanh thao tác riêng (Recommended). Ngay dưới thanh trên shell: nút quay lại bên trái, hai nút icon bên phải. Thanh trên shell giữ một hàng như AC-56.

Q4 (D, SPEC-5/R-03): Dòng thư 40px còn hiện số thư (hội thoại nhiều thư) và chấm chưa đọc không? SPEC-3/R-07 có cả hai, R-03 và SRC-151 L27 chưa nêu.
A4: Giữ cả hai (Recommended). Chấm chưa đọc đứng trước người gửi, số thư ngay sau tên người gửi; khớp SPEC-3/R-07 và không bỏ dữ liệu.

Q5 (K, SPEC-6/R-01): Avatar ở nút tài khoản của admin là gì? SPEC-5/AC-22 đang đo chữ "Q".
A5: Chữ cái đầu tên admin (Recommended). Mỗi admin có avatar theo tên hiển thị của chính họ ("Cường" là C), giống alias (SRC-151 L36). Sửa AC-22 của SPEC-5 cho khớp.

Q6 (O, SPEC-6/R-01, UI-64): Ở 375, thanh dưới của admin có bốn mục Thư, Lịch, Drive, Quản trị, ba mục đầu bị mờ. Giữ thế nào?
A6: Giữ bốn mục, ba mục mờ (Recommended). Bấm mục mờ hiện dòng chú thích (UI-64). Giữ bố cục giống alias, nhưng ba mục chết chiếm 3/4 thanh.

Q7 (Q, SPEC-6/R-08): Phân trang danh sách tài khoản: giữ 50 mỗi trang với Trang trước/Trang sau (đang có trong mã) hay theo SRC-149 L31?
A7: Giữ 50 mỗi trang (Recommended). Không đổi hành vi hiện có; SPEC ghi 50 là hành vi của mã, nguồn là quyết định này. Sau xóa về trang cuối còn dữ liệu, đổi bộ lọc về trang 1.

Q8 (M, SPEC-6/R-26): Admin bị buộc đổi mật khẩu: đổi xong phiên kết thúc, về /login, đăng nhập lại. Sau đó vào trang nào?
A8: Vào /admin (Recommended). Trang đầu cố định, khớp logo ở SPEC-5/R-09, không cần nhớ đường cũ qua lượt đổi mật khẩu.

Q9 (L, SPEC-6/R-28, R-03): Từ 768 đến khoảng 1000px, nội dung chỉ còn 560px (có sidebar 208px) mà bảng Tài khoản vẫn sáu cột, tới năm nút ở cột Thao tác. Xử lý thế nào?
A9: Cuộn ngang trong thẻ (Recommended). Bảng cuộn ngang bên trong thẻ bảng, trang không cuộn ngang (R-06 vẫn đúng). Áp cho cả Hub, Audit, Đối soát, Kiểm delegation, Xem trước.

Q10 (P, SPEC-6/R-28, AC-132): Trang quản trị có lề trong 16px hai bên (gutter SRC-149 L52) không? AC-132 đang đo khối 1072px ở 1280 và 1440px ở 1648, giả định không lề.
A10: Có lề 16px (Recommended). Theo gutter của token, thẻ không dính mép sidebar và mép màn hình. Số 1072 và 1440 là bề rộng khối đã gồm lề, nên nội dung thực 1040 ở 1280; sửa AC-132.
