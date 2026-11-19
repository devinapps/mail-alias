---
id: SRC-106
title: Owner answers 2026-11-19: tệp cũ khi sửa sự kiện
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-19
from: owner
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-19
approved_hash: sha256:7b64ce9ebf4f53ecd1d407ef
---
Trả lời phát hiện review DSN-2 0.7.0 (API-02 trả fileId để form sửa giữ tệp cũ).

Q. Form sửa sự kiện với tệp cũ đặc biệt (không có fileId, hoặc không thuộc Drive của alias). Chốt theo đề xuất?
A. Giữ nguyên tệp cũ: (1) Tệp đã có trên sự kiện không bị kiểm lại quyền sở hữu khi sửa. (2) Tệp không có fileId hiện thành chip có nút gỡ như tệp khác và được giữ khi lưu nếu không gỡ. (3) fileId chỉ trả cho người tổ chức và chỉ với tệp qua bộ lọc R-27. (4) Thêm test: chỉ sửa tiêu đề thì tệp cũ còn nguyên.
