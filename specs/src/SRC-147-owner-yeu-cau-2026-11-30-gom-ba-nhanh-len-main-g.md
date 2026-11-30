---
id: SRC-147
title: Owner yêu cầu 2026-11-30 gom ba nhánh lên main, gồm rich-content
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-30
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-30
approved_hash: sha256:67c8a8407ae0cd8e113dab92
---
Owner (HoaNguyen), chat ngày 2026-11-30, về việc đưa ba nhánh lên main để deploy.

Owner yêu cầu:
"deploy lên server"

Claude hỏi: đưa nhánh nào lên main trước (perf và admin trước, hay gom cả ba).
Owner trả lời:
"Gom cả ba"

Claude báo: nhánh chữ ký tách từ change/rich-content, spec ở hai phía là hai dòng phiên bản khác nhau; hỏi deploy hai nhánh trước hay chuyển chữ ký lên main.
Owner trả lời:
"Chuyển chữ ký lên main"

Claude hỏi: mã chữ ký dựa vào bộ lọc HTML của rich-content (ảnh từ xa thành chữ alt, ưu tiên HTML); đưa luôn rich-content lên main cùng chữ ký?
Owner trả lời:
"Có, gồm rich-content"

Ghi chú của Claude: các SRC đã duyệt ở nhánh khác được chép nguyên văn thành SRC mới trên main: SRC-44 → SRC-142, SRC-45 → SRC-143, SRC-136 → SRC-144, SRC-140 → SRC-145, SRC-139 → SRC-146 (trong SRC-146 chỉ đổi trích dẫn SRC-140 thành SRC-145).
