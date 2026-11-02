---
id: SRC-33
title: Owner answers 2026-11-02 màn hình hub của giao diện quản trị
version: 1.0.0
status: draft
owner: HoaNguyen
kind: owner-answers
received: 2026-11-02
from: HoaNguyen
supersedes:
approved_by:
approved_at:
approved_hash:
---
Owner answers, 2026-11-02 (owner: HoaNguyen), về màn hình hub của giao diện quản trị

Q1: Ghi chú MVP ngày 01/11 nói admin vẫn giữ "thêm hub", nhưng SPEC-6 mục 11 xếp "Hub" vào phần nâng cao đã hoãn (dẫn SRC-30#L16, dòng đó chỉ có chữ "Làm admin") và SPEC-6 chưa có màn hình hub. Nếu muốn làm màn hình hub (PLAN-3/TK-31) thì cần sửa SPEC-6 bằng flow change (SRC mới, revision, owner duyệt) rồi mới code. (Đề xuất: làm theo hướng đó.)
A1: theo đề xuất

Q2: Phạm vi màn hình hub: (a) chỉ danh sách và thêm hub (ghi chú MVP 01/11 chỉ nêu "thêm hub"); (b) đủ bốn việc gồm tắt, bật lại, sửa sức chứa. Cột "Tải" là tải đọc từ Google (SPEC-2/R-12). Lỗi thêm hub: nguyên văn lời giải thích của API cho lỗi mạo danh, một câu chung cho lỗi khác, khóa nút khi ô trống. Form thêm hub luôn hiện (trừ lúc tải lần đầu), sau khi thêm thành công danh sách tải lại tại chỗ, hub đang ngừng và không truy cập được chưa có dấu riêng. (Đề xuất: (a) và các lựa chọn trên.)
A2: làm hết task của MVP. cần suyệt thì báo tôi
Ghi chú của Claude: A2 không nêu rõ từng lựa chọn; Claude làm theo các đề xuất ở Q2 và để owner xác nhận hoặc đổi khi duyệt SPEC-6.
