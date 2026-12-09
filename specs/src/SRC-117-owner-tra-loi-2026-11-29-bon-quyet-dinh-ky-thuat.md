---
id: SRC-117
title: Owner trả lời 2026-11-29 bốn quyết định kỹ thuật DSN-4
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-29
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-07
approved_hash: sha256:155bebd292dfd394e8584494
---
Owner (HoaNguyen), chat ngày 2026-11-29, sau khi DSN-4 nháp được viết.

Claude hỏi, kèm đề xuất:
1. Dấu của app trên danh tính (RZ-05). Đề xuất: ghi `externalIds` kiểu custom có giá trị là id alias, cùng `recoveryEmail` là địa chỉ alias; khi nhận lại danh tính cũ thì đóng dấu cả lên danh tính đó. App cũ chỉ ghi `recoveryEmail` và đặt danh tính vào OU `/cloud-identity-only`, không có dấu sẵn.
2. Cách chặn danh tính tự tạo file, tạo bản sao, tải lên, tạo thư mục trong Google (RZ-09). Đề xuất: giới hạn dung lượng theo OU trong Admin console, cộng một công việc định kỳ liệt kê file do danh tính sở hữu và báo vận hành nếu thấy. Chưa kiểm chứng trên Google thật.
3. Cách thu hồi quyền ngay khi alias mất quyền trên file (RZ-24). Đề xuất: gọi thu hồi ở mọi điểm app đổi quyền của alias (chia sẻ, gỡ chia sẻ, chuyển file, Trash, xóa alias), cộng đối soát mỗi 15 phút cho thay đổi làm thẳng trong Google. Phương án khác: Drive changes watch từng hub, chính xác hơn nhưng nặng hạ tầng hơn.
4. Thời gian chờ giữa công bố khóa ký mới và ký bằng nó (RZ-31). Đề xuất: 24 giờ (86400 giây), JWKS đặt `max-age=3600`; thời gian cache thật của Google chưa có tài liệu xác nhận, kiểm bằng lần chạy thử trên staging.

Owner trả lời:
"Theo đề xuất"
