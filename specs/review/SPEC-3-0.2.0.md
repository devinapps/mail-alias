---
review_of: SPEC-3
version: 0.2.0
reviewed_hash: sha256:16b3e04492b109e6c18bc584
---

# Review of SPEC-3 0.2.0 (Mail), round 5, after SRC-12

- Reviewer: independent read-only subagent (skyline-guard:review), fresh context
- Date: 2026-10-27
- Artifact: specs/spec/SPEC-3-mail.rev.md (0.2.0, risk high)
- Files read: SPEC-3-mail.rev.md (all, 436 lines); BRIEF-1 (C-12..C-22, C-86..C-88, G-05, NG-03, ASM); SRC-1 L124-L147, L258-L270, L359, L391-L401; SRC-4 L20-L24; SRC-7 L30-L45; SRC-8 L45-L80; SRC-10, SRC-11, SRC-12 (all); previous report (round 4).
- Note: SRC-10/11/12 being draft is a known process item, not a finding.

**Against the previous round:** F1 (R-31/AC-121 30-day window for migrated mail) resolved by SRC-12#L35: old mail goes to Imported, labels removed, no 30-day window; R-31, R-26, DF-04, AC-84, AC-121, AC-134 match the source. F3 (X-05 not removing SPAM) resolved by SRC-12#L36; R-17, AC-132, AC-133 match. F4 (label after Restore to Spam) answered by AC-133. F2 (SRC-10/11/12 draft) is the known process item.

| Item | path:line | Type | Blocking | Finding | Refuting scenario | Question for owner |
| --- | --- | --- | --- | --- | --- | --- |
| G1 R-32 "giữ nhãn", AC-127 | specs/spec/SPEC-3-mail.rev.md:124, :262, :398 | 3 Contradiction | Yes | R-06 (:98) says Gmail UNREAD/SPAM/TRASH labels are not the source of per-alias state; after SRC-12 they diverge further (TRASH only when all owners deleted, SPAM removed on delete from Spam, Imported mail has no labels), yet R-32 copies "keeping labels". AC-127 only tests a single-owner case. | m1 owned by lan@ and B on the same hub; lan@ deleted it, B did not, so m1 has no TRASH (AC-100); on return to the real mailbox m1 lands in Inbox, not Trash. Same for lan@'s Spam mail after B chose Not spam. | Is the return copy built from the alias's own state in the app (view, read) or from current Gmail labels? Where does Imported mail go in the real mailbox? |
| G2 R-06 "spam only decided on arrival" | :98, :79, :230 | 5 Ambiguity | No (answer before DSN) | "Arrival" has no checkable moment, so it is unclear which SPAM is "on arrival" vs "later". SRC-10#L38 and SRC-11#L32 only say "after the mail is in Inbox". | (inference) Google applies SPAM seconds after the app first sees the mail; app removes it and real spam stays in Inbox. No AC tests this boundary (AC-88, AC-122 test only clear ends). | Is arrival Gmail's receipt time (internalDate) or first time the app sees it? Any wait before the view is fixed? |
| G3 X-08 + DF-04 restart Spam 30 days | :48, :69, :110 | 4 Hidden decision | No | DF-04 counts 30 days from entering the current view; delete from Spam removes SPAM; Restore returns to Spam (X-08) without SPAM, so the Spam clock restarts with no source deciding this. | Spam arrives at t; alias deletes and Restores at t+29 days, repeatedly; mail stays in Spam indefinitely, against "spam auto-deleted after 30 days" (R-18, SRC-1#L137). | Does Restore to Spam keep the original Spam entry time or restart? |
| G4 Undo / Restore at conversation level | :97, :109, :224 | 2 Missing path | No | R-05 deletes per view, so a conversation can have messages deleted at different times; no rule says which messages Undo or Restore applies to. | Delete H from Sent at t, from Inbox at t+1h, then Undo: does the earlier Sent message come back? No AC. | Undo returns only messages of that delete? Restore returns all the alias's messages of H in Trash? |
| G5 X-09 / S-01 | :74, :59, :118 | 3 Contradiction (model) | No | X-09 starts at S-01 (active) though imported mail is never active first; its event names only "old spam or trash" while R-26 and AC-115 also route archived mail to Imported via X-09. | Archived old mail must pass through active per the grid; event name does not cover it. | Make imported an initial state with event "ImportRun files old spam, trash or archived mail"? |
| G6 R-31 UNREAD for sending alias | :123, :98, :352 | 5 Ambiguity | No | R-31 maps UNREAD to unread for every owner; R-06 says the sending alias sees its own mail as read. | A sends to B on the same hub (SENT+INBOX) with UNREAD; after migration it is unread in A's Sent, against R-08 "Sent never shows unread". | Is UNREAD ignored for the alias that sent (SENT label)? |
| G7 P-08 return direction | :185, :330, :349 | 6 Weak AC / 2 Missing path | No | P-08 Admin cell cites R-26 only, not R-32; AC-60 only tests an alias barred from import, not from return. | An alias session calls the return API directly; no AC proves refusal. | Add R-32 to P-08 and an AC for an alias calling return? |
| G8 Grid: later SPAM on imported | :86 | 6 Weak AC | No | Cell "imported / Google applies SPAM -> remove, still imported" has no AC; AC-122 covers active and trash only. | App does not remove SPAM on Imported mail; Gmail deletes it after 30 days, against R-26 "not cleaned". | Add an AC for this cell? |
| G9 R-07 24-hour boundary | :99, :332, :361 | 6 Weak AC | No | Unclear whether exactly 24:00:00 is "within 24 hours"; AC-64 tests 23h59m, AC-93 29h, none exactly 24h. | Mail exactly 24h old may show "24 giờ trước" or a date. | What is shown at exactly 24h 0m? |
| G10 Carried from round 4 (F6, F7, F9-F14) | :124/:266, :401, :165-170, :102, :104, :119, :418, :75/:256 | mixed | No | Lines unchanged since the previous round; F9 (does a purged owner count as "in trash" in table R-17) weighs more now. | See round 4 F6, F7, F9-F14. | Keep the previous questions. |

Notes (not findings): R-17 repeats "Spam của alias sở hữu khác lấy từ trạng thái riêng trong app" twice (:109). AC-132 to AC-134 sit before AC-122 (:390-392). The 131 AC count in the change log is correct (AC-01..AC-134 minus AC-45, AC-61, AC-63).

**Verdict: not ready for owner approval** (one blocking finding, G1; once the owner answers G1 and R-32 is fixed with a multi-owner AC it can be approved; the rest are non-blocking).

## Top three

1. G1: R-32 copies Gmail labels although after SRC-12 they no longer reflect per-alias state; on return, an alias's Trash or Spam mail can land in Inbox; AC-127 only tests a single owner.
2. G2: no checkable moment for "spam decided on arrival"; late SPAM can let real spam stay in Inbox.
3. G3: delete then Restore to Spam restarts the 30-day clock with SPAM removed, so spam can stay indefinitely; unsourced decision against R-18's 30-day notice.

## Resolution

Not resolved in this round; presented to the owner. The artifact was not edited after this review.
