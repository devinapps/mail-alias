---
id: SRC-87
title: Phản hồi kiểm thử 2026-11-18: Invitation đính kèm và Google Meet
version: 1.0.0
status: approved
owner: HoaNguyen
kind: ticket
received: 2026-11-18
from: tester
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-18
approved_hash: sha256:c9b26a12d312074d3c563e7f
---
1. Hiển thị file đính kèm trên Email (Attachment)

* Đối với email nhận Invitation tại Inbox Mail, thông tin file đính kèm hiện chỉ hiển thị dưới dạng đường link trong phần nội dung email, chưa được hiển thị tại khu vực Attachments ở cuối email.
* Trong khi đó, trên email gốc, file đính kèm được hiển thị riêng tại khu vực Attachments, giúp người nhận có thể dễ dàng nhận biết và tải file trực tiếp.

2. Hiển thị thông tin trên Calendar

* Khi mở Invitation trên Calendar, hiện chưa thấy file đính kèm được hiển thị trong thông tin sự kiện.
* Đối với Google Meet, đường link tham gia cuộc họp hiện đang được hiển thị chung trong phần Location. Tuy nhiên, bên dưới lại xuất hiện thông báo "Không có cuộc họp video", gây chưa nhất quán và có thể khiến người dùng hiểu nhầm rằng sự kiện chưa được thiết lập Google Meet.

Đề xuất: Nhờ anh kiểm tra lại cách hệ thống xử lý và đồng bộ thông tin Invitation giữa Email và Calendar, đặc biệt là phần file đính kèm và thông tin Google Meet, để đảm bảo nội dung hiển thị nhất quán và thuận tiện cho người nhận sử dụng nhé ạ.
