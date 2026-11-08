---
review_of: SPEC-2
version: 0.6.0
reviewed_hash: sha256:8bcc871740ae573801b5d3ad
---

# Review: SPEC-2 0.6.0 (revision R-23)

- Reviewer: Claude (independent review subagent)
- Date: 2026-11-08
- Scope: rule R-23 (the only change vs 0.5.0) and the ACs that test R-23's audit behaviour

## Files read

- specs/spec/SPEC-2-quan-ly-alias-hub-va-cap-phat-tren-google.rev.md (0.6.0), diff vs .md (0.5.0) via `node .skyline/skyline.mjs diff SPEC-2`
- specs/src/SRC-1-alias-mail-app-product-requirements-v2-google-sh.md (L102, L327)
- specs/src/SRC-81-owner-khong-ghi-audit-khi-mo-hop-thoai-xoa-tai-k.md (L15, L19)
- specs/spec/SPEC-6-giao-dien-quan-tri.md (R-21 L204, AC-91 L446, AC-92 L447, X-47 L151)
- skyline-guard 0.7.4 reference/spec-logic.md

## Source check

- SRC-1#L102: "every administrative or security-relevant action leaves an audit record" - supports the base rule; does not support any exception.
- SRC-1#L327: "keep an audit trail of security and admin events that can only be added to" - supports append-only audit; lists "deleting alias and admin accounts".
- SRC-81#L15 (question): asks only about the unconfirmed delete sent when *opening the dialog "Xóa tài khoản cũ"* to fetch warning text (SPEC-6/R-21).
- SRC-81#L19 (answer): "Yes, skip it" - supports skipping audit for that dialog-open call only. It says nothing about unconfirmed calls refused for other reasons, or unconfirmed calls not originating from the dialog.

## Findings

| Item | Path:line | Type | Finding | Refuting scenario | Question for owner | Resolution |
|---|---|---|---|---|---|---|
| R-23 | specs/spec/SPEC-2-quan-ly-alias-hub-va-cap-phat-tren-google.rev.md:135 | 4 Hidden decision | The exception is keyed on "chưa kèm xác nhận", so it silently decides that an unconfirmed call refused for *other* reasons (actor not admin, job not finished, account not the converted one) also leaves no audit; SRC-81#L15 asked only about the dialog's intentional refusal. | A non-admin session (or an admin against a job still running) sends the unconfirmed delete; it is refused for permission/state, and under R-23 as written no audit record exists, contrary to SRC-1#L102 "every ... security-relevant action leaves an audit record". | Should the no-audit exception apply only when the unconfirmed call would otherwise be allowed (actor is admin, job finished, target is the renamed old account), and every other refusal still produce a "từ chối" audit record? | |
| R-23 | :135 | 1 Unsupported (more than source) | Rule exempts every unconfirmed delete-old-account request, but the server cannot know the request came from the UI dialog; SRC-81#L19 approved skipping only the dialog's call (inference: server-side the two are indistinguishable). | A script repeatedly calls the delete API without confirmation to probe accounts; none of these calls are audited. | Is it acceptable that any unconfirmed call (not only from the dialog) is unaudited, or should the exemption be limited (e.g. a distinct read-only "lấy chữ cảnh báo" request that is not a delete attempt)? | |
| R-23 | :135 | 7 Layer leak | "giao diện gửi để lấy chữ cảnh báo cho hộp thoại" describes a SPEC-6 UI mechanism inside a SPEC-2 business rule; the server behaviour should be stated without reference to the dialog. | SPEC-6/R-21 changes to fetch warning text another way; R-23's exception text becomes meaningless but still exempts unconfirmed calls. | May the exception be phrased as a server condition only (e.g. "lời xóa tài khoản cũ chưa kèm xác nhận cảnh báo file, của admin, khi job đã xong") with the UI purpose moved to SPEC-6? | |
| R-23 | :135 vs SRC-1#L102, #L327 | 3 Contradiction (owner-resolved, flag only) | SRC-1 requires "every administrative ... action" to be audited; the exception departs from it. SRC-81 is a later owner answer, so this is acceptable only if SRC-81 is approved (it is status draft). | Auditor checks compliance with SRC-1 OPS-029 and finds an admin delete attempt with no record. | Will you approve SRC-81 (currently draft) as the owner override of SRC-1#L102 for this case? | |
| AC (R-23) | :263, :321, :363, :368 | 6 Weak AC | No AC tests the new exception or its boundaries: AC-04, AC-62, AC-90, AC-95 cover other actions; none checks unconfirmed delete-old-account = 0 records, confirmed delete = exactly 1 record, or confirmed-but-refused (409 not safe, SPEC-6 AC-92) = 1 "từ chối" record. SPEC-6 AC-91 asserts call counts, not audit. | Implementation that skips audit for *all* delete-old-account calls (confirmed included) passes every current AC. | Add ACs: (a) unconfirmed call by admin after job done -> 0 audit records; (b) confirmed call returning success -> exactly 1 record with result success; (c) confirmed call refused CONVERT_OLD_ACCOUNT_NOT_SAFE -> 1 record "từ chối"; (d) unconfirmed call by non-admin or with job not done -> audited or not, per answer to finding 1? | |
| R-23 | :135 | 5 Ambiguity | "xóa tài khoản" in the enumerated list vs "xóa tài khoản cũ sau chuyển đổi": the list names alias-account delete and "chuyển đổi hộp thư", but not explicitly the old-account delete step, so whether the confirmed old-account delete is its own audited action (vs part of conversion) is unclear. | Implementation logs one record for the whole conversion job and none for the later old-account delete; R-23 does not clearly forbid it. | Is the confirmed "xóa tài khoản cũ" a separate admin action that gets its own audit record? | |

## Top 3

1. Finding 1 (Hidden decision): exception covers unconfirmed calls refused for permission/state reasons, unsupported by SRC-81 and weakening the security audit.
2. Finding 5 (Weak AC): no AC tests the exception, the confirmed delete, or the confirmed-but-refused delete; a blanket no-audit implementation passes.
3. Finding 2 (Unsupported scope): the server cannot tell the dialog's call from any other unconfirmed call, so the exemption is wider than the owner approved.

## Giải quyết

| Finding | Cách giải quyết |
| --- | --- |
| 1 | R-23 thu hẹp: chỉ lời của admin bị từ chối chỉ vì thiếu xác nhận (mọi điều kiện khác đạt); từ chối vì lý do khác vẫn audit (AC-172) |
| 2 | Chấp nhận: sau khi thu hẹp, lời chưa xác nhận không làm gì và không lộ gì hơn; đúng câu hỏi của SRC-81#L15 |
| 3 | R-23 nay nêu điều kiện phía server, bỏ phần cơ chế hộp thoại |
| 4 | Owner duyệt SRC-81 cùng revision |
| 5 | Thêm AC-170, AC-171, AC-172 |
| 6 | "xóa tài khoản" đã có trong danh sách R-23; AC-171 chốt đúng một bản ghi |
