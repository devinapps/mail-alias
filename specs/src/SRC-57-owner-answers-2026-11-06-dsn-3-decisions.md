---
id: SRC-57
title: Owner answers 2026-11-06 DSN-3 decisions
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-06
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-06
approved_hash: sha256:bb345a0d628fe36892097405
---
Owner answers, DSN-3 decisions, 2026-11-06 (owner: HoaNguyen)

Owner reply verbatim: "theo đề xuất"

Q1: Scope Drive ghi cấp cho backend?
A1: Scope https://www.googleapis.com/auth/drive.file (chỉ file app tạo hoặc mở); xác nhận chạy qua delegation khi test với Google thật.
Q2: Lưu dấu sao ở đâu?
A2: Bảng PostgreSQL drive_star.
Q3: Tính dung lượng đang dùng thế nào?
A3: Hỏi Drive mỗi lần tải lên (tổng quotaBytesUsed của mục mang thẻ).
Q4: Thư viện nén zip dạng stream?
A4: archiver (MIT).
Q5: Xem trước PDF?
A5: Trình xem PDF có sẵn của trình duyệt, nội dung lấy qua link ký.
