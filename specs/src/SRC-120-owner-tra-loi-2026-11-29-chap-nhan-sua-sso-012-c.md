---
id: SRC-120
title: Owner trả lời 2026-11-29 chấp nhận sửa SSO-012 cho userinfo token mờ
version: 1.0.0
status: draft
owner: HoaNguyen
kind: owner-answers
received: 2026-11-29
from: HoaNguyen
supersedes:
approved_by:
approved_at:
approved_hash:
---
Owner (HoaNguyen), chat ngày 2026-11-29, sau review revision SPEC-11 1.0.0.

Claude hỏi, kèm đề xuất:
Yêu cầu gốc SSO-012 (SRC-1#L300) đòi userinfo kiểm bằng khóa của app theo RS256, kể cả token alg none, issuer khác, audience khác. Access token mờ (SRC-119#L21) không có chữ ký, nên R-05 mới bỏ phần "kiểm bằng khóa RS256" và ID token dùng làm bearer bị 401. Bạn có chấp nhận sửa yêu cầu của khách theo hướng này (userinfo tra cứu token mờ, không kiểm chữ ký) không? Đề xuất: chấp nhận.

Owner trả lời:
"Chấp nhận"
