---
id: SRC-3
title: Owner answers 2026-10-27 refactoring scope
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-10-27
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-27
approved_hash: sha256:b33d575071f9be4e18852961
---
Owner answers, refactoring scope, 2026-10-27 (owner: HoaNguyen)

Q1: 5 câu hỏi mở của BRIEF-1: 1. Số người dùng lúc ra mắt (G-01): bao nhiêu alias user, và ngày nào? 2. Có thay thế hệ thống đang chạy không (ASM-01): app mới thay inapps-alias-mail đang chạy, và phải chuyển alias, session, dữ liệu cũ sang? Hay đây là bản build tách riêng? 3. Hạn chót và ngân sách bản đầu (ASM-02). 4. Phạm vi bản đầu (ASM-03): chỉ các feature Must hay cả 85? 5. Môi trường staging (ASM-04): đã có Workspace tenant, hub thử nghiệm, Google Cloud project và domain công ty cho staging chưa?
A1: dựa theo yêu cầu cũ là thế ! bạn có đề xuất hay ý kiến bổ sung, phản biện nào tốt hơn ko ?
A1 (tiếp): docs tiêng Việt hết cũng okie.

Q2: Bạn đồng ý các đề xuất trên để tôi cập nhật BRIEF-1 chứ? (6 đề xuất: 1. xin xác nhận điều khoản licence Google và thêm RISK-07; 2. làm lại từ đầu hay giữ backend cũ, cần biết lý do làm lại; 3. không tự viết đăng nhập và OIDC provider, dùng thư viện đã kiểm chứng; 4. Next.js chưa chắc phù hợp, so sánh trong DSN; 5. hoãn trình soạn Docs/Sheets trong app và F-SHR-03, chia 3 pha; 6. chạy spike trên Google thật trước khi viết SPEC chi tiết.)
A2: đây là version refactoring nên hãy là tốt nhất, không nhất thiết phải NextJS nếu không phù hợp. App hiện tại load content email khá lâu và thiếu bảo mật content cho từng email. admin có thể đọc hết các content. => cần cải thiện
