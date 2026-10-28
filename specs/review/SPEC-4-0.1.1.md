---
review_of: SPEC-4
version: 0.1.1
reviewed_hash: sha256:ba96e8be3bc03bdd8b515de2
---

# Review SPEC-4 0.1.1 (independent re-review after SRC-19)

- Reviewer: fresh read-only subagent (general-purpose), no conversation history, did not read earlier reports in specs/review/
- Date: 2026-10-27
- Verdict: NOT READY (2 BLOCKING, 12 NON-BLOCKING)
- Scope: items changed by `skyline diff SPEC-4`: R-09, new R-24, DF-11, AC-140..AC-150, change log. Unchanged items (R-11, R-12, T-01, T-07, N-06, N-12) read only for consistency.
- Files read: specs/spec/SPEC-4-nen-tang-va-van-hanh.rev.md (full, plus diff); specs/brief/BRIEF-1-alias-mail-app.md (G-05, C-76..C-85, K-05, K-37); specs/src/SRC-1 L330-336, L350-356, L364-370; SRC-15 L37; SRC-17 L23, L28; SRC-18 L23, L24, L27; SRC-19 L17-L23 (whole file); SRC-6 L20-L21 (provenance of T-07); reference/spec-logic.md. For context only: DSN-1 RZ-100 and DEC-19 (not under review).
- Note: SRC-5 and SRC-14..SRC-19 being draft is a known process item, not a finding.
- Consistency: no outright contradiction found among R-24 and R-09, R-11, N-06, N-12, T-07.
- Arithmetic: AC-140/141/149 (10:09:00), AC-143, AC-150 (no alert before 10:09:00), AC-144 (end deadline 12:40:00, 2 reminders under every plausible anchor), AC-146 (12:45:00), AC-147 all check out. Only AC-148 is not determinate (F1).

## Source support (changed items)

- R-09 "một máy chủ mỗi môi trường": SRC-17:23 option (a) "một EC2 đủ cho tải hiện tại ... cảnh báo khi CPU hay bộ nhớ vượt 70 %"; SRC-17:28 accepts as proposed; SRC-15:37 gives intent. Positive part supported; the negative "không tự co giãn" is stronger than the source (F8).
- R-24: 1-minute sampling, 5 consecutive samples, missing sample breaks chain (SRC-19:18); start alert within 5 minutes (SRC-19:17, start only); end after 5 consecutive not above 70 % (SRC-19:19); two independent chains, hourly reminder, title names metric and environment (SRC-19:20); production and staging (SRC-19:21, but its premise about the staging mailbox is not backed, F4). SRC-1:353 and SRC-18:24 are cited but support nothing in R-24 (F3).
- DF-11 supported by SRC-19:20.

## Findings

| # | Item | Location | Category | Finding | Refuting scenario | Question for owner | Mark |
|---|------|----------|----------|---------|-------------------|--------------------|------|
| F1 | AC-148 | rev.md:356 | 6 Weak AC / 5 Ambiguity | The Then ("sau 10:34:00 chỉ chuỗi CPU kết thúc") depends on CPU values between 10:05 and 10:29, which the AC does not give; "vẫn đo 71 %" is stated only for memory. | Tester holds CPU at 65 % for 10:05-10:29: the CPU chain legitimately ends about 10:09 and the 60 % at 10:30-10:34 yields nothing; a correct implementation fails the AC as written. | Editorial: state CPU stays above 70 % from 10:05 to 10:29 (or state the end-alert deadline). | BLOCKING |
| F2 | AC-144, AC-146 vs R-24 | rev.md:352, 354 vs 128 | 1 Unsupported (AC stronger than rule) / 3 Contradiction | R-24 gives a 5-minute ceiling only for the start alert; AC-144 and AC-146 assert end-alert deadlines (12:40:00, 12:45:00) that the rule does not state. SRC-19:17 ("gửi trong tối đa 5 phút sau khi đủ điều kiện") could be read generically, but R-24 narrowed it. | Implementation sends the end alert 7 minutes after the 5th not-above sample: R-24 passes it, AC-146 fails it. | Does the 5-minute ceiling also bind the end alert, and reminders with what tolerance? If yes state it in R-24; if no remove the deadlines from the ACs. | BLOCKING |
| F3 | R-24, R-09 | rev.md:128, 113 | 7 Layer leak (change history in a rule) / 1 Unsupported citations | R-24 ends with "thay câu ... của bản 0.1.1 (SRC-18#L23)" and R-09 with "(SRC-17#L23 thay phần 'tự co giãn' ...)": change history, not rule statements; after approval they dangle. R-24 cites SRC-1:353 (hub/account incidents, which R-24 excludes) and SRC-18:24, neither supports a statement in R-24. | After approval a reader cannot tell which text "bản 0.1.1" means. | Move both notes to the change log and trim citations? | NON-BLOCKING |
| F4 | R-24 staging mailbox | rev.md:128, 357 | 1 Unsupported / 6 Weak AC | "hộp thư vận hành của staging (SRC-19#L21, SRC-1#L366)": SRC-1:366 lists a test hub mailbox, not an ops mailbox; T-01 (rev.md:32) says "hộp thư hub riêng"; T-07 (rev.md:38) "cài đặt theo môi trường" is the nearest support (inference). AC-149 says only "hộp thư vận hành (T-07) nhận". | Both environments point at one ops mailbox; a staging alert reaches production ops and "mailbox of staging" is unprovable. | Must staging and production have distinct ops mailboxes or only a per-environment setting? | NON-BLOCKING |
| F5 | R-24 structure | rev.md:128 | 6 / 5 | One row carries about ten statements; spec-logic section 3 asks for a state/decision grid (chain idle/open x sample above/not above/missing). Headline "nhận cảnh báo khi một chỉ số trên 70 %" reads as one-sample alerting until later clauses correct it. Grid would expose one undefined cell: open + missing sample (F6). No flow row for R-24 in section 7. | - | Add a small state/decision table? | NON-BLOCKING |
| F6 | R-24 missing sample and sampler outage | rev.md:128 (AC-150 rev.md:358) | 2 Missing path | Missing sample breaks the start chain (accepted); effect on the end count undefined; long run of no samples undefined (chain stays open? reminders continue? any alert that measurement stopped?). | Host saturated at 95 %, sampler dies, start chain never completes, no alert; R-10 monitor fires only when the app stops responding. Or chain open, server replaced, hourly mails continue with no data. | Should a long run of missing samples raise its own alert or close the chain? | NON-BLOCKING (owner-deferred, heaviest) |
| F7 | R-24 chain state across restart | rev.md:128 with 113 | 2 Missing path (inference) | One server per environment (R-09): each release restarts the only machine; R-24 does not say whether an open chain and counts survive restart/replacement. | Chain open, release restarts host at 11:00, CPU still 71 %: a second start mail is sent, or the end mail is lost. | Must an open chain and its counts persist across restart? | NON-BLOCKING |
| F8 | R-09 negative requirement | rev.md:113, 238 | 1 Unsupported / 4 Hidden decision | SRC-17:23 says one EC2 is enough; R-09 turns it into a prohibition "không tự co giãn" that no AC tests (AC-26 passes with two servers); AC-26 keeps "không có chỉnh năng lực bằng tay" though R-09 dropped it; staging load test proves production capacity only if sizes match (inference). | Autoscaling group in production passes every AC. | Is "no autoscaling" a requirement or a decision of this release? Must staging match production capacity? | NON-BLOCKING |
| F9 | R-09 single server vs N-05/R-02/R-10 | rev.md:113, 114, 369 | 2 Missing path (inference) | Every release restart is downtime on a single server; N-05 (99.5 %) excludes only announced maintenance outside 08:00-18:00 working days. | Release at 10:00 on a working day restarts the host for 2 minutes against a ~216-minute monthly budget. | Do releases count against N-05 and follow the maintenance window? | NON-BLOCKING |
| F10 | R-24 at staging during load test | rev.md:128, 238 | 2 Missing path (inference) | AC-26 loads staging with 180 aliases; if CPU stays above 70 % for 5 minutes R-24 alerts ops. | - | Expected, or exempt the load test? | NON-BLOCKING |
| F11 | R-24 alert kind not observable | rev.md:128, 352 | 6 Weak AC / 2 Missing path | Required title names only metric and environment; start, reminder and end mails look alike, distinguished only by order. R-11/AC-101 share the gap. | Operator sees "CPU production" twice and cannot tell reminder from end; "exactly one end alert" unprovable. | Must each mail state its kind (bắt đầu / nhắc lại / hết)? Exact subject format can stay deferred. | NON-BLOCKING |
| F12 | AC boundary coverage, Covers | rev.md:348-358 | 6 Weak AC | No AC fails an alert at 10:09:01; none mixes 70 % and 71 % inside one chain; none covers reminder spacing from the start alert or a failed send; AC-140/141 omit N-06 from Covers though R-24 says "theo N-06"; AC-143 and AC-150 near-duplicates. | - | Add these ACs or accept the gaps? | NON-BLOCKING |
| F13 | Glossary | rev.md:32, 128 | 5 Ambiguity | "máy chủ", "CPU", "bộ nhớ" undefined; Linux used memory including file cache can sit above 70 % on a healthy host and hold a chain open. | - | Define the three terms (overlaps host vs container). | NON-BLOCKING |
| F14 | Change log, front matter | rev.md:17, 401-403 | 5 Ambiguity | Rows 1-2 of the 0.1.1 log describe superseded states (R-09 carrying the alert, "liên tục 5 phút"); row 3 says "AC-26 giữ nguyên" while the diff shows AC-26 changed and row 2 says it was clarified; revision_reason names "EC2" (technology). | - | Collapse the three rows into one accurate 0.1.1 entry? | NON-BLOCKING |

## Owner-deferred items: judgement

All NON-BLOCKING; leaving them out neither makes R-24 untestable nor unsafe.

1. Measurement resolution/rounding: rule is testable with injected values (AC-140 71 %, AC-142 exactly 70 %). Real hosts report fractions, so "đúng 70 %" gets meaning only once a resolution is set; decide in a later revision or DSN.
2. Instantaneous vs minute average: changes how often chains break, not testability or safety. SRC-1:333 says traffic is "low and bursty", so decide before DSN.
3. Missing sample effect on end count: start side decided (SRC-19:18, AC-150); one grid cell open; worst case is a stale chain or extra reminders, not a missed alert. Weightiest of the six (F6); answer in the next revision.
4. Host vs container: definition detail for the DSN (F13); memory-definition risk is false alarms, not unsafe.
5. Anchor of the hourly reminder: AC-144 count of 2 reminders holds for every plausible anchor; spacing from the start alert untested (F12).
6. Failed-send retry: worst case is a late capacity warning; R-10 external monitor still covers a down app. A line on logging failure and whether the hourly reminder acts as retry would close it.
7. Subject format: exact wording can stay deferred (ACs check substrings only), except that each mail must state its kind (F11).
8. Lateness tolerance: ACs use exact timestamps with a simulated clock, so testable; matters for the definition of "missing" (AC-150) and the 5-minute ceiling; belongs with F6.

## Top three

1. F2: AC-144 and AC-146 impose end-alert deadlines (12:40:00, 12:45:00) that R-24 (rev.md:128) gives only for the start alert.
2. F1: AC-148 (rev.md:356) is not determinate because CPU values for 10:05-10:29 are missing; a correct implementation can fail it.
3. F6 with F7: a missing sample silently breaks the start chain; the end count and the "no samples at all" case are undefined, and a restart or host replacement under one server per environment may duplicate or lose a chain.

## Resolution of findings

Not applied by this step: the SPEC is a pending revision and was not edited (task constraint). Resolutions are the owner's to decide in the next patch. F1 and F2 are the two blocking items and are small edits (state CPU values in AC-148; either state the end-alert ceiling in R-24 or drop the deadlines from AC-144/AC-146).

## Re-stamps

| Date | From | To | Note |
| --- | --- | --- | --- |
| 2026-10-27 | sha256:ee60680061eee25febcfe6bb | sha256:ba96e8be3bc03bdd8b515de2 | Sau review độc lập: F1 (AC-148 thiếu giá trị CPU 10:05-10:29) và F2 (AC-144, AC-146 đặt mốc giờ cho cảnh báo hết mà R-24 không đặt) đã sửa chữ trong AC; phần sửa này chưa được review lại |
