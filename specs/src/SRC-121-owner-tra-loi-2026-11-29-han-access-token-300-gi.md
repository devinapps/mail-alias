---
id: SRC-121
title: Owner trả lời 2026-11-29 hạn access token 300 giây và hủy khi kết thúc phiên
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-29
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-29
approved_hash: sha256:58c6cb5a9e8de86076ef1604
---
Owner (HoaNguyen), chat ngày 2026-11-29, sau review revision SPEC-11 1.0.0.

Claude hỏi, kèm đề xuất:
1. Hạn access token (Q-I2). SPEC chưa nêu giá trị; DSN-4 chọn 300 giây, thư viện mặc định 3600 (SRC-118#L25). Đề xuất 300 giây, cùng mức tối đa của ID token (SPEC-11/R-04), thêm AC đo biên và AC kiểm expires_in trong phản hồi token.
2. Hủy access token (Q-I3). R-12 không liệt access token đã cấp; DSN-4 hủy chúng khi kết thúc phiên. Thư viện thu hồi grant khi mã bị dùng lại, nên Google đổi lại cùng mã làm access token lần đầu chết (SRC-118#L22). Đề xuất đưa vào R-12 việc access token bị hủy ngay khi kết thúc phiên, và chấp nhận hành vi thu hồi khi dùng lại mã.

Owner trả lời:
"Đúng, cả hai"
