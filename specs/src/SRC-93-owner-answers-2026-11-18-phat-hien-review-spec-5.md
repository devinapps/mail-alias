---
id: SRC-93
title: Owner answers 2026-11-18: phát hiện review SPEC-5 1.6.0
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-18
from: owner
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-18
approved_hash: sha256:63840a7c960af9bf4f2b1dbe
---
Trả lời phát hiện review SPEC-5 1.6.0.

Q1. Một hội thoại có nhiều thư lời mời/cập nhật của cùng sự kiện. Thẻ file Drive hiện ở thư nào?
A1. Mọi thư lời mời: mỗi thư lời mời của sự kiện đều hiện danh sách file hiện tại của sự kiện; danh sách cập nhật khi mở lại hội thoại.

Q2. Sự kiện mà alias đã trả lời No (không phải người tổ chức hủy): thư lời mời có còn hiện thẻ file Drive không?
A2. Vẫn hiện: chỉ khi người tổ chức hủy sự kiện mới ẩn; alias trả lời No vẫn thấy file.

Q3. File Drive không có tên (ATTACH thiếu FILENAME), và thẻ invite.ics đã gộp mà tải phần text/calendar bị lỗi. Chốt thế nào?
A3. Tên = link; lỗi như R-14: file không tên hiện link làm tên; tải lỗi thì thẻ hiện "Không tải được tệp. Hãy thử lại." theo R-14, không tự chuyển sang phần kia. Khoảng cách R-16 áp cả cho khu chỉ có thẻ Drive.
