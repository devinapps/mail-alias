---
id: SRC-83
title: Owner bug report 2026-11-09 tạo alias chậm và Thiết lập chưa xong
version: 1.0.0
status: draft
owner: HoaNguyen
kind: ticket
received: 2026-11-09
from: HoaNguyen
supersedes:
approved_by:
approved_at:
approved_hash:
---
<!-- Paste the source verbatim below this comment. Do not summarize, translate or fix it. Cite it as SRC-83#L<line>. Once approved it never changes; add a new SRC with supersedes: to replace it. -->
Owner (HoaNguyen), chat ngày 2026-11-09, báo lỗi trên trang https://mailalias.inapps.technology/admin/accounts.

Owner viết:
"* tạo alias account rất lâu mới feedback thành công
* xong có status : "Thiết lập chưa xong" => không login được"

Claude đề xuất hai việc: tạo alias chạy nền (trả 202 ngay, hiện từng bước) cùng rút hạn chờ thư thử, và sửa nguyên nhân bước lỗi. Claude hỏi: "Mở flow change để chạy nền và rút hạn thư thử?"
Owner trả lời:
"Mở flow change"
