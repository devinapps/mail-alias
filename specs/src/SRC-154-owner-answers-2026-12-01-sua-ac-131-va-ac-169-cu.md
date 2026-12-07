---
id: SRC-154
title: Owner answers 2026-12-01 sửa AC-131 và AC-169 của SPEC-5
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-12-01
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-01
approved_hash: sha256:13c9698c199b3b9c0124c7f9
---
Owner answers, change SPEC-5 (AC-131, AC-169), 2026-12-01 (owner: HoaNguyen)

Q1 (SPEC-5/AC-131): AC-131 của SPEC-5 đòi tiêu đề 60 ký tự hiện đủ ở 1280, nhưng vùng tiêu đề chỉ còn khoảng 210px (cần khoảng 445px). Sửa thế nào?
A1: Sửa AC thành tiêu đề ngắn (Recommended). Đổi fixture thành tiêu đề khoảng 20 ký tự hiện đủ, snippet cắt trước. Khớp bố cục thật và mọi AC khác (cột 420px, dòng 40px một dòng chữ). Cần một change SPEC-5.

Q2 (SPEC-5/AC-169): AC-169 ghi "5 minutes ago" nhưng bản dịch đã duyệt (SRC-77, en.ts) là "5 min ago". Chọn bên nào làm chuẩn?
A2: Sửa AC thành "5 min ago" (Recommended). Theo bản dịch đã duyệt, app đang hiện đúng chuỗi này. Chuỗi ngắn hơn khoảng 30px nhưng tiêu đề vẫn luôn còn ít nhất một ký tự. Cùng một change SPEC-5 với AC-131.
