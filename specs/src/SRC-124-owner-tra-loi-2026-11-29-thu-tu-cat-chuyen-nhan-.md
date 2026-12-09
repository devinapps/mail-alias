---
id: SRC-124
title: Owner trả lời 2026-11-29 thứ tự cắt chuyển nhận lại, kiểm ready, mở đăng nhập
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-29
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-07
approved_hash: sha256:dc823b8b4f30de8494cc134d
---
Owner (HoaNguyen), chat ngày 2026-11-29, sau khi SRC-123 chốt doc_account làm gốc.

Claude hỏi, kèm đề xuất:
Thứ tự cắt chuyển. RZ-07 của DSN-4 đòi alias enabled và không còn phiên nào, nhưng SPEC-2/R-22 chỉ cho alias thành enabled sau khi admin chạy kiểm ready, và việc đó cần đăng nhập app mới. Đề xuất thứ tự: (1) chạy lệnh nhận lại danh tính lúc chưa ai đăng nhập app mới; (2) admin đăng nhập và chạy kiểm ready; (3) mở đăng nhập cho alias. Với thứ tự này điều kiện "không còn phiên" của RZ-07 chỉ áp dụng cho phiên của alias ở bước 1 (phiên admin không tính), và điều kiện enabled bị bỏ khỏi bước nhận lại.

Owner trả lời:
"Đúng, theo thứ tự đó"
