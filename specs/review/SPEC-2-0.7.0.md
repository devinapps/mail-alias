---
review_of: SPEC-2
version: 0.7.0
reviewed_hash: sha256:470ec7c5b3e746b8e408716a
---

# Review SPEC-2 0.7.0 (revision of 0.6.0)

- Reviewer: Claude (independent review, read-only)
- Date: 2026-11-08
- Scope: R-23 (exception wording), AC-172 (changed), AC-173 (added), from `node .skyline/skyline.mjs diff SPEC-2`
- Files read:
  - specs/spec/SPEC-2-quan-ly-alias-hub-va-cap-phat-tren-google.rev.md (R-23 L135, AC-87 L346, AC-170..173 L428-431)
  - specs/src/SRC-81-*.md
  - apps/api/src/provisioning/convert/convert-to-alias.service.ts (deleteOldAccount L181-210)
  - apps/api/src/provisioning/convert/conversions.controller.ts (L50-57)
  - apps/api/src/audit/admin-audit.interceptor.ts
  - /Users/honda/.claude/plugins/cache/skyline-plugin/skyline-guard/0.7.4/reference/spec-logic.md

## Findings

| # | Item | Path:line | Type | Problem | Refuting scenario | Owner question | Resolution |
|---|------|-----------|------|---------|-------------------|----------------|------------|
| 1 | R-23 exception | SPEC-2 rev L135 | 4 Hidden decision | SRC-81#L15/L19 skips audit for "lời xóa chưa xác nhận" (the dialog-fetch call). R-23 narrows this to "no confirm field at all"; `confirm_file_ownership_warning: false` (also unconfirmed) now audits. The owner did not make that split. | A client sends `{confirm_file_ownership_warning:false}` to open the dialog: gets 400 + dialog text, but an audit row is written, against the owner's "skip it". AC-173 asserts that row, locking in the unsourced split. | Should a request with the field present but not true (false, null) also skip audit, or only an absent field? | |
| 2 | R-23 exception | SPEC-2 rev L135 | 4 Hidden decision | Exception now covers any existing job, including unfinished, not-safe, or already-deleted jobs. SRC-81 only speaks of opening the dialog after conversion. Matches code order (404, then 400 before any state check, service L182-195), but that is code, not source. | Admin calls an unfinished job without confirm: 400, no audit. The 0.6.0 AC-172 asserted an audit row for exactly this case and was removed. | Confirm: no audit for the confirm-less call on any existing job regardless of state? | |
| 3 | AC-170 vs R-23 | SPEC-2 rev L428 | 6 Weak AC | The only AC proving "0 new audit rows" uses a finished, deletable job. No AC for the exception on a not-safe or already-deleted job, or with an empty body. | Implementation that skips audit only when the job is deletable passes AC-170 yet violates R-23. | Add AC: job exists but not safe (or deleted), no confirm field → 400, 0 new audit rows? | |
| 4 | revision_reason "khớp mã" | SPEC-2 rev L17 | 3 Contradiction (inference) | Reason says R-23 matches the code. The route carries `@AuditAction` (controller L52) and the interceptor/filter write a row on every success and error branch (interceptor L24, L131-140); no path skips API-51's 400. Only the check order matches. | Run AC-170 against current code: one audit row is written, test fails. | None (wording); code change needed. | |
| 5 | R-23 non-admin clause | SPEC-2 rev L135 | 6 Weak AC | Non-admins are rejected by the guard (403) before the job lookup; no AC covers non-admin + no confirm field → one audit row. | An implementation that checks "no field → skip" before the guard outcome writes nothing for a non-admin. | Add AC: non-admin, no confirm field → 403, one audit row? | |

## Top 3

1. Absent vs false confirm-field split (F1) is not in SRC-81; AC-173 encodes it. Ask owner.
2. Exception extended to every job state (F2) and tested only for a deletable job (F3).
3. "khớp mã" is half true: the interceptor still audits the 400 (F4); code change needed.

## Giải quyết

| Finding | Cách giải quyết |
| --- | --- |
| Thiếu và false | R-23 nay coi mọi giá trị khác true là chưa xác nhận, đúng chữ "chưa xác nhận" của SRC-81; AC-173 đổi: false và thân rỗng cho 0 bản ghi |
| Mọi trạng thái job | Chấp nhận: lời lấy chữ hộp thoại (SRC-81#L15) không phụ thuộc trạng thái job và không xóa gì; R-23 nêu rõ "ở bất kỳ trạng thái nào" |
| AC-170 hẹp | AC-173 thử job chưa an toàn để xóa |
| "khớp mã" | Sửa revision_reason; mã đổi ở PLAN-7/TK-16 |
| Không phải admin | Thêm AC-174 |
