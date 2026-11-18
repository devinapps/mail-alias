---
id: SRC-94
title: Owner yêu cầu 2026-11-18: bố cục thẻ lời mời và đính kèm theo mẫu Gmail
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-18
from: owner
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-18
approved_hash: sha256:fc44e7c02d8fdbec8db2589d
---
Yêu cầu của owner (2026-11-18), kèm bốn ảnh chụp Gmail làm mẫu:
"học hỏi để làm layout UI đơn giản và dễ nhìn hơn với email calenda và attachment"

Mô tả các ảnh mẫu (Claude ghi lại từ ảnh owner gửi):
- Ảnh 1 (app hiện tại): thư "Invitation: Test attach file" hiện nguyên khối chữ dài của Google (link Drive, Organizer, Reply for…, Forwarding…), khu "Đính kèm (1)" chỉ có invite.ics, thẻ "Đây là lời mời họp" nằm dưới cùng thư.
- Ảnh 2 (Gmail): đầu thư có thẻ nền nhạt gồm "Today • 1:30 PM – 2:30 PM", tiêu đề lớn "Tét Nov 18th", biểu tượng địa điểm "HCM", người tổ chức, dòng "On your Google Calendar / Conflict with …", hàng nút Yes, No, Maybe, Directions; cuối thư "One attachment • invite.ics Download".
- Ảnh 3 (Gmail, thư cập nhật): thẻ đầu thư như ảnh 2 với nút Yes ▾, Directions, Propose a new time, Add note; dải xanh "This event has been updated / Changed: time"; thân thư hai cột: trái When (CHANGED, giờ cũ gạch ngang), Location, Guests, Reply Yes/No/Maybe; phải nút "Join with Google Meet", Meeting link, Join by phone, PIN.
- Ảnh 4 (Gmail): thẻ đầu thư như ảnh 2; thân thư hai cột: trái When, Location, Guests, Reply; phải "Join with Google Meet", Meeting link, mục "Attachments" có chip "README.pdf" với biểu tượng PDF; cuối thư "One attachment • invite.ics Download".

Q1. Thẻ mới có nút Yes/No/Maybe ngay trong thư không? (SPEC-8/R-25 hiện nói trả lời ở lịch)
A1. Có, như Gmail: thẻ có Yes/No/Maybe gọi cùng API RSVP của lịch (SPEC-8/R-12); sự kiện chưa có trên lịch thì đồng bộ trước. Đổi SPEC-8/R-25.

Q2. Thẻ lời mời nằm ở đâu và nội dung thư gốc của Google xử lý thế nào?
A2. Thẻ trên đầu, thân thư giữ nguyên: thẻ tóm tắt đặt trên cùng thư (như Gmail), thân thư gốc vẫn hiện bên dưới để không mất thông tin; khu Đính kèm giữ ở cuối.

Q3. Trước khi sửa spec, làm mockup HTML để chọn bằng mắt?
A3. Có mockup trước: dựng mockup từ dữ liệu thật (SRC-90), owner chọn, rồi mới soạn revision SPEC-5/SPEC-8 và code.
