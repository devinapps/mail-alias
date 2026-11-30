---
id: SRC-134
title: Owner trả lời 2026-11-30 không làm SSO, chấp nhận mất dữ liệu 2 tài khoản .doc@
version: 1.0.0
status: draft
owner: HoaNguyen
kind: owner-answers
received: 2026-11-30
from: HoaNguyen
supersedes:
approved_by:
approved_at:
approved_hash:
---
Owner (HoaNguyen), chat ngày 2026-11-30, sau khi Claude nêu hệ quả của việc chuyển alias-mail.inapps.net sang app mới khi không có SSO.

Claude hỏi, kèm đề xuất:
Chuyển domain alias-mail.inapps.net sang app mới rồi bỏ Lambda và DynamoDB của hệ cũ. Hệ cũ đang là nhà cung cấp OIDC cho các danh tính .doc@ (2 alias có doc_account); app mới chưa có SSO. Đường A: giữ CloudFront, tách /oidc/* về Lambda cũ để SSO còn nguyên, chưa bỏ được Lambda. Đường B: trỏ DNS thẳng vào server, bỏ được CloudFront, Lambda và DynamoDB sau thời gian giữ lại, nhưng 2 danh tính .doc@ mất đăng nhập SSO và dữ liệu Drive, Docs gắn với chúng.

Owner trả lời:
"ko làm  SSO, chấp nhận mất data của 2 account .doc@ trong app cũ"
