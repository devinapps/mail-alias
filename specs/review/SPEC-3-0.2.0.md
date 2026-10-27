---
review_of: SPEC-3
version: 0.2.0
reviewed_hash: sha256:fe6ec7ddecb3c29d4adc579d
---

# Review SPEC-3 0.2.0 (Mail), re-review after SRC-8

- Reviewer: independent read-only subagent (fresh context), plus a mechanical diff check by the orchestrating agent
- Date: 2026-10-27
- Artifact: specs/spec/SPEC-3-mail.rev.md (0.2.0, draft, depth full, risk high, revises 0.1.0)
- Files read: specs/spec/SPEC-3-mail.rev.md (all); specs/spec/SPEC-3-mail.md (diff); specs/brief/BRIEF-1-alias-mail-app.md (C-12..C-22, C-86..C-88, G-05/06); SRC-1 cited lines (L124-L147, L258, L261-L268, L315, L326, L338, L359, L391-L401); SRC-4; SRC-7 Q16-Q21; SRC-8 L46-L80; reference/spec-logic.md
- Not checked against source: SRC-1 L130-L132, L142-L143 (R-12 Bcc wording, R-13 base rows, R-23)

Types: 1 Unsupported · 2 Missing path · 3 Contradiction · 4 Hidden decision · 5 Ambiguity · 6 Weak AC · 7 Layer leak. Line numbers refer to specs/spec/SPEC-3-mail.rev.md.

## Script-edit integrity (diff against approved 0.1.0)

| Check | Result |
| --- | --- |
| Column count of every table row | OK. Only DF-02 (:46) and DF-03 (:47) differ when counted naively, because they contain escaped `\|`. They are well-formed. |
| Every code in 0.1.0 still present | OK: no T/DF/S/X/R/P/N/ASM code was lost |
| Duplicate codes, empty cells, stray escapes or `$` | None |
| Changed P-06 cell (R-20 -> R-04), S-01 label (inbox -> active), X-06/X-07 event text | Intentional detail edits, consistent with R-17/R-18 |
| Change log :408 | Stale: says "85 acceptance criteria" and SRC-7 only. The file has 118 ACs and cites SRC-8. Likely the script appended AC-86..AC-118 without updating the log |
| Superseded ACs left in place | AC-45/AC-109, AC-61/AC-118, AC-63/AC-103 overlap. Appended ACs did not replace the older ones |

No broken rows or lost text were found.

## Findings

| # | Item | Line | Type | Blocking | Finding | Refutation scenario | Resolution / question for owner |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | R-12 vs R-01, AC-72 | :102, :91, :125-130, :331 | 3 | Yes | R-12 puts a Bcc copy for a same-hub alias into that alias's Inbox. R-01 does not cover ownership through Bcc. | A sends To X, Bcc B on the same hub. Under R-01, B does not own the message, so AC-72 cannot pass. | Is Bcc an exception to R-01? Which record proves B owns the message? |
| 2 | R-05 vs R-26 and the state grid | :95, :116, :84, :81 | 3/2 | Yes | Delete and Not spam apply to the whole conversation, but a conversation can mix imported, active and spam messages, which the grid refuses. | Imported message plus a new reply in Inbox, and the alias deletes from Inbox. Behaviour is undefined. | Partial action, or refuse the whole action? |
| 3 | R-31 | :121, :47, :48 | 2/1 | Yes | Migrated trash/spam has no view_before_trash or entered_view_at. SRC-4#L24 does not speak about mail state, so R-31 rests only on ASM-01. | A message labelled TRASH at switchover: Restore has no target view and the 30-day clock has no start. | Default original view? Does the clock start at switchover? Confirm R-31 as a requirement. |
| 4 | R-10 Retry dedup, AC-70 | :100, :329 | 1 | Yes | Deduplicating a Retry after a lost response has no source (SRC-1#L128 covers double-click only). | AC-70 forces an idempotency design nobody chose, and the window is undefined. | Deduplicate? What window and what key? |
| 5 | R-17 TRASH label on restore | :107 | 2 | Yes | The rule says when TRASH is set but not when it is removed. | A and B delete, A restores, and Gmail purges at day 30. | Remove TRASH on any restore or Undo? |
| 6 | AC-102 | :361 | 6 | No | Measures B's 30 days from A's Not spam instead of B's Spam entry (DF-04). | A wrong clock still passes. | Fix to t+30d from B's entry. |
| 7 | X-03 | :69, :96 | 5 | Yes | Late SPAM labelling conflicts with R-06 (the label is not the per-alias source), and its scope across aliases is undefined. | Google labels an old shared message as spam. Which aliases does it affect? | Arrival-only, or also later? Which aliases? |
| 8 | R-26 star state, AC-54 | :116, :313 | 2 | No | Stars cannot be observed in the app. | AC-54 is untestable by the user. | Do aliases see stars? |
| 9 | R-27 cutover | :117 | 1/2 | Yes | Drops the "wait until address no longer resolves" step from SRC-1#L124. Mail arriving between copy and rename is lost (inference). | A mail arrives after the copy and before the rename, and is never copied. | Add the wait step and a catch-up copy? |
| 10 | R-32 return | :122, :340 | 2/5 | Yes | Sent and Imported, the case where the old account was deleted, and the dedup key are all undefined. | Sent mail is lost, and a message without Message-ID is copied twice. | Scope of the copy and the dedup key? |
| 11 | P-08/P-09 actor | :176-177 | 1 | No | SRC-1#L146 names the Workspace admin, but the SPEC uses A-02. P-08 cites R-26 for the return copy instead of R-32. | An app admin without Workspace rights cannot perform the action. | Which actor? |
| 12 | Scope C-87 | :26, :119 | 2 | Yes | Claims the mail part of C-87 (admin access leaves a trace the alias can see), but no rule or AC implements it. | Admin reads mail and no trace appears. | Cover it in SPEC-1, or drop it from scope? |
| 13 | R-29 masking | :119, :376 | 5 | No | Masking is defined by example only. | "a@x" is fully exposed. | Exact masking rule? |
| 14 | R-07 24h boundary, row time | :97, :323, :352 | 2/5 | No | Exactly 24h00m is not tested. Which message's time the row shows is undefined. | | Confirm both. |
| 15 | R-13 Reply-To = alias | :103, :141-146 | 2 | No | Table row 2 can end up empty. | | Leave To blank, or use From? |
| 16 | R-25 empty search | :115, :339 | 5 | No | Result undefined. | | All mail or none? |
| 17 | R-19/DF-06 quota | :109, :50 | 5 | No | Unclear whether staged download copies count toward 50 MB. | | Do they count? |
| 18 | F-01 step 5 | :187 | 2 | No | List errors cite R-09, which only covers conversations. | | Add a rule or AC? |
| 19 | Concurrency | :107, :117 | 2 | No | No AC for concurrent deletes or parallel ImportRuns (inference). | | Refuse a parallel import? |
| 20 | AC-57 | :316 | 6 | No | No negative MX case. | | Add one. |
| 21 | Duplicate ACs | :304/:368, :320/:377, :322/:362 | 6 | No | Overlapping ACs left in place by the edit script. | | Remove AC-45, AC-61, AC-63? |
| 22 | ASM-01 | :393 | 7 | No | Cites code from the old repo. | | Move to an SRC or spike. |
| 23 | Change log | :408 | 3 | No | Says 85 ACs but the file has 118, and SRC-8 is not mentioned. | | Update. |

## Top three

1. #1: Bcc to a same-hub alias contradicts R-01 (core isolation rule).
2. #2: per-conversation actions on mixed states are undefined (R-05 vs R-26).
3. #3, #9, #10: migration and cutover gaps (R-31, R-27, R-32) threaten BRIEF C-20's "no loss, no duplicates".

## Resolution

Open. The SPEC was not edited in this pass. Findings go to the owner and skyline-guard:clarify.
