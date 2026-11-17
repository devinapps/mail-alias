---
id: SRC-86
title: Owner yêu cầu 2026-11-17 nút làm mới danh sách thư
version: 1.0.0
status: approved
owner: HoaNguyen
kind: document
received: 2026-11-17
from: 
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-17
approved_hash: sha256:536561a7811d8372ffc3fc4a
---
Owner (HoaNguyen), chat ngày 2026-11-17, màn danh sách thư của alias.

Owner yêu cầu:
"giúp tôi thêm button refresh ( nhấn hoặc tự động  5 mins/ 1 lần ) giúp inbox cập nhập sớm thay vì ngồi chờ mãi"

Claude trả lời: danh sách thư chỉ tải một lần khi mở hoặc đổi view, chưa có nút làm mới hay tự tải lại (code:apps/web/src/mail/ThreadListScreen.tsx#L41). Claude đề xuất:
1. Nút "Làm mới" ở đầu danh sách; bấm thì tải lại danh sách tại chỗ, không hiện skeleton che danh sách đang xem.
2. Tự làm mới mỗi 5 phút khi tab đang mở; tab bị ẩn thì tạm dừng, quay lại tab thì làm mới ngay.
3. Giữ trạng thái đang xem: hội thoại vừa chuyển đi (đang chờ Undo) vẫn ẩn; nếu đã bấm Load more thì lần tự làm mới chỉ cập nhật trang đầu, không xóa phần đã tải thêm.
4. Lỗi khi tự làm mới thì im lặng, giữ danh sách cũ; chỉ khi bấm nút mà lỗi mới hiện banner lỗi.
Lưu ý: nút chỉ lấy lại dữ liệu server đang có; nếu thư về chậm do khâu đồng bộ Gmail về server thì cần xem riêng.

Owner trả lời:
"Đồng ý, mở change"
