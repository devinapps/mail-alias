---
review_of: DSN-1
version: 0.8.0
reviewed_hash: sha256:e57543f558e838864115ab4b
---

# Review DSN-1 0.8.0 (revision of 0.7.0)

- Reviewer: Claude (independent review, read-only)
- Date: 2026-11-08
- Scope: API-51 (check order, 400 body) and RZ-44, from `node .skyline/skyline.mjs diff DSN-1`
- Files read:
  - specs/design/DSN-1-kien-truc-alias-mail-app.rev.md (front matter L1-18, API-51 L147, RZ-44 L242)
  - specs/spec/SPEC-2-quan-ly-alias-hub-va-cap-phat-tren-google.rev.md (R-23 L135, AC-170..173 L428-431)
  - specs/src/SRC-81-*.md
  - apps/api/src/provisioning/convert/convert-to-alias.service.ts (deleteOldAccount L181-210, findConversion)
  - apps/api/src/provisioning/convert/conversions.controller.ts (L50-57)
  - apps/api/src/audit/admin-audit.interceptor.ts
  - /Users/honda/.claude/plugins/cache/skyline-plugin/skyline-guard/0.7.4/reference/spec-logic.md

## Findings

| # | Item | Path:line | Type | Problem | Refuting scenario | Owner question | Resolution |
|---|------|-----------|------|---------|-------------------|----------------|------------|
| 1 | API-51 order and 400 body | DSN-1 rev L147 | - (verified) | Matches code: findConversion undefined (incl. non-UUID id) → 404 (service L182-183); then confirm !== true → 400 with `confirm_text`, `confirm_button` before the lock, `deleted_at` and 409 checks (L184-195). No finding. | - | - | |
| 2 | RZ-44 exception | DSN-1 rev L242 | 3 Contradiction with code | RZ-44 says the absent-field 400 branch does not INSERT. Code: the route has `@AuditAction('delete_old_employee_account')` (controller L52) and the interceptor/filter write one row on every branch (interceptor L24, L77-91, L131-140). No skip exists. | AC-170 against current code: 1 audit row instead of 0. | None; needs a code task. | |
| 3 | RZ-44 mechanism | DSN-1 rev L242 | 4 Hidden decision (inference) | The interceptor cannot tell "job exists" from the request; only the service knows (404 vs 400). DSN does not say how the skip is realised (service-marked error, request flag, or route writing its own audit via AuditService like PLAN-2 routes). | Implementer skips audit in the interceptor on "body lacks field": an unknown job with no field (404) is then not audited, breaking AC-172. | Which component decides the skip? | |
| 4 | RZ-44 "không có trường" | DSN-1 rev L242 | 5 Ambiguity | Absent vs `null` vs empty/non-JSON body is undecided; `{confirm_file_ownership_warning:null}` has the key present. Inherits SPEC-2 R-23's absent-vs-false split, which SRC-81 does not make (see SPEC-2-0.7.0 F1). | Client serialises an unset field as `null`: audited per RZ-44, not audited by an implementation testing `== null`. | Treat null as absent? Treat false as a dialog fetch too? | |
| 5 | revision_reason | DSN-1 rev L17 | 5 Ambiguity | Reason says "follow SPEC-2 0.6.0" but parent pins SPEC-2@0.7.0 and the rows realise the 0.7.0 wording. | Reader traces to 0.6.0 R-23 ("mọi điều kiện khác đều đạt"), which conflicts with API-51's order. | Update reason to SPEC-2 0.7.0. | |

## Top 3

1. RZ-44's exception is not implemented: the interceptor audits the 400 (F2).
2. DSN does not say which component decides the skip; a naive interceptor check breaks AC-172 (F3).
3. Absent vs null vs false undecided at source level (F4); revision_reason cites the wrong SPEC-2 version (F5).

## Giải quyết

| Finding | Cách giải quyết |
| --- | --- |
| API-51 | Đúng, giữ |
| RZ-44 chưa có trong mã | PLAN-7/TK-16 hiện thực, Files thêm convert-to-alias.service.ts |
| Ai quyết bỏ audit | RZ-44: service gắn cờ lên lỗi 400, interceptor và filter đọc cờ |
| Thiếu, null, false | RZ-44: mọi giá trị khác true, kể cả thân rỗng, theo SPEC-2 0.7.0 |
| revision_reason | Sửa thành SPEC-2 0.7.0 |
