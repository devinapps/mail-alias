---
id: SRC-108
title: Owner yêu cầu 2026-11-25 chuyển 50 tài khoản sang hệ thống mới, giữ domain alias-mail.inapps.net, xây OIDC provider
version: 1.0.0
status: approved
owner: HoaNguyen
kind: ticket
received: 2026-11-25
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-25
approved_hash: sha256:7b91720739fcea77310cd47a
---
<!-- Paste the source verbatim below this comment. Do not summarize, translate or fix it. Cite it as SRC-108#L<line>. Once approved it never changes; add a new SRC with supersedes: to replace it. -->
Owner (HoaNguyen), chat ngày 2026-11-23 đến 2026-11-25.

Owner yêu cầu:
"https://alias-mail.inapps.net
=> tôi muốn migration sang code của https://mailalias.inapps.technology/inbox
nghĩa là 50 accounts sang hệ thống code mới  nhưng vẫn giữ domain https://alias-mail.inapps.net
==> giúp tôi plan chuẩn bị và step by step thực hiện"

Owner chỉ code cũ:
"@"/Users/honda/InApps/projects/inapps-alias-mail/"
đây là code cũ cho hệ thống cũ. sẽ được deploy lên lambda"

Claude hỏi ba câu:
1. Google Workspace có đang dùng app cũ làm IdP (SSO with third-party IdP trỏ tới alias-mail.inapps.net) không? Nếu có: (a) nginx route riêng /oidc/* và /.well-known/* về Lambda cũ, hoặc (b) xây IdP OIDC trong code mới (feature mới, đi flow change/feature có SRC). Nếu không: bỏ qua.
2. Hai hệ thống dùng chung GCP project / service account / domain-wide delegation không?
3. Có cần giữ dữ liệu shared Drive/Sheets/Docs (bảng shared) không?

Owner trả lời:
"1.b
2.có
3.không"

Claude đề xuất flow feature (BRIEF-1/C-69, SPEC SSO & Identity chưa viết), risk high. Owner trả lời:
"đồng ý, bắt đầu tạo SRC"
