---
id: SRC-123
title: Owner trả lời 2026-11-29 nhận lại danh tính lấy doc_account của app cũ làm gốc
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-29
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-07
approved_hash: sha256:1411975a75969385a4c66e5a
---
Owner (HoaNguyen), chat ngày 2026-11-29, sau review DSN-4 (phát hiện F-01).

Claude hỏi, kèm đề xuất:
Nhận lại danh tính .doc@ của app cũ (RZ-07 của DSN-4). App cũ có ghi doc_account và doc_account_at lên dòng alias trong DynamoDB (lambda/storage.js dòng 119), nhưng DSN-4 đã khẳng định sai là app cũ không lưu bản ghi danh tính. Đề xuất: lấy doc_account của app cũ làm bản ghi gốc rồi đối chiếu Directory; chỉ suy địa chỉ từ alias khi doc_account rỗng. Phương án khác: chỉ suy địa chỉ từ alias, bỏ qua doc_account.

Owner trả lời:
"Đúng, lấy doc_account"
