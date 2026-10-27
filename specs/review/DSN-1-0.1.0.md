---
review_of: DSN-1
version: 0.1.0
reviewed_hash: sha256:095e1c876dcad3e426a5181b
---

# Review DSN-1 0.1.0

- Reviewer: independent subagent (fresh context, read-only), skyline-guard:review
- Date: 2026-10-27
- Files read: specs/design/DSN-1-kien-truc-alias-mail-app.md; SPEC-1 0.2.1, SPEC-2 0.2.0, SPEC-3 0.2.0, SPEC-4 0.1.1 (specs/spec/SPEC-4-nen-tang-va-van-hanh.rev.md); BRIEF-1; SRC-1, SRC-2, SRC-3, SRC-5, SRC-14..17; docs/phat-hien-chuyen-sang-dsn.md; reference/spec-logic.md
- Coverage: every rule in SPEC-1..4 has an RZ, and every data field has a DM row.

## Findings

| # | Item / line | Type | Blocking | Finding | Refuting scenario | Resolution / owner question |
|---|---|---|---|---|---|---|
| F-01 | RZ-06 :201, API-90 :181, API-81 :174 | 3 Contradiction | BLOCKING, owner | SPEC-1/R-06 allows only login, logout and SSO without a session. Health/live (the external monitor) and the Gmail push endpoint (OIDC) also need to be reachable without one. | The monitor gets 401, so the 99.5% measurement fails. Gmail push gets 401, so the index is not updated. | Does the owner extend the R-06 exceptions? If so, SPEC-1 needs a revision. |
| F-02 | RZ-25 :220 | 1/3 | BLOCKING, design | RZ-25 always takes FOR UPDATE NOWAIT on the hub and holds that lock across the Google calls. SPEC-2/R-04 refuses only when the address is the same or there is 1 slot left. | The hub has 20 free slots and 2 admins create 2 different aliases. The second one wrongly gets 409. | Use NOWAIT only when there is 1 slot left. Read the load before locking. Add a concurrency AC. |
| F-03 | RZ-36 :231, RZ-82 :277 | 2 Missing path | BLOCKING, design | The ImpersonationGate allowlist is missing the candidate hub during add/enable (SPEC-2/R-15). | Adding a new hub always fails with 422. | Add the candidate address of a running R-13 flow to the allowlist. |
| F-04 | DM-31 :83, RZ-64 :259, DEC-07 :306 | 3 | BLOCKING, design (+owner confirm) | A sweep every 10 minutes that deletes files older than 1 hour lets a file live up to 1h10. SPEC-3/R-20 says at most 1 hour. | The file is still there at 11:05 although it was last used at 10:00. | Use a 50-minute threshold, or refuse files older than 1 hour when read. |
| F-05 | RZ-51 :246, RZ-74 :269 vs DEC-18 :317, DM-35 :87 | 3 | BLOCKING, design | RZ-51/74 say the list makes no Gmail call. DEC-18 says the index has no subject or snippet, so a batch metadata call is needed. The display name is not stored either. | N-01 is not proven. | Rewrite RZ-51/74 to follow DEC-18, and add a PLAN task to measure N-01 early. |
| F-06 | DM-04 :56, API-37 :130, RZ-24 :219, RZ-34 :229 | 3 | BLOCKING, design | The account_state enum has no `deleted` value, yet several places filter `<> 'deleted'`. CASCADE implies a hard delete. | It is unclear whether sessions and security_history are deleted along with the account (SPEC-1/R-15). | Choose hard delete or soft delete and make every place consistent. |
| F-07 | DM-07 :59, RZ-08 :203 vs DM-17 :69, DM-26 :78 | 3 | BLOCKING, design | RZ-08 uses hub.enabled and retired_at, which do not exist (the schema has state and retiring). RZ-22/26/29/31/32/38 use is_admin, but DM-03 has role. | SQL is written against non-existent columns. | Normalise the column names. |
| F-08 | API-95 :186, RZ-83 :278 | 2 | BLOCKING, owner | A restore brings back session (which SRC-1 OPS-009 excludes from backup), security_history (SPEC-1/R-15) and release (the rollback target). | After a restore to T-24h, revoked sessions come back, security history is lost, and the "previous release" is wrong. | Should a restore exclude session, security_history and release as it does audit_entry? |
| F-09 | API-04 :108, RZ-05 :200, RZ-11 :206 | 3 | BLOCKING, design | A wrong current password returns 401, and the client clears the session on any 401. SPEC-1/R-11 says the session stays. | A wrong current password logs the user out. | Return 400 or 403 with its own error code. |
| F-10 | RZ-12 :207 | 2 | BLOCKING, design | FOR UPDATE on login_lock locks nothing when no row exists, so two failed attempts at count 4 can both lock. | This writes 4 audit records instead of 2. | Use pg_advisory_xact_lock per key, and add a concurrency test. |
| F-11 | RZ-78 :273 | 1 (inference) | non-blocking, design | A GitHub concurrency group with cancel-in-progress false cancels the older pending run, so the run is not refused. A row stuck at `built` blocks releases forever. | The 3rd push silently cancels the 2nd. | Refuse at start using DM-45 plus a lock, and add a way to abandon a stuck release. |
| F-12 | API-96 :187, RZ-99 :294 | 2 (inference) | non-blocking, design | The EC2 role can write the SSM switch directly, and the actor ARN is only an input. | The switch can be changed without going through the command, and the actor can be faked. | The operator writes with their own credentials, and the EC2 role is read-only. |
| F-13 | RZ-37 :232, RZ-88 :283 | 5 | non-blocking, owner | Any impersonation error sets the flag immediately. SPEC-4/R-12 says a temporary error in one run does not set the flag (SPEC-4 #1 is still open). | A single 503 blocks 30 aliases. | Is a 5xx/timeout flagged on the first occurrence or after 2 consecutive runs? |
| F-14 | API-01 :105, API-16 :120 | 4 | non-blocking, owner | The 403/503 codes for R-08/R-16 were not decided by the owner (SPEC-1 #10). It is also not decided whether an R-08 refusal counts toward R-12. | A correct login refused 5 times: is the account locked? | Confirm the codes and whether an R-08 refusal counts toward R-12. |
| F-15 | RZ-29 :224, RZ-31 :226 | 4 | non-blocking, owner | An alias that holds the admin role is counted as "another enabled admin" (SPEC-2 #7 is still open). | A deletes B, who is the only other admin. | Does an alias with the admin role count? |
| F-16 | DM-21 :73, IC-04 :326 | 1 (wording) | non-blocking, owner confirm | Storing the announcement subject and body does not break SPEC-2/DF-07, which lists them explicitly. It does break the wording of BRIEF-1/K-31 and IC-04. "IC-04 không áp" is an exemption the DSN made up itself. | An IC-04 audit finds a full mail body sent to 60 aliases. | Cite DF-07 as the exception in IC-04. Ask the owner how long announcement content is kept. |
| F-17 | RZ-86 :286 | 1 | non-blocking, design | The window "18:00–08:00 ngày làm việc" drops weekends and holidays, which SPEC-4/R-10 allows. | Maintenance on Saturday is valid under the SPEC. | Copy the R-10 wording exactly. |
| F-18 | RZ-18 :213 vs :209, :226 | 3 | non-blocking, design | "UPDATE one column" conflicts with RZ-14 and RZ-31, which update several columns. | A reviewer rejects RZ-14. | Rephrase as an explicit column list per update kind. |
| F-19 | RZ-51 :246 | 2 (inference) | non-blocking, design | With keyset paging on max(internalDate), a thread that gets a new mail can be skipped. | Thread T is never shown (SPEC-3/R-07 says nothing is missed). | Refresh the top on Load more, or ask the owner. |
| F-20 | RZ-94 :289 | 5 | non-blocking, owner | Commit author vs committer, and whether the audit is written when a release fails (SPEC-4 #3). | A release fails at staging: is there an audit record? | Still an open owner question. |
| F-21 | DEC-15 :314 | 5 | non-blocking, design | "Chosen" names two vendors. | The PLAN cannot be written. | Pick one. |
| F-22 | DEC :300–317 | citation | non-blocking, process | The citations are mostly correct. DEC-05 cites SRC-14#L32 (the header; the proposal is L33). DEC-01 is missing SRC-16#L21/L25. DEC-02 cites SRC-2#L25 (the Next.js question). SRC-5 and SRC-14..17 are still draft. | DSN-1 would be approved on unapproved sources. | Approve the SRC files first and fix the line numbers. |
| F-23 | RZ-85 :280 | 2 (inference) | non-blocking, design | A CloudWatch alarm sends to SNS, not SES. There is no defined path to the ops mailbox (AC-140/141). | CPU reaches 71% and no mail arrives. | Add SNS → Lambda → SES, or an email subscription. |

## Items marked DSN in docs/phat-hien-chuyen-sang-dsn.md

| Item | Handled | Lines |
|---|---|---|
| SPEC-1 #7 (two concurrent failures at count 4) | Partly (F-10) | :207 |
| SPEC-2 #5 (proving a group belongs to the alias) | Yes | :219, :221 |
| SPEC-2 #11 (catch-up for the 02:00 run) | Partly: DEC-06 does not say it applies to reconciliation | :305, :230 |
| SPEC-2 #13 (transaction with a lock) | Yes, but it over-locks (F-02) | :220, :224, :226 |
| SPEC-4 #2 (concurrent rollback and rerun) | Partly: there is no locking for the workflows | :188, :190, :274 |
| SPEC-4 #5 (hourly reminder timing) | Partly: last_notified_at exists, but the rule is missing | :98, :282 |
| SPEC-4 #9 (who may commit production config) | No: there are no CODEOWNERS or branch protection | :292 |

The DSN also decided some owner items on its own: SPEC-1 #10 (F-14), SPEC-2 #7 (F-15), SPEC-4 #1 (F-13), and SPEC-2 #4 (the back-off at :222 is still unclear).

## Top three

1. F-01: health and Gmail push need access without a session, which conflicts with SPEC-1/R-06. This needs an owner decision and a SPEC-1 revision.
2. F-02 + F-10: the lock design is wrong in both directions.
3. F-08: restore brings back session, security_history and release.

Close behind are F-03 (a new hub can never be added) and F-06/F-07 (the data model contradicts itself).

## Resolution

To be filled in after the DSN is fixed (the reviewer did not edit DSN-1).
