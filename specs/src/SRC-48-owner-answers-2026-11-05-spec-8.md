---
id: SRC-48
title: Owner answers 2026-11-05 SPEC-8
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-05
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-05
approved_hash: sha256:096bc5268d33d3ea228aab04
---
Owner answers, clarify SPEC-8, 2026-11-05 (owner: HoaNguyen)

Owner reply verbatim: "theo dề xuất"

Q1: Lịch alias tạo khi nào (SRC-1#L148 nói lần đầu dùng Calendar; SPEC-2/R-04 nói có trước lần đăng nhập đầu)?
A1: Theo SPEC-2/R-04: lịch tạo lúc cấp phát alias; nếu lần đầu alias mở Calendar mà chưa có lịch (vd alias từ app cũ) thì app tạo bù.
Q2: Đồng bộ lời mời nền định kỳ (SRC-1#L163, mức Could) có thuộc pha này không?
A2: Để pha sau; pha này chỉ đồng bộ khi mở lịch, Refresh, quay lại tab.
Q3: Sự kiện lặp và link Meet (mức Should) có làm trong pha này không?
A3: Làm cả hai trong pha này.
Q4: Họp Meet truy cập mở (CAL-035) làm trong pha này không?
A4: Pha này ẩn tùy chọn và hiện hướng dẫn cho admin; làm thật ở pha sau.
Q5: Lời mời trong màn hình mail xử lý thế nào?
A5: Trong mail chỉ hiện thẻ "Đây là lời mời họp" kèm link mở sự kiện trên lịch; trả lời Yes/Maybe/No làm ở lịch.
