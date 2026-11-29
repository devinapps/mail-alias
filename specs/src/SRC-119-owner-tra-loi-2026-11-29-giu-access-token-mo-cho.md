---
id: SRC-119
title: Owner trả lời 2026-11-29 giữ access token mờ cho OIDC provider
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-29
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-29
approved_hash: sha256:4d27e87d4f5ec0d751148835
---
Owner (HoaNguyen), chat ngày 2026-11-29, sau khi spike SRC-118 cho thấy oidc-provider cấp access token mờ.

Claude hỏi, kèm đề xuất:
Định dạng access token của OIDC provider (RZ-15 của DSN-4). SPEC-11/R-05, AC-22, AC-23 coi access token là JWT RS256 và gọi userinfo bằng ID token; thư viện mặc định cấp chuỗi mờ, expires_in 3600, và userinfo bằng ID token trả 401 (SRC-118#L25). Lựa chọn (a): giữ token mờ, rồi change SPEC-11/R-05, AC-22, AC-23 và đặt ttl.AccessToken; đơn giản hơn nhưng sửa SPEC đã duyệt. Lựa chọn (b): bật JWT qua resourceServer.accessTokenFormat, giữ nguyên SPEC, nhưng phải bật thêm resourceIndicators. Đề xuất (a), vì Google chỉ cần ID token và userinfo chỉ phục vụ đối chiếu.

Owner trả lời:
"Giữ token mờ"
