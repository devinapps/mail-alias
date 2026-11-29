---
id: SRC-103
title: Owner answers 2026-11-19: chia sẻ tệp gắn vào sự kiện
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-19
from: owner
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-19
approved_hash: sha256:cfa1a5d4b54fec2377a3503c
---
Trả lời các điểm còn mở của yêu cầu SRC-102 (gắn tệp khi tạo, sửa sự kiện).

Q1. Cấp quyền xem file cho khách bị lỗi (Google từ chối một địa chỉ) khi lưu sự kiện: xử lý thế nào?
A1. Lưu và báo kết quả một phần: sự kiện và thư mời vẫn gửi; form báo "Đã lưu, nhưng chưa chia sẻ được tệp cho: …" kèm nút Thử lại chia sẻ (giống kết quả một phần của R-18).

Q2. Khách là alias khác cùng hub (Drive cấm chia sẻ cho hub và alias cùng hub, SPEC-9/R-14): xử lý thế nào?
A2. Bỏ qua khách đó: không cấp quyền cho alias cùng hub, không báo lỗi; các khách khác vẫn được cấp.

Q3. Gỡ một file khỏi sự kiện, hoặc gỡ một khách: có thu hồi quyền xem đã cấp không?
A3. Không thu hồi: chỉ gỡ link khỏi sự kiện; quyền đã cấp giữ nguyên (có thể đang dùng ở chỗ khác), người dùng tự thu hồi trong Drive.
