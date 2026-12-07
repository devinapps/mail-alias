---
id: SRC-157
title: Owner answers 2026-12-07 design system 1.5 hướng B
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-12-07
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-07
approved_hash: sha256:c54d2ed840188ebfa8fcebbf
---
Owner answers, thay design system 1.4 bằng bản 1.5 hướng B "Thân thiện", 2026-12-07 (owner: HoaNguyen)

Q1 (hướng thiết kế): "hòa nhã hơn" nghiêng về hướng nào: ấm và mềm, nhẹ và thoáng, hay thân thiện nhiều màu?
A1: Thân thiện, nhiều màu.

Q2 (phạm vi): làm mới cho phạm vi nào?
A2: Cả design system (mail, admin, di động), làm cơ sở soạn SRC thay 1.4.

Q3 (bảng màu): "màu hơi rực rỡ, giảm pallet xuống cho nhẹ nhàng hơn".
A3: Giảm bảng màu còn một điểm nhấn cam dịu cộng tông trung tính ấm: thư mục Sent, Spam, Trash, Imported và chip dùng chung một tông be nhạt; chỉ Inbox giữ cam nhạt; avatar dùng năm tông dịu. Light mode ổn.

Q4 (chế độ tối): "light mode khá ổn, nhưng dark mode vẫn còn khá rực rỡ".
A4: Làm dịu riêng chế độ tối: cam chính thành đất nung #b9795a, mục đang chọn và chip nền nâu tối, avatar và logo giảm bão hòa, bỏ bóng của nút và FAB. Mockup đã chỉnh được owner chấp nhận.

Q5 (chiều cao hàng thư): mockup B là thẻ khoảng 76px, hiện SPEC-5 là 40px.
A5: Thẻ khoảng 76px như mockup (Recommended). SPEC-5 phải đổi các AC về 40px.

Q6 (chiều cao dòng bảng admin): mockup B là 56px, hiện SPEC-6 là 44px.
A6: 56px như mockup (Recommended). SPEC-6 phải đổi các AC về 44px.

Q7 (phạm vi PWA): tách PWA thành một change riêng sau bản làm mới màu.
A7: Xác nhận, bắt đầu (flow change, risk high, PWA tách riêng).

Q8 (nguồn thiết kế): mockup hi-fi hướng B ở design-ref/ui-1-5/mockup-b.html, đã ghim thành SRC-156.
A8: Owner duyệt mockup này làm mục tiêu hình thức.

Q9 (badge "Đang bật"): mockup B vẽ badge xanh nhạt, SRC-151#L33 nói không thêm màu xanh.
A9: Badge "Đang bật": trung tính (đúng SRC-151#L33, không thêm màu xanh).

Q10 (mục đang chọn của sidebar ở w1280): mockup B vẽ thẻ surface có bóng, quy tắc chung là nền accent-soft.
A10: Mục đang chọn của sidebar ở w1280 có nền accent-soft (#fbeadf Sáng, #33261f Tối), không phải thẻ surface có bóng.

Q11 (dòng thư ở w1280): SPEC-5 R-03 viết một dòng, mockup B vẽ hai dòng.
A11: Dòng thư ở w1280 là một dòng như SPEC-5 R-03 hiện viết (tiêu đề kèm snippet chung một dòng, thời gian ở cuối); mockup sửa về một dòng, thẻ vẫn cao 76px.

Q12 (ngưỡng ba cột): ba cột 220/380/còn lại ở 768 chỉ còn khung đọc 168px.
A12: Ngưỡng ba cột nâng lên 1040; từ 1040 trở lên ba cột 220/380/còn lại; 767 trở xuống giữ bố cục w375.
