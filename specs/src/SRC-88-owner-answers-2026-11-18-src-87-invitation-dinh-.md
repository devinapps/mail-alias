---
id: SRC-88
title: Owner answers 2026-11-18: SRC-87 invitation đính kèm và Meet
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-18
from: owner
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-18
approved_hash: sha256:77e46159559594ea29319c27
---
Owner chọn gộp một change cho SRC-87 (không tách fix Meet).

Q1. Thư mời từ Google Calendar: file Drive mà người tổ chức gắn vào chỉ nằm dưới dạng link trong nội dung thư, không phải file đính kèm MIME (ngoài file invite.ics). Khu "Đính kèm (N)" trên email nên lấy danh sách file từ đâu?
A1. Lấy từ sự kiện: sau khi đồng bộ, lấy trường attachments của sự kiện trên Calendar (tên, loại, link Drive) để hiện thẻ, bấm vào sẽ mở link Drive.

Q2. Thẻ của file Drive trong email và trong chi tiết sự kiện: khi bấm vào thì làm gì? (App không tải được bytes nếu file chưa được chia sẻ cho alias.)
A2. Mở link Drive tab mới: mở fileUrl của Google trong tab mới, quyền xem do Google quyết định; thẻ có nút "Mở" thay vì "Tải về".

Q3. File invite.ics hiện đang có trong khu Đính kèm của thư mời. Giữ hay ẩn?
A3. Giữ như Gmail: không đổi gì.

Q4. Link Meet chỉ có trong mục Địa điểm (location) hoặc mô tả của lời mời: hiển thị thế nào?
A4. Hiện khối Meet + ghi nguồn: quét cả location lẫn mô tả, dựng lại link từ mã họp (R-17), hiện Join và mã họp kèm ghi chú "lấy từ nội dung lời mời" theo R-21; không còn "Không có cuộc họp video".
