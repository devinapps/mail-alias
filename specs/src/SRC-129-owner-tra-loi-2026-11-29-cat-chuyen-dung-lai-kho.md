---
id: SRC-129
title: Owner trả lời 2026-11-29 cắt chuyển dùng lại khóa ký cũ
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-29
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-07
approved_hash: sha256:27cbe8f7cc7c242ebea85e16
---
Owner (HoaNguyen), chat ngày 2026-11-29, sau khi SPEC-11 2.0.0 được duyệt.

Claude hỏi, kèm đề xuất:
(Q-F) Cắt chuyển khóa ký. Trước khi trỏ DNS, Google chỉ thấy JWKS của app cũ; nếu app mới ký bằng khóa mới ngay sau cắt chuyển, Google có thể chưa có khóa này trong cache. Phương án (a): dùng lại khóa riêng của app cũ (nhập vào SSM), ký bằng nó lúc cắt chuyển rồi quay khóa sau bằng quy trình công bố trước và chờ cache (DEC-09); Google không thấy thay đổi nào lúc cắt chuyển nhưng phải lấy khóa riêng ra khỏi app cũ. Phương án (b): công bố khóa mới qua JWKS của app cũ trước; không đụng khóa riêng cũ nhưng phải sửa app cũ và chờ cache Google trước ngày cắt chuyển. Đề xuất (a).

Owner trả lời:
"Dùng lại khóa cũ"
