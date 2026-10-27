---
review_of: SPEC-2
version: 0.2.0
reviewed_hash: sha256:f2109a3d8becd9b39a6149dc
---

# Review SPEC-2 0.2.0

- Reviewer: fresh subagent (general-purpose, read-only, no chat context), dispatched by skyline-guard:review
- Date: 2026-10-27
- Artifact: specs/spec/SPEC-2-quan-ly-alias-hub-va-cap-phat-tren-google.rev.md (0.2.0, depth full, risk high)
- Verdict: **changes required**. There are 5 blocking findings and 23 non-blocking findings. The SPEC was not edited. Findings go back to the owner via skyline-guard:clarify/change.

## Files read
- specs/spec/SPEC-2-quan-ly-alias-hub-va-cap-phat-tren-google.rev.md (all 394 lines)
- specs/brief/BRIEF-1-alias-mail-app.md (C-04..C-11, C-88, K-05, K-06, A-01, A-02, G-06)
- specs/src/SRC-1-alias-mail-app-product-requirements-v2-google-sh.md (cited lines)
- specs/src/SRC-4, SRC-7, SRC-8, SRC-9 owner-answers
- skyline-guard reference/spec-logic.md §6

## Findings
| # | Item | Line | Type | Blocking | Finding | Refuting scenario | Question for owner / resolution |
|---|---|---|---|---|---|---|---|
| 1 | R-15 / R-17 / P-15 | 120, 122, 197 | 3 Contradiction | Yes | R-15 puts the linked mailbox in the environment config (SRC-8#L41). R-17 and P-15 have another admin set it in the UI (SRC-8#L42). | A linked mailbox set in the UI is not in the env allowlist, so R-15 refuses impersonation and the notification send fails. AC-111 and AC-113 cannot both pass. | Where is the linked mailbox set: UI with an allowlist read from app data, env config only, or both? |
| 2 | R-17 / AC-112 | 122, 360 | 2 Missing path | Yes | An admin cannot set their own linked mailbox, and at launch there is only one admin (SRC-4#L33; inference). | With a single admin, nobody can set the linked mailbox, so every notification is refused and C-08 is unusable. | With one admin, who sets it: ops via config, self-service, or require a second admin? |
| 3 | R-19 / F-06 | 124, 242-243 | 2 Missing path | Yes | There is no failure path when the address was removed from the old hub but adding it to the target hub fails within 10 minutes (R-06). | No hub holds the address, mail bounces, and the alias still shows enabled on hub-1. No AC covers this. | On failure, roll the address back to the old hub, or move the alias to a dedicated failed state? |
| 4 | R-22 / X-17 / AC-120 | 69-71, 127, 368 | 3 Contradiction | Yes | R-22 and AC-120 migrate aliases straight into clean-up pending (S-04), but no transition enters S-04 except deletion. It is also unspecified whether the migrated_disabled flag survives a resend under R-04 or whether X-01 makes the alias enabled. | A disabled alias that is resent after failing the ready check can become enabled unintentionally. | Add a migration transition into S-04? Is migrated_disabled kept? Who triggers the ready check after migration? |
| 5 | R-10 / R-08 | 113, 115, 152-158 | 2 Missing path | Yes | Nothing guards against two disable/delete requests running concurrently. The R-08 table has no row for "last enabled admin" or for "in progress". | Admins A and B disable each other at the same time, and no admin is left. | Must these operations be serialized? Add the missing rows to R-08? |
| 6 | R-02 table | 107, 131-139 | 3 Contradiction | No | R-02 says all input errors are reported together, but the table returns a single error per row. | A request with both a bad address and a 101-character name gets one error, while AC-97 expects all of them. | Rewrite the table as independent conditions. |
| 7 | R-02 | 107, 131 | 2 Missing path | No | Creating an admin login with a hub attached is unspecified. | The request `{admin:true, hub:hub-1}` has undefined behaviour. | Reject the request, or ignore the hub? |
| 8 | R-03 / AC-91 | 108, 339 | 6 Weak AC + 1 Unsupported | No | The propagation delay in SRC-1#L379/L382 is ignored, and AC-91 has no expected outcome. | Recreating an alias right after deleting it is refused with "is a group". | Retry within 10 minutes, or reject with "try later"? |
| 9 | R-06 / AC-63/64 | 111, 311-312 | 1 + 6 | No | The rule makes exactly 10:00 inclusive, but the source has no such boundary and no AC tests 10:00. | Code using `< 600s` passes every AC. | Confirm ≤ 10:00 and add an AC. |
| 10 | R-04 | 109 | 2 Missing path | No | The "in progress" lock has no release or expiry, including after a crash (inference). | After a restart the alias is stuck "in progress" forever. | Lock TTL or release rule? |
| 11 | R-12 / T-03 | 34, 117 | 2 Missing path | No | Capacity reads Google, which lags by minutes (TC-06; inference). | A hub that should hold 30 reaches 31. | Count recently created aliases from app data? |
| 12 | R-19 / R-21 | 124, 126 | 2 Missing path | No | Capacity is not rechecked at apply time after the preview. A target hub that is disabled, or the same as the source, is not handled. | A concurrent create pushes the target hub over capacity. | Recheck capacity per alias at apply? Reject disabled or same-hub targets? |
| 13 | N-02 / AC-77/80 | 325, 328, 375 | 5 + 3 | No | "About 1 s" has no threshold, while the ACs allow up to 3 minutes. | A 9-minute outage passes every AC. | Set a threshold, for example p95 ≤ 5s. |
| 14 | R-18 | 123 | 1 + 2 | No | The capacity check in R-18 has no source. "Copy before switching the address" (SRC-1#L356) is missing. There is no timeout or state for an account mid-conversion. | A conversion stuck waiting for the alias that Google adds automatically never finishes. | Does the 10-minute limit apply? What state is the account in? Which SPEC owns the copy step? |
| 15 | R-03 vs R-18 | 108, 123 | 5 Ambiguity | No | R-03 names one "only" exception, but conversion still collides with the real user. | "em.vo@" is refused as a real Workspace user. | Does conversion skip R-03, or order the steps? |
| 16 | R-13 / X-16 | 84, 118 | 5 Ambiguity | No | "Hub still has aliases" does not say which states count. | It is unclear whether a hub with only clean-up-pending aliases can be disabled. | Which states count? |
| 17 | R-13 | 99, 118 | 2 Missing path | No | An enabled hub that loses impersonation stays in the hub picker. | Every provisioning step fails on that hub. | Exclude it from the picker, auto-disable it, or leave it to SPEC-4/R-06? |
| 18 | R-14 / AC-110 | 119, 358 | 5 + 6 | No | No timezone is given for "company time". A missed run is not handled. Re-alerting on discrepancies already marked seen is unspecified. | A server on UTC runs at the wrong hour and no AC catches it. | Asia/Ho_Chi_Minh? Catch up missed runs? Re-alert seen discrepancies? |
| 19 | R-14 | 119 | 4 Hidden decision | No | Acknowledging an "app has it, Google does not" discrepancy hides a dead alias. | The alias silently stops receiving mail. | Move it back to setup incomplete? |
| 20 | R-16 / P-06 | 121, 188 | 5 + 6 | No | The Workspace admin actor is missing from the permission matrix. Three of the five error kinds have no AC, and neither does the daily run. | "API not enabled" can be collapsed into a generic message without any AC failing. | Add the actor and the per-error ACs. |
| 21 | R-22 / R-21 / P | 127, 181-197 | 5 Ambiguity | No | "Ops" is not an actor, and there is no P row for migration or for deleting an admin login. | Nobody can test who is allowed to run migration. | Ops = A-02 or a new actor? Add the P rows? |
| 22 | R-07 / R-19 | 112, 124 | 5 Ambiguity | No | Whether an alias can log in during a hub move is unspecified. | The alias logs in again mid-move. | Allow it (read-only) or refuse? |
| 23 | R-23 | 128 | 5 Ambiguity | No | "Exactly one audit record" is ambiguous for bulk operations, and there is no audit AC for move, retire or convert. | Both implementations pass every AC. | One record per item or per command? |
| 24 | R-17 | 122 | 6 Weak AC | No | Case-insensitive de-duplication has no AC. Resending to an alias that was disabled in the meantime is unspecified. | A disabled alias receives the resent mail. | Recompute the recipient list on resend? |
| 25 | R-20 | 125, 306 | 6 Weak AC | No | There is no AC for skipping admin logins or for the dry run. The 10-minute probe limit is an inference. | The upgrade touches an admin login undetected. | Add ACs and confirm the limit. |
| 26 | Change log | 377-380, 394 | 3 Contradiction | No | The change log says "10 open questions", but there are no markers left. | A reader cannot tell whether they were resolved. | Fix the change log line. |
| 27 | AC-15 | 263 | 7 Layer leak | No | Display isolation belongs to SPEC-3. | AC-15 fails because of a SPEC-3 bug. | Move it to SPEC-3. |
| 28 | X-02 | 72 | 5 Ambiguity | No | Admin login creation is drawn from S-01, and no transition deletes an admin login. | The table misreads as admins passing through setup incomplete. | Give admin logins their own lifecycle? |

## Top 3
1. #1: the R-15 vs R-17 conflict over where the linked mailbox is set. It comes from SRC-8#L41 vs L42 (verified by the dispatcher).
2. #2 and #5: notifications are impossible with a single admin, and concurrent disables can leave zero admins.
3. #3 and #4: a hub move has no failure path, so an address can end up held by no hub, and migration into S-04 has no transition.

## Resolution
None yet. The SPEC was not edited in this pass, and every finding is pending an owner decision.
