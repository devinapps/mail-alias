---
id: SRC-85
title: Owner yêu cầu 2026-11-10 thêm nút Xóa hẳn hub rỗng
version: 1.0.0
status: approved
owner: HoaNguyen
kind: ticket
received: 2026-11-10
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-10
approved_hash: sha256:fd27d5cb27a0788307daa534
---
Owner (HoaNguyen), chat ngày 2026-11-10, trang https://mailalias.inapps.technology/admin/hubs.

Owner hỏi:
"không thể xoá hub ? xoá có vấn dề liên quan nào ko ?"

Claude trả lời: trang chỉ có Tắt hub / Bật hub; tắt bị từ chối khi hub còn alias (HUB_HAS_ACCOUNTS); retire hub chưa bật trong MVP (501, SPEC-2/R-21); không có thao tác xóa hẳn bản ghi hub. Claude đề xuất ba hướng: hướng dẫn dọn thủ công, thêm nút Xóa hẳn hub rỗng, hoặc bật retire.
Owner trả lời:
"mở change để thêm nút Xóa hẳn hub rỗng (chỉ cho hub đã tắt và không còn alias)"
