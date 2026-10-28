---
review_of: DSN-1
version: 0.1.1
reviewed_hash: sha256:e6d2cbdf1b800c4f3e0110f8
---

# Review DSN-1 0.1.1 (pending revision of approved 0.1.0)

- Reviewer: independent subagent (fresh context, read-only, agent type Plan), skyline-guard:review
- Date: 2026-10-28
- Scope: only what `skyline diff DSN-1` shows: RZ-92 (ECR pull for the EC2 role, `ssm:GetCommandInvocation` for the OIDC role, DB login by password from SSM, no `rds-db:connect`), new DEC-23, RZ-86 (planned maintenance not excluded from downtime), the 0.1.1 change-log row.
- Files read: specs/design/DSN-1-kien-truc-alias-mail-app.rev.md (full, diffed against the 0.1.0 baseline specs/design/DSN-1-kien-truc-alias-mail-app.md); SPEC-4 (R-02, R-10, R-16, N-05, AC-29, AC-30, AC-31, AC-99, state grid); specs/src/SRC-23-owner-answers-2026-10-28-dsn-1-revision-0-1-1.md; SRC-21 (round 6); SRC-8 (L73-L80); SRC-1 (L123, L352); specs/review/DSN-1-0.1.0.md (grep only); reference/spec-logic.md (sections 0-4); infra/aws/iam/ec2-role-policy.json and infra/aws/iam/github-oidc-role-policy.json (reference only). SPEC-1, SPEC-2 and SPEC-3 were not opened in full, because the diff does not touch them.
- DSN line numbers below are those of the `.rev.md` file. SRC-14..SRC-23 being draft is not a finding.

## Verdict: PASS WITH NON-BLOCKING

The four changes follow SRC-23 and SPEC-4 faithfully. No contradiction is left in the `.rev.md` and no hidden decision was found. The 8 non-blocking findings are gaps and ambiguities, some exposed but not caused by the revision. The tested IAM template is stale against 0.1.1, which is expected until TK-45 is redone.

## Findings

| # | Item | Cat | Blocking | Finding (path:line) | Refuting scenario | Resolution / question for owner |
|---|---|---|---|---|---|---|
| F-1 | RZ-92 | 5 Ambiguity | No | `.rev.md:289` grants `ssm:GetCommandInvocation` to the OIDC role with no resource scope, while `ssm:SendCommand` in the same cell is scoped to "EC2 của môi trường". SRC-23:18 gives no scope. RZ-77 (`.rev.md:274`) says the staging role has no rights on production resources. | The staging OIDC role calls GetCommandInvocation with a production command id and instance id and reads production command output, against RZ-77 and SPEC-4/R-16. Whether AWS supports a resource-level restriction on this action is an inference. | Ask: should `ssm:GetCommandInvocation` be limited to the environment's own EC2 instance like SendCommand? If AWS cannot scope it, is `*` accepted given the staging role still cannot send commands to production? |
| F-2 | RZ-92 | 3 Contradiction / 5 | No | `.rev.md:289` still lists the EC2 role as "chỉ tới RDS, SSM prefix, đĩa tạm, log" and never names SES. SRC-23:17 says "RZ-92 hiện chỉ cho RDS, SSM, SES, log", but the baseline RZ-92 text has no SES. The DSN uses SES from the EC2 worker (RZ-100 `.rev.md:297`, DEC-13, DEC-19 `.rev.md:320`) and the template has `ses:SendEmail`, `ses:SendRawEmail`. "Chỉ tới RDS" is also vague now that the role has no RDS IAM action at all (RZ-83, and the template denies it). | Read literally, RZ-92 says the EC2 role has no SES right, so the worker alert mail (SPEC-4/R-11, N-06) cannot be sent; an implementer following the spec gets a different set than the template. | Ask: confirm the EC2 role also gets SES send on the SES identity. Replace "tới RDS" with "RDS network access only, no RDS IAM action". |
| F-3 | DEC-23, RZ-92 | 2 Missing path | No | DEC-23 (`.rev.md:324`) and SRC-23:19 cover "hai role DB (api, dọn audit)" only. The DSN names no DB identity or password source for migrations (RZ-79 `.rev.md:276` mentions expand-contract migrations only), the ops-cli commands (CMP-18, API-95 restore, API-97 release_lock), or the worker and health-check DB checks. grep for migration, DDL, DATABASE_URL, "role DB" found nothing else. | A deploy runs a migration, or `restore-backup` runs `DELETE FROM session`. Neither the api role (no UPDATE/DELETE on `audit_entry`, DM-12 `.rev.md:66`) nor the cleanup role clearly fits. The DB login and its SSM parameter for that identity are undefined, so "DB access by password from SSM" is incomplete. | Ask: which DB role runs migrations and ops-cli, and is its password also in SSM under `/<env>/secrets/*`? Do the api and the worker share the api role? |
| F-4 | RZ-92 | 5 Ambiguity | No | `.rev.md:289` grants ECR pull on "kho ảnh của môi trường" (also SRC-23:17). RZ-78 (`.rev.md:275`) and API-98 (`.rev.md:191`) say one image is built once and production deploys "cùng digest". The template uses a single `<ecr-repository>`. | If each environment has its own repo, the digest pushed for staging does not exist in the production repo; the production EC2 role is denied the pull and the production deploy fails. If one repo is shared, "của môi trường" is wrong. | Ask: one ECR repo shared by both environments (both EC2 roles pull, only the pipeline pushes), or one repo per environment with a copy step? |
| F-5 | RZ-86 | 4 Hidden decision / 1 (sourcing) | No | The RZ-86 change at `.rev.md:283` has no owner answer in SRC-23: SRC-23:21 approves only Q1 to Q3. It is supported by SPEC-4/R-10 and AC-99 and by an older owner answer (SRC-8:73 proposal "không trừ", accepted at SRC-8:80). RZ-86 does not cite SRC-8; it cites SRC-1:352, which says only "scheduled outside business hours" and says nothing about subtraction. | Not a wrong rule, but the approver sees only `revision_reason` and the change log (which name SRC-23); the owner never explicitly confirmed this item in SRC-23. | Add SRC-8#L73 and SRC-8#L80 as the source, or state at approval that RZ-86 is a conformance fix to SPEC-4. Nothing to ask the owner beyond that. |
| F-6 | RZ-86 | 6 Weak AC / 5 | No | `.rev.md:283` never says how SPEC-4/AC-99 (180 min maintenance + 37 min incident = 217 min, below 99.5 %) is verified. Nothing forbids using the uptime service's maintenance-window or pause feature. Alerts to the ops mailbox during planned maintenance are not addressed (SPEC-4 is silent; inference). | The uptime provider chosen by the DEC-15 spike has a maintenance-window feature. Someone enables it for planned work, the 180 minutes disappear and the report shows 99.91 %, contradicting AC-99. | Add a verification line (report test with AC-99 numbers, no monitoring pause during maintenance). Ask: should ops alerts fire during planned maintenance? |
| F-7 | RZ-86 | 7 Layer leak | No | `.rev.md:283` now contains revision history inside the realization cell: "(sửa lại câu trái SPEC của bản 0.1.0)". | None for behaviour; the note adds nothing once 0.1.1 is approved. | Drop the parenthesis. The change-log row at `.rev.md:360` already records it. |
| F-8 | DEC-23 | 5 Ambiguity | No | The decision at `.rev.md:324` cites DM-37 as its basis. DM-37 (`.rev.md:91`) covers config files and the invite switch and says only "bí mật chỉ là tham chiếu tên tham số SSM". Neither DM-12 nor DM-37 names DB role passwords, although SRC-23:19 says the answer "khớp DM-12 và DM-37". Parameter name, SecureString and KMS key are not stated. | An implementer cannot tell the parameter path (for example `/<env>/secrets/db-api`). The template grants `ssm:GetParameter` on `/<env>/*` and no `kms:Decrypt`, which matters only with a customer-managed KMS key (inference). | Name the parameters or point to RZ-81's `/<env>/secrets/*`. |

## Answers to the review questions

**A. Faithfulness to SRC-23 and the SPEC: no issue on the facts.**
- ECR pull: SRC-23:17 reads "ecr:GetAuthorizationToken trên "*", ecr:BatchGetImage và ecr:GetDownloadUrlForLayer trên kho ảnh của môi trường". RZ-92 (`.rev.md:289`) matches action for action and resource for resource and cites SRC-23#L17 and SRC-23#L21. "Không quyền push hay xóa" is not in SRC-23; it follows from SPEC-4/R-16 ("chỉ giữ quyền cần cho việc") and is harmless.
- OIDC: SRC-23:18 reads "role OIDC của GitHub cần thêm ssm:GetCommandInvocation ... để dừng chuỗi khi một bước lỗi (SPEC-4/R-02, API-92)". RZ-92 matches and cites SRC-23#L18 and SRC-23#L21.
- DB login: SRC-23:19 reads "mật khẩu của hai role DB (api và dọn audit) lấy từ SSM Parameter Store ... bỏ rds-db:connect". RZ-92 and DEC-23 match and cite SRC-23#L19 and SRC-23#L21. DEC-23 offers both options and records the owner's choice.
- Approval: SRC-23:21 "A: đồng ý bản sửa DSN-1 0.1.1 (cho cả ba điểm Q1, Q2, Q3)".
- RZ-86: SPEC-4/R-10 (line 112) "thời gian bảo trì có kế hoạch không được trừ khi tính độ sẵn sàng N-05"; SPEC-4/AC-99 (line 313) "180 phút vì bảo trì ... 37 phút vì sự cố -> ... 217 phút ... không đạt N-05". The corrected RZ-86 states exactly that. The unchanged tail (outside 08:00-18:00 on working days, weekends and holidays all day) matches R-10, AC-67, AC-68, AC-74.
- Baseline: the 0.1.0 wording "loại bảo trì có kế hoạch khỏi thời gian ngừng" had no owner basis (SRC-21 Q4 and SRC-1:352 do not say it); the correction is right.
- Frontmatter (`revises`, `revision_reason`) and the change-log row (`.rev.md:360`) describe only what changed.

**B. Residual contradictions: none.**
- grep: `rds-db` appears only at `.rev.md:289` and `:324`, both as negations. `GetCommandInvocation` only at `:289`. `ECR` at `:191`, `:275`, `:276`, `:289`, `:311`, no conflict. `bảo trì` only in RZ-86 (`:283`, now correct) and the change log (`:360`). No RSK row, NFR mapping or component row excludes maintenance.
- Checked rows: RZ-77, RZ-78, RZ-79 consistent. RZ-81 and RZ-99 limit EC2 to `ssm:GetParameter` and `GetParameterHistory` on named SSM prefixes (no `PutParameter`); still true since RZ-92 adds only ECR read. RZ-83 and DM-42 deny rds delete and modify for EC2 and grant the pipeline no RDS rights; compatible. RZ-82/DEC-11, DEC-09, DEC-10, DEC-16 compatible; DEC-09 never mentions `docker pull` on the instance (omission, no conflict). DM-12 and DM-37 do not mention IAM DB auth.
- Open gaps only: F-2 (SES omitted from the EC2 list) and F-3 (DB identity for migrations and ops-cli).

**C. Hidden decisions: none.** Each changed sentence maps to SRC-23 lines 17, 18, 19, except: "không quyền push hay xóa" (supported by SPEC-4/R-16); the RZ-86 correction (supported by SPEC-4/R-10, AC-99 and SRC-8:73/80; the SPEC alone suffices, see F-5). The SPEC says nothing about ECR, SSM actions or DB authentication; those facts rest entirely on SRC-23.

**D. Tested IAM template versus revised DSN text.** Differences to carry into the PLAN or TK-45, not code defects:
1. `infra/aws/iam/ec2-role-policy.json` has statement `ConnectToOwnDatabaseOnly` with `rds-db:connect`; RZ-92 and DEC-23 (`.rev.md:289`, `:324`) say the EC2 role has none (SRC-23:19 says TK-45 added it on its own).
2. `ec2-role-policy.json` has no ECR actions; RZ-92 requires `ecr:GetAuthorizationToken` on `*` plus `BatchGetImage` and `GetDownloadUrlForLayer` on the repo.
3. `infra/aws/iam/github-oidc-role-policy.json` has no `ssm:GetCommandInvocation`; only `ssm:SendCommand` on the instance and the `AWS-RunShellScript` document.
4. Consistent: the OIDC role has ECR login on `*` and push-only actions on one repo (topology question F-4); `NoDatabaseAccess` denies `rds:*` and `rds-db:*` for the pipeline (matches RZ-83); the EC2 role has SSM read on `/<env>/*`, `GetParameterHistory` only on `invite_proof_enabled`, an explicit Deny on `ssm:Put*`/`Delete*` (matches RZ-99) and log write on `/<env>/*`.
5. Template content the DSN does not state: `ses:SendEmail` and `ses:SendRawEmail` (F-2); a Deny on `rds:DeleteDBInstanceAutomatedBackup` (RZ-83 and DM-42 name only three deny actions, so the template is stricter); no `kms:Decrypt` (F-8, inference).

## Top three points

1. The substance of the revision is correct and matches the owner's words: the ECR pull set, `ssm:GetCommandInvocation`, DEC-23 and the RZ-86 correction agree with SRC-23:17-21 and SPEC-4/R-10, AC-99. Nothing else in the file still says IAM auth or a maintenance exclusion.
2. RZ-92 is still an incomplete or ambiguous IAM statement (F-2, F-1, F-4): it omits SES, leaves the `GetCommandInvocation` scope open, and does not say whether staging and production share one ECR repo. Cheap to settle in this revision or at approval.
3. DEC-23 closes only the api and cleanup-job DB logins (F-3); the migration and ops-cli DB identity has no stated credential source. The template under infra/aws/iam must drop `rds-db:connect` and gain the ECR read and `ssm:GetCommandInvocation` statements once 0.1.1 is approved.

## Resolution notes

No finding was applied: the DSN revision is pending and was not edited in this task (instruction: do not edit the DSN, approve or commit). All 8 findings are non-blocking and are left for the owner at approval or for a further revision.
