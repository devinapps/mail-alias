---
id: SRC-111
title: Owner trả lời 2026-11-25 bốn câu hỏi mở detail SPEC-10 và SPEC-11
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-25
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-25
approved_hash: sha256:edc3e62319c27fe00667125a
---
<!-- Paste the source verbatim below this comment. Do not summarize, translate or fix it. Cite it as SRC-111#L<line>. Once approved it never changes; add a new SRC with supersedes: to replace it. -->
Owner (HoaNguyen), chat ngày 2026-11-25, tiếp theo SRC-110.

Claude đề xuất:
Q1 (SPEC-10/R-01): Công thức địa chỉ danh tính: <phần trước @>.doc@inapps.net; địa chỉ có phần trước @ kết thúc bằng .doc thì không suy ra gì. Giống hệt code cũ (idpIdentity.js:58-62), để danh tính có sẵn khớp được khi chuyển.
Q2 (SPEC-10/R-03): Mật khẩu ngẫu nhiên bỏ ngay dài tối thiểu 28 ký tự, bằng code cũ (docAccount.js:88).
Q3 (SPEC-10/R-10): Alias đã có danh tính mà dữ liệu app cũ ghi địa chỉ khác: giữ địa chỉ đang có và nêu trong báo cáo nhận lại.
Q4 (SPEC-11/F-01): Nút Mở trong lúc app xử lý (kiểm quyền, tạo danh tính, cấp quyền, cấp ticket): chuyển sang trạng thái đang xử lý và bị khóa cho tới khi tab mới mở hoặc có lỗi, để tránh bấm hai lần.

Owner trả lời:
"Theo đề xuất"
