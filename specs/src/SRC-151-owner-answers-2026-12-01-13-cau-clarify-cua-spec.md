---
id: SRC-151
title: Owner answers 2026-12-01: 13 câu CLARIFY của SPEC-5 và SPEC-6 4.0.0
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-12-01
from: owner
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-01
approved_hash: sha256:e6a05f6a3b5781fbdb68209f
---
Trả lời 13 câu CLARIFY của SPEC-5 4.0.0 và SPEC-6 4.0.0 (2026-12-01). Owner trả lời nguyên văn: "Đồng ý cả 13", tức chọn đúng đề xuất của Claude ở từng câu dưới đây.

Q1. Bề rộng cột danh sách ở w1280 (SPEC-5/R-01)?
A1. Đồng ý đề xuất: co giãn theo cửa sổ trong khoảng 340 tới 420px, không kéo được.

Q2. URL khi bấm một dòng thư ở w1280, và mở link trực tiếp tới một thư thì cột danh sách hiện view nào (SPEC-5/R-01)?
A2. Đồng ý đề xuất: giữ route hội thoại hiện có; mở link trực tiếp tới một thư thì cột danh sách hiện Hộp thư đến.

Q3. Thanh dưới và nút Soạn thư nổi ở w375 khi đọc thư, soạn thư, đổi mật khẩu, xem lịch sử bảo mật (SPEC-5/R-01)?
A3. Đồng ý đề xuất: ẩn khi đọc thư toàn màn hình và khi soạn thư; hiện ở các màn khác, trừ phiên mật khẩu tạm vốn không có shell.

Q4. Thứ tự phần tử trong dòng thư cao 40px, và phần nào bị cắt trước (SPEC-5/R-03)?
A4. Đồng ý đề xuất: người gửi, rồi tiêu đề kèm snippet, rồi thời gian; cắt snippet trước, tiêu đề sau.

Q5. Chiều cao dòng thư và skeleton ở w375 (SPEC-5/R-03)?
A5. Đồng ý đề xuất: tự giãn thành hai dòng như trang mẫu; skeleton giống vậy.

Q6. Phạm vi màu nhấn và màu huy hiệu "Đang bật" của SPEC-6 (SPEC-5/R-04, SPEC-6/R-03)?
A6. Đồng ý đề xuất: màu nhấn theo SRC-149 cho toàn app; huy hiệu "Đang bật" dùng huy hiệu trung tính (nền surface-muted, chữ muted) kèm chữ, không dùng màu nhấn và không thêm màu xanh vào design system.

Q7. Avatar hiện gì, và khi tên rỗng (SPEC-5/R-09)?
A7. Đồng ý đề xuất: chữ cái đầu của tên, nền primary; tên rỗng hay chỉ có ký tự đặc biệt thì lấy chữ cái đầu của email.

Q8. Thanh trên ở w375 (SPEC-5/R-17)?
A8. Đồng ý đề xuất: một hàng 52px; ô tìm là icon bấm để mở thanh tìm phủ lên thanh trên.

Q9. Nút sáng/tối ở w375 (SPEC-5/R-17)?
A9. Đồng ý đề xuất: nằm trong nhóm "Giao diện" của menu tài khoản, thanh trên không có nút riêng ở w375; phiên mật khẩu tạm không có nút này.

Q10. Lịch ở w375 có hàng chọn view không (SPEC-5/R-22)?
A10. Đồng ý đề xuất: Lịch không có hàng chọn view, chỉ có nút tròn nổi "Tạo sự kiện".

Q11. Thanh dung lượng Drive ở w375 (SPEC-5/R-22, SPEC-9/R-09)?
A11. Đồng ý đề xuất: đặt ngay dưới hàng chọn view, trên danh sách.

Q12. Ngưỡng chuyển giữa bố cục w375 và w1280 của trang quản trị (SPEC-6/R-28)?
A12. Đồng ý đề xuất: giữ ngưỡng 768px hiện có.

Q13. Admin vừa bị đặt lại mật khẩu tạm mở /admin/hubs (SPEC-6/R-26)?
A13. Đồng ý đề xuất: chuyển tới /change-password theo SPEC-1/R-14.
