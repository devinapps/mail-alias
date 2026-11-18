---
id: SRC-98
title: Owner answers 2026-11-18: chip tệp từ invite.ics và thu gọn nội dung gốc
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-18
from: owner
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-18
approved_hash: sha256:c98fc6e167eb0d1dd4fdf4ff
---
Phản hồi của owner sau khi deploy thẻ lời mời (2026-11-18), kèm ảnh thư "Test attach file" trên production: thẻ có Join, Mở trên lịch nhưng không có chip tệp; nội dung thư gốc của Google bên dưới vẫn có mục "Attachments InApps_Leadership_Operating_Sheet_Q3.xlsx" và link Drive.
"file attachment nhưng không show như wireframe.các nội dung có thể  collapse lại."

Q1. Chip file đính kèm không hiện cho lời mời đã đồng bộ trước hôm nay (sự kiện trên lịch chưa có file). Sửa thế nào?
A1. Lấy từ invite.ics của thư: chip lấy từ dòng ATTACH trong invite.ics của chính thư (cùng bộ lọc host Google); hiện ngay cho mọi lời mời, kể cả cũ và chưa đồng bộ. Sự kiện đã hủy vẫn ẩn chip. Đổi SPEC-5/R-20.

Q2. Nội dung thư gốc của Google (Join by phone, Attachments, Organizer, Reply for…) dưới thẻ lời mời: thu gọn thế nào?
A2. Thu gọn mặc định: thư có thẻ lời mời thì nội dung gốc ẩn sau nút "Hiện nội dung gốc" (bấm để mở, bấm lại "Ẩn nội dung gốc"). Thư thường không đổi.
