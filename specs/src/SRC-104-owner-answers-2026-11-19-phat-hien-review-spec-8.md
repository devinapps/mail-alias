---
id: SRC-104
title: Owner answers 2026-11-19: phát hiện review SPEC-8 2.2.0
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-19
from: owner
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-19
approved_hash: sha256:39a1c99a96852f6ab0c0ace0
---
Trả lời phát hiện review của SPEC-8 2.2.0 (R-29 gắn tệp khi tạo, sửa sự kiện).

Q. Review gắn tệp còn vài điểm cần chốt. Theo đề xuất?
A. Theo đề xuất: (1) Cấp quyền xong thì đọc lại xác nhận như SPEC-9/R-06; không thấy thì tính là lỗi chia sẻ. (2) Chỉ chọn được tệp trong Drive của chính alias; tệp người khác chia sẻ cho alias không hiện trong hộp chọn. (3) Cùng một tệp chọn hai lần thì chỉ tính một. (4) "Thử lại chia sẻ" chỉ cấp cho khách hiện tại, khóa nút khi đang gửi. (5) Sự kiện lặp: sửa tệp chỉ áp cho "Mọi lần"; "Lần này" không đổi tệp. (6) Tải lên lỗi (quá cỡ, hết dung lượng) thì hộp hiện đúng câu lỗi của Drive, form giữ nguyên.
