---
id: SRC-159
title: Owner answers 2026-12-07 chot muc con mo UI 1.5
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-12-07
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-07
approved_hash: sha256:4616300e65ecc924b953a4de
---
Owner answers 2026-12-07 chốt các mục còn mở của change UI 1.5 hướng B (owner: HoaNguyen)

Q1 (R-03 địa chỉ người gửi): API mail chỉ trả tên và isSelf, không trả địa chỉ người gửi, nên tông avatar đang chọn theo băm tên hiển thị. Sửa rule R-03 hay thêm address vào API?
A1: Sửa R-03 (Recommended): tông avatar chọn theo băm tên hiển thị đã đổi sang chữ nhỏ, không thêm trường API, không đụng backend và DSN.

Q2 (ASM-16, thanh thao tác 60px ở 768 đến 1039, màu hover hàng): lấy bản Claude đề xuất đang cài?
A2: Chấp nhận đề xuất (Recommended): giữ bố cục hai bước của Hộp thư ở 768 đến 1039, thanh thao tác 60px và màu hover hàng như đã cài.

Q3 (nút bị vô hiệu ở admin và nhãn 11px): giữ chữ #6b625a trên nền #f6efe7 và nhãn 11px của thanh dưới?
A3: Chấp nhận (Recommended): giữ cả hai như đã cài.

Q4 (màu ô icon danh mục của SPEC-5 AC-65 và DSN-4 Q-C): xử lý thế nào?
A4: Ô icon theo đúng giá trị SPEC-5 AC-65 đã nêu, không đổi giá trị; DSN-4 để sau, là change riêng ngoài PR UI này.
