---
id: SRC-102
title: Owner yêu cầu 2026-11-19: gắn tệp khi tạo, sửa sự kiện
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-19
from: owner
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-19
approved_hash: sha256:fc2b0e15fa763b4b8bec9058
---
Yêu cầu của owner (2026-11-19), kèm ảnh form "Sự kiện mới" của Lịch (Tiêu đề, Cả ngày, Bắt đầu, Kết thúc, Khách, Địa điểm, Mô tả, Lặp lại, Thêm Google Meet, Hủy, Lưu):
"cho phép attach file"

Q1. Form tạo/sửa sự kiện: gắn file bằng cách nào?
A1. Chọn từ Drive của alias + tải lên: nút "Thêm tệp" mở hộp chọn file trong Drive của alias (SPEC-9) hoặc tải file từ máy lên Drive của alias rồi gắn; sự kiện lưu link Drive như Google Calendar.

Q2. Khách nhận lời mời có được quyền xem file không?
A2. Tự chia sẻ quyền xem cho khách: khi lưu, app cấp quyền xem file cho đúng các địa chỉ khách; khách thêm sau cũng được cấp; không mở link công khai.

Q3. Giới hạn số file mỗi sự kiện?
A3. Tối đa 5 file: giới hạn thấp hơn cho gọn giao diện.
