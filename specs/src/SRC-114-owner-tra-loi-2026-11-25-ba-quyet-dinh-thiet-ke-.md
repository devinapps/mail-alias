---
id: SRC-114
title: Owner trả lời 2026-11-25 ba quyết định thiết kế DSN-4 OIDC provider
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-25
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-25
approved_hash: sha256:95703a7bbb4a09574841fd3a
---
<!-- Paste the source verbatim below this comment. Do not summarize, translate or fix it. Cite it as SRC-114#L<line>. Once approved it never changes; add a new SRC with supersedes: to replace it. -->
Owner (HoaNguyen), chat ngày 2026-11-25, sau khi SPEC-10 và SPEC-11 0.1.0 được duyệt.

Claude hỏi, kèm đề xuất:
1. Thư viện OIDC provider. Đề xuất (a): oidc-provider của panva (đã được OpenID chứng nhận, làm sẵn discovery, JWKS, PKCE, kiểm client, cấp mã và token; cần adapter PostgreSQL để mã dùng một lần nguyên tử và nối luồng ticket sang phiên SSO vào cơ chế interaction). Lựa chọn (b): jose cộng endpoint tự viết (trái SRC-3#L21-22).
2. Tổ chức mã. Đề xuất: theo quy ước hiện có, thư mục module apps/api/src/sso/ và apps/api/src/identity/, đăng ký trong app.module.ts như các module khác; không đổi cấu trúc.
3. Wireframe màn hình mới của SPEC-11 (nhãn "mở dưới tên…" trên nút Mở, hộp đồng ý lộ địa chỉ, hộp thoại lỗi, trang lỗi SSO có nút "Về app"). Đề xuất: vẽ mockup trước khi khóa API (skyline-guard:mockup); bỏ qua thì chấp nhận cảnh báo D02 và có thể phải change lại.

Owner trả lời:
"Theo đề xuất"
