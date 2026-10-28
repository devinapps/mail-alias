---
review_of: DSN-1
version: 0.1.0
reviewed_hash: sha256:dbefeb262b4a62cba931e6e2
---

# Review DSN-1 0.1.0 (re-review after SRC-18, SRC-19)

- Reviewer: independent subagent (fresh context, read-only), skyline-guard:review
- Date: 2026-10-27
- Files read: specs/design/DSN-1-kien-truc-alias-mail-app.md (358 lines); SPEC-1 0.2.1 (approved) and specs/spec/SPEC-1-dang-nhap-phien-mat-khau-va-vai-tro.rev.md (0.2.2 draft, diffed); SPEC-2 0.2.0; SPEC-3 0.2.0; SPEC-4 0.1.0 and specs/spec/SPEC-4-nen-tang-va-van-hanh.rev.md (0.1.1 draft, diffed); SRC-2, SRC-3, SRC-5, SRC-14..SRC-19; SRC-1 lines 97, 316, 319, 325, 333, 350, 352, 353, 366, 378, 380; BRIEF-1 K-04, K-05, K-07, K-09, K-29, K-31..K-37; the previous review of this DSN. reference/spec-logic.md and format.md were not read (the review used the criteria in the task text).
- DSN line numbers below are the file's own lines.
- Known process items, not findings: the DSN parents SPEC-1@0.2.2 and SPEC-4@0.1.1 are drafts (approved files are still SPEC-1 0.2.1 and SPEC-4 0.1.0); SRC-5 and SRC-14..SRC-19 are draft; the DSN was edited several times at version 0.1.0, so the earlier review's `reviewed_hash` no longer matches.

## Verdict: NOT approve-able

All previous blocking findings except F-04 and F-08 are really fixed. F-04 and F-08 are only partly fixed: the owner decisions are real (SRC-18) but each opens a new contradiction (N-03, N-04). Checking the RZ rows against the SPEC text found 9 new blocking findings (N-01..N-09).

## 1. Previous findings

| ID | Status | Evidence |
|---|---|---|
| F-01 public endpoints | Resolved. Still needs SPEC-1 0.2.2 approved first. | SPEC-1.rev R-06 (:97) adds the health and Gmail push endpoints, AC-110..112 (:302-304) test them. DSN RZ-06 (:201), API-81 (:174), API-90 (:181) match. SRC-18#L19 is the proposal, SRC-18#L27 is the owner's "theo đề xuất". The approved SPEC-1 file does not yet contain the change. |
| F-02 hub lock | Resolved, residue N-06, N-07. | RZ-25 (:220) takes the hub lock only to count slots, none held across Google calls. 20-free-slots and 1-free-slot tests match SPEC-2 R-04 (:114) and AC-103 (:360). |
| F-03 candidate hub in allowlist | Resolved. | RZ-36 (:231), RZ-34 (:229), RZ-82 (:277) add it, matching SPEC-2 R-15 (:125) and SPEC-4 R-06 (:110). |
| F-04 temp-file sweep | Partly. Decision is real, creates a contradiction (N-03). | SRC-18#L21 and L27 say "quá 50 phút, dọn mỗi 10 phút". DM-31 (:83), RZ-64 (:259), DEC-07 (:307), DEC-21 (:320) reflect it. It meets the 1-hour cap only with zero margin and breaks SPEC-3 R-20's Retry window. |
| F-05 list calls Gmail | Resolved, minor residue N-21. | RZ-51 (:246), RZ-74 (:269), DM-35 (:87) agree with DEC-18 (:322) and SRC-17#L26. |
| F-06 delete model | Resolved, residue N-16. | Hard delete is consistent across DM-04 (:56), API-37 (:130), RZ-15 (:210), RZ-24 (:219), RZ-29 (:224), RZ-34 (:229); matches SPEC-2 grid (:100) and R-03. |
| F-07 column names | Resolved. | grep finds no `is_admin`, `hub.enabled`, `retired_at`. Names match DM-03 (:55), DM-17 (:69), DM-26 (:78). |
| F-08 restore scope | Partly. Decision is real, mechanism self-contradictory (N-04). | SRC-18#L20 and L27 state the four excluded tables word for word. DM-42 (:94), API-95 (:186), RZ-83 (:278), DEC-20 (:319) reflect them. |
| F-09 wrong current password | Resolved. | API-04 (:108) and RZ-11 (:206) return 400 `CURRENT_PASSWORD_INCORRECT`, session stays. Matches SPEC-1 AC-18 (:214). |
| F-10 login_lock race | Resolved for the race. Residue N-01, N-12. | RZ-12 (:207) uses advisory locks plus a concurrency test with the same values. |

Previous non-blocking F-11..F-23:

| ID | Status |
|---|---|
| F-11 | Not resolved. The `release-ops` lock is unsound (N-05); a runner crash can leave a release stuck at `built` with no abandon command. |
| F-12 | Resolved. Operator writes SSM with own credentials (API-96, RZ-99); EC2 role read-only. |
| F-13 | Unchanged. RZ-37 (:232) still sets the flag on any impersonation error; SPEC-4 #1 still open. |
| F-14 | Unchanged. API-01 403/503 codes not owner-decided. |
| F-15 | Unchanged. |
| F-16 | Resolved. IC-04 cites SPEC-2/DF-07, DEC-22 and SRC-18#L22 give 1 year. N-02 applies to its purge. |
| F-17 | Resolved. RZ-86 (:281) copies the R-10 wording. |
| F-18 | Resolved. RZ-18 lists columns per update kind. |
| F-19 | Resolved via `newSince` in RZ-51. |
| F-20 | Unchanged (owner open). |
| F-21 | Not resolved. DEC-15 (:315) still says "UptimeRobot hoặc Better Stack". |
| F-22 | Partly. DEC-05, DEC-01 fixed. DEC-02 still cites SRC-2#L24, L25 (the Next.js question), see N-18. |
| F-23 | Resolved. RZ-100 has no SNS or Lambda. |

## 2. New findings

### Blocking

| Code | Kind | Finding (path:line) | Refuting scenario | Resolution / owner question | Blocking? |
|---|---|---|---|---|---|
| N-01 | 3 | DSN :207 (RZ-12): a successful login does `DELETE FROM login_failure WHERE account_key=$1` "(không đụng theo nguồn)". DM-11 (:63) keeps account and source failures in the same rows, so the DELETE also lowers the IP count. SPEC-1.rev R-12 (:103) says success must not reset the IP counter. AC-71 (:267) only covers an account with no earlier failures. | Shared office IP: 4 failures on user A, 15 on others (19 total). A logs in correctly. DSN deletes A's 4 rows, IP count drops to 15. SPEC expects the next failure to be the 20th and lock the IP; the DSN allows 5 more. | Design fix: do not delete rows on success. Either `UPDATE login_failure SET account_key=NULL WHERE account_key=$1`, or keep per-key `reset_at` and count only rows after it. Add an AC. | BLOCKING |
| N-02 | 3 | DSN :214 (RZ-19) purges when `(at AT TIME ZONE tz)::date + 1 year <= today::date`, a date-only comparison. DM-21 (:73) and RZ-94 (:289) reuse it for announcements. SPEC-4 T-10 (:42) says one year runs to the same date and time. AC-69 (:282) and AC-86 (:299): a record from 10:00:00 must still exist at 09:59:59 a year later. | Record from 10:00 on 27/10/2026. A run at 03:00 or 09:59:59 on 27/10/2027 deletes it hours early; AC-69 and AC-86 fail. | Compare timestamps: `(at AT TIME ZONE tz) + interval '1 year' <= now() AT TIME ZONE tz`. Owner question: confirm SPEC-4 T-10 (date and time) as the single meaning and align SPEC-1 R-19 (:110, "cùng ngày"). | BLOCKING |
| N-03 | 3 | DSN :259, :83, :307, :320 delete files whose `last_used_at` is older than 50 min, swept every 10 min. SPEC-3 R-20 (:110) requires deletion within 1 hour in every case, counted from last use, "vì vậy Retry trong vòng 1 giờ sau lần gửi lỗi không phải tải lại". AC-110 (:376) only tests Retry at 50 min after last use. The DSN worst case is exactly 60:00 with no margin for cron drift or sweep duration. | Send fails at 10:00. Retry at 10:55 is inside 1 hour, but a sweep at 10:51 already deleted the file and forces a re-upload. In the other direction a sweep starting 1 second late keeps a file longer than 1 hour. | Owner question: is the Retry guarantee 50 minutes (needs a SPEC-3 R-20 revision), or must Retry work for the full hour (per-file deletion at `last_used_at`+60 min, sweep about 1 minute, plus refusal-on-read for files 60 min or older)? SRC-18#L21 reasons only about N-05. | BLOCKING (owner) |
| N-04 | 3 / 2 | DSN :186 (API-95), :278 (RZ-83), :319 (DEC-20), :94 (DM-42). (a) "session không được chạm nên phiên cũ mất hiệu lực": an untouched `session` table keeps old sessions valid, while `account.password_hash`, `role`, `state` revert to T-24h so sessions ended by R-10 come back alive. SRC-18#L20 says both "không chạm" and "mất hiệu lực"; SRC-1#L350 only says backups exclude sessions. (b) `session`, `security_history`, `password_reset_notice` have FKs to `account`; accounts created after the restore point are missing from restored data, so the restore either cascade-deletes their history ("untouched" is false), hits an FK error and aborts, or keeps those accounts. (c) "chép bản ghi riêng của app trừ 4 bảng" has no table list; `job_run`, `alert_incident`, `resource_alert_state`, `staged_file` (files on disk) and `alias_message_state` (24h-stale mail index) would all revert. | A password changed 2 hours ago reverts at restore, and sessions opened with the old password stay valid. A restore to T-24h with an account created at T-3h either errors out or silently deletes its security history. | Owner question: after a restore, are all sessions deleted (`TRUNCATE session`, the clear reading of "mọi người đăng nhập lại") or kept? Design fix: list the restored tables explicitly (SPEC-4 T-04 `account`, `hub`, `alias_message_state`, etc.) and state the treatment of rows created after the restore point, in one transaction. | BLOCKING (owner + design) |
| N-05 | 3 (inference) | DSN :273 (RZ-78), :188 (API-97), :190 (API-99), :274 (RZ-79). `pg_try_advisory_lock` is a session lock tied to one DB connection. `begin` and `end` are separate short-lived ops-cli calls (SSM Run Command), so the lock is released when `begin` exits; only the DM-45 rows (built, passed_staging, live_check_failed) survive. No row exists yet when `begin` runs before config-check, so the `if: failure()` job has no "bản của run" to mark failed. If a runner dies, nothing resets a `built` row. | Rollback starts while release v3 deploys: both `begin` calls get the lock because each earlier process already exited. SPEC-4 AC-96 (:312) and R-02 are met only by the DM-45 check, not by the lock. | Use a durable lock row, e.g. `release_lock(env PK, holder, run_id, acquired_at)` with INSERT-or-fail and a stale-after timeout, plus a documented operator `abandon` event. Define the order of `begin` and config-check. | BLOCKING |
| N-06 | 3 | DSN :220 (RZ-25) returns 409 "đang xử lý" whenever free = 0 and any other account's `slot_reservation` exists. During a move, `move_source` is a reservation of the old hub's own slot (RZ-40 :235). SPEC-2 AC-149 (:406) expects "từ chối vì hub-1 đầy" in that case. API-31 (:124) lists both error classes. | hub-1 is 30/30 and "chi" is moving out. Creating a new alias on hub-1 hits a `move_source` reservation, so the response says "đang xử lý" and AC-149 fails. | Only `create`, `move_target`, `convert`, `migrate` reservations yield "đang xử lý". `move_source` yields "hub đầy" (SPEC-2 R-11). | BLOCKING |
| N-07 | 2 (inference) | DSN :70 (DM-18) and :220 (RZ-25) do not say when a reservation is released. Provisioning runs outside the transaction (step 4). A crash leaks the reservation and the session-level address lock; nothing sweeps them. Google load is read before the lock (RZ-33), so B can see "free = 1" on a stale load. | A crash mid-create leaves a slot permanently reserved; hub 29/30 then looks full while the alias stays `setup_incomplete`. | State: release the reservation in the same transaction as the account's state change (X-01, X-17, X-21), on delete, and by a stale-reservation sweep (older than the 10 min limit of R-06 plus margin and no live lock). | BLOCKING |
| N-08 | 2 | DSN :281 (RZ-86) and :181 (API-90). RZ-86 says the external monitor "kiểm từng chức năng" (login, mail, calendar, Drive), but the only unauthenticated endpoint is API-90, which checks only that the API answers and the DB connects. SPEC-4 R-10 (:114) needs per-function monthly availability. AC-29/30 (:241-242) need mail at 99.5% while login is below. | One API-90 check gives all four functions the same number, so AC-30 cannot be shown. | Define synthetic probes per function (a test alias and test hub account, or authenticated probes); say what the probe account is and how it stays out of SPEC-1's public list. The vendor choice (F-21) decides what is possible. | BLOCKING (design + owner) |
| N-09 | 2 (inference) | DSN :282 (RZ-87) and :203 (RZ-08). SPEC-4 R-11 (:115), N-12 (:376), AC-75 (:288) require an alert within 5 minutes of the first request that hits a hub failure. The DSN opens incidents only from health checks (RZ-37, RZ-88, every 15 min) and from `SessionGuard` for already-flagged hubs. No RZ says a Google error in a mail request opens an incident through CMP-10 or returns the R-11 message with a reference ID. | A hub's delegation breaks at 10:00, the next health check is 10:14. An alias opens the Inbox at 10:00:30. No alert by 10:05; AC-75 fails. | Add a request-path rule: CMP-05 classifies hub-level errors (impersonation failure, 5xx) and CMP-10 opens the `alert_incident` (RZ-87) asynchronously with the R-11 message and reference ID. | BLOCKING |

### Non-blocking

| Code | Kind | Finding (path:line) | Refuting scenario | Resolution | Blocking? |
|---|---|---|---|---|---|
| N-10 | 3 / 5 | DSN :295 (RZ-100). A missing measurement sets `above_streak=0` but leaves `below_streak` alone. SPEC-4 R-24 (:128) says end needs 5 consecutive non-above measurements. The DSN text says the owner has not decided this. Measurement source (container vs host, memory metric) unspecified; the worker measures itself, so CPU starvation causes missing measurements that cancel the alert. | 3 below, 1 missing, 2 below closes an incident on non-consecutive measures. | Reset `below_streak=0` on a missing measurement (SRC-19#L19 says "đối xứng"), or ask the owner. Name the measurement source and add a risk row. Judged as design: the PostgreSQL counters, row lock per metric, exemption from catch-up, independent CPU and memory incidents, and `started_at` as the 5th measurement are sound and consistent with SPEC-4 R-24, AC-140..150, RZ-87, DM-46. AC-144 reminder arithmetic checks (2 reminders, 1 end). | NON-BLOCKING |
| N-11 | 5 | DSN :203 (RZ-08) groups alerts by `(alias, giờ)`. SPEC-1 R-08 says at most one email per hour per alias. A calendar-hour bucket gives 2 emails at 10:50 and 11:05. AC-78 and AC-109 do not test this edge. | A request at 10:50 and another at 11:05 produce 2 emails in 15 minutes. | Anchor on the first alert, as RZ-87 does. | NON-BLOCKING |
| N-12 | 2 (inference) | DSN :207, :209. API-08 clears `login_lock` but not `login_failure`. SPEC-1 R-12 says only "gỡ khóa". RZ-12 does not say whether `argon2.verify` is inside the locked transaction. | After unlock, one wrong temp password leaves 6 failures in the window and relocks. Two requests that both pass the lock check before verifying would count the 6th and extend the lock. | Ask the owner whether unlock also resets the count. Put verify inside the lock transaction or recheck the lock before counting. | NON-BLOCKING |
| N-13 | 2 | DSN :42 (CMP-13), :277 (RZ-82), :184 (API-93). The scope-check cron has no period. SPEC-4 R-06 and AC-18 (:230) require an alert within the 15-minute monitoring cycle. RZ-88 uses cached tokens. | A daily scope-check misses AC-18. | Name the period (15 min or less) in CMP-13 and use a fresh token. | NON-BLOCKING |
| N-14 | 2 | DSN :183 (API-92), :273 (RZ-78). SPEC-4 T-06 (:37), AC-06, AC-07 (:218-219) need three checks: live version equals the artifact, a protected route rejects unauthenticated calls, the web app uses its own environment's backend. API-92 names only "kiểm live". | Only one of three checks is built. | List the three checks and the probed route. | NON-BLOCKING |
| N-15 | 2 | DSN :291 (RZ-96) tests Chromium, WebKit, Firefox at 375 px. SPEC-4 R-20 (:124), AC-57 (:269), AC-107 also require 360 px and Edge/Safari mobile versions. | 360 px layout untested. | Add 360 px and the browser version matrix. | NON-BLOCKING |
| N-16 | 2 (inference) | DSN :56, :71-72, :79-87, :224. Hard delete cascades only `session`, `security_history`, `password_reset_notice`. FK behaviour of `provisioning_step`, `cleanup_leftover`, `alias_message_state`, `message_ownership`, `staged_file`, `announcement_failure` is unstated. | `DELETE FROM account` may fail or leave orphans. | State ON DELETE for each. | NON-BLOCKING |
| N-17 | 2 (inference) | DSN :264 (RZ-69). Search queries are wrapped in double quotes, so SPEC-3 R-25's "từ" search becomes a phrase search. Filtering the hub's results afterwards does not guarantee "đúng 20 thư" per page. A Gmail query also matches the hidden Bcc header of a message another alias sent, which leaks what SPEC-3 R-12 hides. | Page short of 20; Bcc leak through search. | Define the page-fill loop and verify matches against visible fields only. | NON-BLOCKING |
| N-18 | 1 / 4 | DEC rows (:301-322). DEC-02 cites SRC-2#L24, L25 (the Next.js question); it does not support NestJS (SRC-16#L24, L27 do). DEC-11 says "ký JWT delegation bằng IAM Credentials", which appears only in the proposal text SRC-15#L23, not in the cited SRC-16#L23. DEC-06 says "tối đa một lượt"; SRC-16#L18 says only "lượt lỡ được chạy bù". RZ-100 cites SRC-19#L17 (latency) for "no SNS"; that is SRC-18#L24. DEC-15 still names two vendors. RZ-80 (:275) invents CODEOWNERS and branch-protection rules while SRC-18#L25 (Q7) is unanswered. | Citations do not support the claims. | Fix the citations; get the Q7 answer; pick one vendor. | NON-BLOCKING |
| N-19 | 2 (inference) | DSN :94 (DM-42), :278. RDS automated backups die with the instance; the DSN denies only `DeleteDBSnapshot` and `ModifyDBInstance`. SPEC-4 R-07 (:111) says backups are separate from the live store. | Deleting the instance destroys the backups. | Retain automated backups on delete or use AWS Backup; deny `rds:DeleteDBInstance`. | NON-BLOCKING |
| N-20 | 7 | SPEC-4 rev change log says "R-07 đã khớp" but R-07 (:111) and T-04 (:35) say nothing about `security_history` or `release`. The DSN behaviour (SRC-18 Q2) has no SPEC rule or AC. | Behaviour in DSN with no SPEC rule or AC. | Revise SPEC-4/R-07 and add an AC for the new restore scope. | NON-BLOCKING |
| N-21 | 2 | DSN :269 (RZ-74). N-02 is described as one `messages.get`. SPEC-3 R-09 (:99) collapsed older messages also need sender and snippet from Gmail, which are not in the index. | Extra metadata call exceeds the N-02 budget. | Count that metadata call in the N-02 budget. | NON-BLOCKING |

## 3. DEC citation check

DEC rows that match their cited SRC lines: DEC-01 (SRC-14#L47, SRC-15#L37, SRC-16#L21, SRC-16#L25), DEC-03, DEC-04, DEC-05 (SRC-14#L33, L48), DEC-07, DEC-08, DEC-09, DEC-10, DEC-12, DEC-13, DEC-14, DEC-16, DEC-17, DEC-18 (SRC-17#L26), DEC-19, DEC-20 (matches SRC-18#L20; mechanism contradictory, see N-04), DEC-21, DEC-22.

Rows with problems: DEC-02, DEC-06, DEC-11, DEC-15 (all in N-18).

## 4. Counts

- Previous blocking F-01..F-10: 8 resolved, 2 partly resolved (F-04, F-08).
- Previous non-blocking F-11..F-23: resolved F-12, F-16, F-17, F-18, F-19, F-23; partly F-22; not resolved F-11, F-21; unchanged or owner-open F-13, F-14, F-15, F-20.
- New findings: 21 = 9 BLOCKING (N-01..N-09) + 12 NON-BLOCKING (N-10..N-21).

## Top three

1. N-04: the F-08 restore decision is real (SRC-18#L20) but "session không được chạm nên phiên mất hiệu lực" is self-contradictory, and FK handling of untouched tables is undefined. Owner question needed.
2. N-05: `release-ops` is a session advisory lock held across separate processes, so it cannot work. That breaks SPEC-4 R-02, AC-96, AC-105 and the rollback exclusion.
3. N-02 and N-03: two time-boundary rows contradict SPEC ACs. The date-only purge deletes up to a day early (SPEC-4 AC-69, AC-86). The 50-minute sweep breaks the SPEC-3 R-20 Retry window.
