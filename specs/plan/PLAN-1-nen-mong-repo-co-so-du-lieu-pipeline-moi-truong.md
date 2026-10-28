---
id: PLAN-1
title: Nền móng: repo, cơ sở dữ liệu, pipeline, môi trường
version: 0.1.0
status: draft
owner: HoaNguyen
parent: [DSN-1@0.1.0]
supersedes:
approved_by:
approved_at:
approved_hash:
---

# PLAN-1: Nền móng: repo, cơ sở dữ liệu, pipeline, môi trường

<!-- Skyline PLAN: how and in which order. A working document: never approved, edit it freely as the work evolves. The checker still requires an RZ row for every rule and a DM row for every data field of the SPEC (unless a DSN holds them), a task for every acceptance criterion, and the owner's words (SRC) behind every decision. -->

## 1. Scope

PLAN-1 dựng nền mà mọi PLAN sau dựa vào (DSN-1 là cha, đã duyệt); không làm hành vi nghiệp vụ của SPEC-1, SPEC-2, SPEC-3. Gồm chín mảng:

1. Repo pnpm workspace `apps/api` (NestJS), `apps/web` (React + Vite), `infra/`, `.github/workflows/`; script `pnpm typecheck`, `pnpm test:unit`, `pnpm test:e2e`; Vitest, Testcontainers, Playwright (DSN-1/DEC-12, DSN-1/IC-01).
2. DSN-1/CMP-14 common: đọc cấu hình và kiểm cài đặt bắt buộc, mã lỗi, reference ID, log che dữ liệu nhạy cảm, khung guard phiên, vai trò, cô lập alias.
3. DSN-1/CMP-15 database: bộ chạy migration PostgreSQL và migration schema ban đầu cho DSN-1/DM-01 tới DSN-1/DM-47 chia theo miền.
4. DSN-1/CMP-16 runtime: Docker Compose api, worker, Caddy; Caddyfile; cấu hình theo môi trường.
5. DSN-1/CMP-13 jobs: khung worker, bảng `job_run`, chạy bù lúc khởi động.
6. DSN-1/CMP-05 Google client: khung WIF + IAM Credentials theo scope và cổng danh sách cho phép mạo danh.
7. DSN-1/CMP-17 pipeline và DSN-1/CMP-18 phần `release-state`: build một image, ECR, triển khai qua SSM, staging rồi production, kiểm live, rollback, khóa phát hành.
8. DSN-1/CMP-10 cảnh báo qua SES (khung) và DSN-1/CMP-11 bảng audit chỉ thêm kèm trigger.
9. Ghi chú dựng hạ tầng (EC2, RDS, SSM, IAM, Google WIF, GitHub) thành task có Files dưới `infra/`; task cần quyền AWS, Google hay GitHub của owner được đánh dấu "CẦN OWNER" ở cột Task và nêu ở mục Notes.

Bảng Data mapping, Interfaces và Rule realization để trống có chủ đích: DSN-1 đã giữ đủ DM và RZ cho mọi trường và rule của SPEC (T03, T04 thỏa ở DSN-1), PLAN-1 không thêm interface riêng. Bảng Decisions để trống: PLAN-1 không có lựa chọn nào ngoài các DEC của DSN-1.

Không thuộc PLAN-1 (để các PLAN sau): hành vi đăng nhập, phiên, mật khẩu (SPEC-1), alias, hub, cấp phát (SPEC-2), mail (SPEC-3), `scope-check` (DSN-1/API-93), health check theo lịch (DSN-1/CMP-09 phần lịch), job đo CPU và bộ nhớ (DSN-1/RZ-100), restore-backup, invite-proof-switch, giám sát bên ngoài (DSN-1/DEC-15), smoke test staging với Google thật (DSN-1/RZ-98).

## 2. Components

| Code | Component | Change | Path |
| --- | --- | --- | --- |
| CMP-01 | Gốc workspace: script, tsconfig chung, Vitest, Playwright, ESLint | Thêm | package.json |
| CMP-02 | Khung apps/api (NestJS, tiến trình api và worker, ops-cli) | Thêm | apps/api/src |
| CMP-03 | Khung apps/web (React + Vite) | Thêm | apps/web/src |
| CMP-04 | Common: cấu hình, bí mật, lỗi, reference ID, log, guard, CORS (DSN-1/CMP-14) | Thêm | apps/api/src/common |
| CMP-05 | Database: pool, giao dịch, bộ chạy migration, các migration (DSN-1/CMP-15) | Thêm | apps/api/src/db |
| CMP-06 | Health live (DSN-1/CMP-09, chỉ DSN-1/API-90) | Thêm | apps/api/src/health |
| CMP-07 | Jobs: registry, `job_run`, chạy bù, lệnh worker `live-check` (DSN-1/CMP-13) | Thêm | apps/api/src/jobs |
| CMP-08 | Google client: cổng mạo danh, token theo scope (DSN-1/CMP-05) | Thêm | apps/api/src/google |
| CMP-09 | Alerts: gửi qua SES (DSN-1/CMP-10) | Thêm | apps/api/src/alerts |
| CMP-10 | Audit: ghi chỉ thêm (DSN-1/CMP-11) | Thêm | apps/api/src/audit |
| CMP-11 | Ops command: khung CLI, `alert-test`, `release-state`, khóa phát hành (DSN-1/CMP-18) | Thêm | apps/api/src/ops-cli |
| CMP-12 | Runtime: Dockerfile, Compose, Caddyfile, script triển khai, cấu hình môi trường, mẫu IAM, ghi chú dựng hạ tầng (DSN-1/CMP-16) | Thêm | infra |
| CMP-13 | Pipeline: workflow CI, release, rollback, rerun-live-check (DSN-1/CMP-17) | Thêm | .github/workflows |
| CMP-14 | Công cụ lint nội bộ (luật cấm literal địa chỉ email) | Thêm | tools/eslint-rules |
| CMP-15 | Playwright e2e | Thêm | e2e |

## 3. Data mapping

| Code | Spec field | Storage | Notes |
| --- | --- | --- | --- |

## 4. Interfaces

| Code | Operation | Input | Output | Errors | Covers |
| --- | --- | --- | --- | --- | --- |

## 5. Rule realization

| Code | Spec rule | Component | Enforcement |
| --- | --- | --- | --- |

## 6. Decisions

| Code | Question | Options | Chosen | Source |
| --- | --- | --- | --- | --- |

## 7. Tasks

| Done | Code | Task | Covers | Files | Depends |
| --- | --- | --- | --- | --- | --- |
| [x] | TK-01 | Gốc pnpm workspace và khung apps/api NestJS: `pnpm typecheck` chạy `tsc` cho mọi package và xanh; app Nest khởi động được với module rỗng | DSN-1/IC-01, DSN-1/DEC-02 | package.json, pnpm-workspace.yaml, tsconfig.base.json, apps/api/package.json, apps/api/tsconfig.json, apps/api/nest-cli.json, apps/api/src/main.ts, apps/api/src/app.module.ts | |
| [x] | TK-02 | Khung apps/web React + Vite: build ra file tĩnh, `pnpm typecheck` phủ cả web | DSN-1/IC-01, DSN-1/DEC-03, DSN-1/CMP-01 | apps/web/package.json, apps/web/tsconfig.json, apps/web/vite.config.ts, apps/web/index.html, apps/web/src/main.tsx, apps/web/src/App.tsx | TK-01 |
| [x] | TK-03 | Vitest cho cả workspace: `pnpm test:unit` chạy test api (decorator Nest qua SWC) và web (jsdom); mỗi package một test khởi động đỏ trước rồi xanh | DSN-1/DEC-12, DSN-1/RZ-97 | vitest.config.ts, apps/api/vitest.config.ts, apps/web/vitest.config.ts, apps/api/src/app.module.test.ts, apps/web/src/App.test.tsx | TK-01, TK-02 |
| [x] | TK-04 | Bộ hỗ trợ Testcontainers PostgreSQL dùng chung (một container mỗi lượt chạy, cơ sở dữ liệu sạch mỗi test file); test đỏ: kết nối và `SELECT 1` | DSN-1/DEC-12, DSN-1/CMP-15 | apps/api/test/support/postgres.ts, apps/api/test/support/postgres.test.ts | TK-03 |
| [x] | TK-05 | Playwright: `pnpm test:e2e` chạy một cấu hình Chromium 1280 px khi làm task; biến môi trường bật thêm WebKit, Firefox và viewport 375 px cho CI của pull request; một test mở trang gốc của web | DSN-1/DEC-12, DSN-1/RZ-96 | playwright.config.ts, e2e/web-shell.spec.ts | TK-02 |
| [x] | TK-06 | ESLint kèm luật nội bộ cấm literal địa chỉ email trong mã không phải test; `pnpm lint`; test đỏ nhỏ nhất: 'SPEC-4/AC-95' quét mã nguồn không còn literal email (phần tên người cụ thể do review kiểm, không có luật máy) | SPEC-4/AC-95, DSN-1/RZ-80 | eslint.config.mjs, tools/eslint-rules/no-email-literal.mjs, tools/eslint-rules/no-email-literal.test.ts | TK-03 |
| [x] | TK-07 | Cấu hình: schema zod cho tệp YAML theo môi trường (khóa của DSN-1/DM-37 tới DSN-1/DM-41 và DSN-1/DM-44, `ops.mailbox`, `release.lock_stale_after` bắt buộc không mặc định, origin web, TTL phiên, giới hạn body); thiếu khóa bắt buộc thì thoát và nêu tên khóa; feature switch không đặt là tắt; test đỏ: 'SPEC-4/AC-13' | SPEC-4/AC-13, DSN-1/IC-07, DSN-1/RZ-80, DSN-1/DM-37, DSN-1/DM-38, DSN-1/DM-39, DSN-1/DM-40, DSN-1/DM-41, DSN-1/DM-44 | apps/api/src/common/config/config.schema.ts, apps/api/src/common/config/config.loader.ts, apps/api/src/common/config/config.module.ts, apps/api/src/common/config/config.test.ts | TK-03 |
| [ ] | TK-08 | Bí mật chỉ là tên tham số SSM SecureString trong cấu hình; loader đọc giá trị lúc khởi động qua client SSM, khởi động lại thì lấy giá trị mới; test đỏ: 'SPEC-4/AC-16' (K1 sang K2, không đổi code) | SPEC-4/AC-16, DSN-1/RZ-81, DSN-1/DEC-10 | apps/api/src/common/config/secrets.ts, apps/api/src/common/config/secrets.test.ts | TK-07 |
| [ ] | TK-09 | CLI `config-check` dùng chung cho pipeline và máy dev: nạp tệp cấu hình theo schema TK-07, exit 1 kèm tên khóa và tên gọi của cài đặt (ví dụ `ops.mailbox`, địa chỉ hộp thư vận hành) | DSN-1/RZ-80, DSN-1/IC-07 | apps/api/src/common/config/config-check.ts, apps/api/src/common/config/config-check.test.ts | TK-07 |
| [x] | TK-10 | Log JSON có cấu trúc (pino) ra stdout với route, kết quả, thời gian xử lý, reference ID; che mật khẩu, token, bí mật, nội dung mail; test đỏ: mỗi trường nhạy cảm bị che | DSN-1/RZ-93, DSN-1/DM-43, DSN-1/DEC-14 | apps/api/src/common/logging/logger.ts, apps/api/src/common/logging/logger.test.ts | TK-03 |
| [ ] | TK-11 | Mã lỗi chung, reference ID, exception filter toàn cục (thông báo chuẩn kèm reference ID, không stack trace), `ValidationPipe` sai định dạng trả 400, giới hạn body từ cấu hình trả 413; test đỏ: 'SPEC-4/AC-47' và 'SPEC-4/AC-48' | SPEC-4/AC-47, SPEC-4/AC-48, DSN-1/RZ-93 | apps/api/src/common/errors/error-codes.ts, apps/api/src/common/errors/reference-id.ts, apps/api/src/common/errors/http-exception.filter.ts, apps/api/src/common/errors/errors.test.ts, apps/api/src/main.ts | TK-01, TK-07, TK-10 |
| [ ] | TK-12 | Khung guard: guard phiên (cổng đọc phiên được tiêm, mặc định từ chối), guard vai trò, guard cô lập alias trả cùng một thân 404 cho không sở hữu, không tồn tại và id sai định dạng; chỉ khung, chưa có nghiệp vụ đăng nhập | DSN-1/CMP-14, DSN-1/RZ-90, DSN-1/IC-05 | apps/api/src/common/guards/session.guard.ts, apps/api/src/common/guards/roles.guard.ts, apps/api/src/common/guards/alias-isolation.guard.ts, apps/api/src/common/guards/guards.test.ts | TK-11 |
| [ ] | TK-13 | CORS chỉ nhận origin web của chính môi trường (từ cấu hình); test đỏ: 'SPEC-4/AC-40' preflight từ `https://evil.example` không có allow-origin | SPEC-4/AC-40, DSN-1/CMP-14 | apps/api/src/common/cors.ts, apps/api/src/common/cors.test.ts, apps/api/src/main.ts | TK-11 |
| [ ] | TK-14 | CMP-15 lõi: pool, helper giao dịch và khóa dòng, bộ chạy migration SQL (bảng `schema_migration`, chạy lại không đổi gì), test cấm lệnh DROP trong migration (chỉ expand-contract) | DSN-1/CMP-15, DSN-1/RZ-79 | apps/api/src/db/pool.ts, apps/api/src/db/transaction.ts, apps/api/src/db/migrate.ts, apps/api/src/db/migrate-cli.ts, apps/api/src/db/db.module.ts, apps/api/test/db/migrate.test.ts, apps/api/test/db/migrations-expand-only.test.ts, apps/api/nest-cli.json | TK-04, TK-07 |
| [ ] | TK-15 | Migration 0001 hub và account: enum `account_role`, `account_state`, `hub_state`; bảng `hub`, `account` với CHECK, UNIQUE, FK; test đỏ cho mỗi ràng buộc (địa chỉ đã chuẩn hóa, enum không có operator, `ON DELETE RESTRICT` của `hub_id`) | DSN-1/DM-01, DSN-1/DM-02, DSN-1/DM-03, DSN-1/DM-04, DSN-1/DM-05, DSN-1/DM-06, DSN-1/DM-07, DSN-1/DM-15, DSN-1/DM-16, DSN-1/DM-17, DSN-1/DM-18, DSN-1/DM-24, DSN-1/DM-25, DSN-1/DM-26 | apps/api/src/db/migrations/0001_hub_account.sql, apps/api/test/db/0001-hub-account.test.ts | TK-14 |
| [ ] | TK-16 | Migration 0002 phiên và khóa đăng nhập: `session` (băm token, `ON DELETE CASCADE`, index `account_id` và `expires_at`), `login_failure`, `login_lock`, `login_account_reset` | DSN-1/DM-08, DSN-1/DM-09, DSN-1/DM-10, DSN-1/DM-11 | apps/api/src/db/migrations/0002_session_login.sql, apps/api/test/db/0002-session-login.test.ts | TK-15 |
| [ ] | TK-17 | Migration 0003 `password_reset_notice` và `security_history` với trigger từ chối UPDATE, từ chối DELETE trừ khi do cascade (`pg_trigger_depth() > 1`); test đỏ cho UPDATE, DELETE trực tiếp, DELETE qua xóa account | DSN-1/DM-13, DSN-1/DM-14 | apps/api/src/db/migrations/0003_security_history.sql, apps/api/test/db/0003-security-history.test.ts | TK-15 |
| [ ] | TK-18 | Migration 0004 `audit_entry` chỉ thêm: trigger BEFORE UPDATE từ chối mọi UPDATE, role DB của api không có UPDATE và DELETE, chỉ role dọn audit có DELETE; `AuditService.append` chỉ INSERT; test đỏ chạy bằng từng role | DSN-1/DM-12, DSN-1/DM-47, DSN-1/CMP-11, DSN-1/RZ-19 | apps/api/src/db/migrations/0004_audit.sql, apps/api/src/audit/audit.service.ts, apps/api/src/audit/audit.module.ts, apps/api/test/db/0004-audit.test.ts | TK-15 |
| [ ] | TK-19 | Migration 0005 miền cấp phát: `slot_reservation` (PK `account_id`, `kind`), `provisioning_step`, `cleanup_leftover`, `announcement` và `announcement_failure`, `reconciliation_run` và `reconciliation_item`, đủ `ON DELETE` của DSN-1 mục 3 | DSN-1/DM-18, DSN-1/DM-19, DSN-1/DM-20, DSN-1/DM-21, DSN-1/DM-22 | apps/api/src/db/migrations/0005_provisioning.sql, apps/api/test/db/0005-provisioning.test.ts | TK-15 |
| [ ] | TK-20 | Migration 0006 nhập thư và tệp tạm: `import_run`, `import_run_error`, `import_run_item`, `staged_file` (không FK tới bản soạn) | DSN-1/DM-31, DSN-1/DM-33 | apps/api/src/db/migrations/0006_import_staged.sql, apps/api/test/db/0006-import-staged.test.ts | TK-15 |
| [ ] | TK-21 | Migration 0007 mail: `alias_message_state` (CHECK `view_before_trash` khi và chỉ khi view = trash, không FK tới `message_index`), `message_index` (chỉ metadata), `message_ownership` | DSN-1/DM-27, DSN-1/DM-28, DSN-1/DM-29, DSN-1/DM-30, DSN-1/DM-35 | apps/api/src/db/migrations/0007_mail.sql, apps/api/test/db/0007-mail.test.ts | TK-20 |
| [ ] | TK-22 | Migration 0008 phát hành: bảng `release` (version_id, digest, thời điểm, enum `state`, `run_id`, `previous_release_id`, `rolled_back_once`) và `release_lock` (PK `env`) | DSN-1/DM-36, DSN-1/DM-45 | apps/api/src/db/migrations/0008_release.sql, apps/api/test/db/0008-release.test.ts | TK-14 |
| [ ] | TK-23 | Migration 0009 vận hành: `job_run` (job, scheduled_for, finished_at), `alert_incident`, `resource_alert_state` (khóa `metric` 'cpu' hoặc 'memory') | DSN-1/CMP-13, DSN-1/DM-46 | apps/api/src/db/migrations/0009_ops.sql, apps/api/test/db/0009-ops.test.ts | TK-14 |
| [ ] | TK-24 | Endpoint `GET /api/health/live` trả đúng hai trường `status` và `version` (`RELEASE_VERSION`), 503 khi DB không kết nối, không cần phiên; test đỏ: 'SPEC-1/AC-110' | SPEC-1/AC-110, DSN-1/API-90 | apps/api/src/health/health.controller.ts, apps/api/src/health/health.module.ts, apps/api/src/health/health.test.ts | TK-11, TK-14 |
| [ ] | TK-25 | Khung worker: điểm vào `worker.ts`, registry job theo lịch cron, ghi mỗi lượt đã chạy vào `job_run` (job, scheduled_for, finished_at), registry lệnh worker (chưa có lệnh) | DSN-1/CMP-13, DSN-1/DEC-06 | apps/api/src/worker.ts, apps/api/src/jobs/jobs.module.ts, apps/api/src/jobs/job-registry.ts, apps/api/src/jobs/job-run.repository.ts, apps/api/src/jobs/commands/index.ts, apps/api/test/jobs/job-registry.test.ts | TK-10, TK-23 |
| [ ] | TK-26 | Chạy bù lúc khởi động: mỗi job đăng ký chạy bù có mốc lịch gần nhất đã qua mà chưa có dòng `job_run` thì chạy đúng một lượt; job đánh dấu không chạy bù (dành cho job đo tài nguyên sau này) thì bỏ qua; test đồng hồ giả lập | DSN-1/CMP-13, DSN-1/DEC-06 | apps/api/src/jobs/catch-up.ts, apps/api/src/jobs/schedule.ts, apps/api/test/jobs/catch-up.test.ts | TK-25 |
| [ ] | TK-27 | `ImpersonationGate`: danh sách cho phép theo luồng (hub của môi trường, admin directory, hộp thư kiểm tra, hộp thư liên kết, hub ứng viên, hộp thư nhân viên đang chuyển đổi), ngoài danh sách thì ném lỗi và ghi log; test đỏ: 'SPEC-4/AC-119', 'SPEC-4/AC-120', 'SPEC-4/AC-121', 'SPEC-2/AC-47' | SPEC-4/AC-119, SPEC-4/AC-120, SPEC-4/AC-121, SPEC-2/AC-47, DSN-1/RZ-36, DSN-1/RZ-82 | apps/api/src/google/impersonation-gate.ts, apps/api/src/google/google-flow.ts, apps/api/test/google/impersonation-gate.test.ts | TK-07, TK-10 |
| [ ] | TK-28 | Token Google theo scope: ký JWT delegation bằng IAM Credentials signJwt với danh tính WIF, scope khai báo ở một hằng duy nhất, token chỉ trong bộ nhớ, tùy chọn bỏ cache; cổng TK-27 chạy trước khi lấy token; test với máy chủ Google giả: 'SPEC-4/AC-27' hai request liên tiếp một lần lấy token | SPEC-4/AC-27, DSN-1/DEC-11, DSN-1/IC-03, DSN-1/RZ-82 | apps/api/src/google/token-provider.ts, apps/api/src/google/scopes.ts, apps/api/src/google/google-auth.service.ts, apps/api/src/google/google.module.ts, apps/api/test/google/token-provider.test.ts | TK-27 |
| [ ] | TK-29 | Bộ gửi cảnh báo qua Amazon SES bằng role IAM, tới `ops.mailbox`; lỗi gửi chỉ ghi log, không ném lên request; test với SES giả | DSN-1/DEC-13, DSN-1/CMP-10, DSN-1/RZ-87 | apps/api/src/alerts/alert-sender.ts, apps/api/src/alerts/alerts.module.ts, apps/api/test/alerts/alert-sender.test.ts | TK-07, TK-10 |
| [ ] | TK-30 | Khung CLI ops-cli (một điểm vào, đăng ký lệnh) và lệnh `alert-test`; exit 1 khi kênh SES lỗi; test đỏ: 'SPEC-4/AC-37' | SPEC-4/AC-37, DSN-1/API-94, DSN-1/CMP-18 | apps/api/src/ops-cli/main.ts, apps/api/src/ops-cli/alert-test.command.ts, apps/api/test/ops-cli/alert-test.test.ts | TK-29 |
| [ ] | TK-31 | Máy trạng thái bản phát hành, chiều đi tới (thuần, kho bản ghi tiêm vào): chạy staging, đưa lên production, kiểm live, chạy lại kiểm live, bản mới hơn qua kiểm live; từ chối các ô bị cấm của lưới; test đỏ: 'SPEC-4/AC-02', 'SPEC-4/AC-04', 'SPEC-4/AC-08', 'SPEC-4/AC-108', 'SPEC-4/AC-109', 'SPEC-4/AC-110', 'SPEC-4/AC-111' | SPEC-4/AC-02, SPEC-4/AC-04, SPEC-4/AC-08, SPEC-4/AC-108, SPEC-4/AC-109, SPEC-4/AC-110, SPEC-4/AC-111, DSN-1/API-97, DSN-1/DM-45 | apps/api/src/ops-cli/release/release-state.machine.ts, apps/api/test/ops-cli/release-state-forward.test.ts | TK-30 |
| [ ] | TK-32 | Máy trạng thái, rollback: `has_previous`, `is_previous`, `restored`, rollback từ live và từ live_check_failed, chỉ về bản trước, bản đầu tiên bị từ chối, deploy lại bản failed hoặc rolled_back bị từ chối; test đỏ: 'SPEC-4/AC-63', 'SPEC-4/AC-91', 'SPEC-4/AC-97', 'SPEC-4/AC-98', 'SPEC-4/AC-113', 'SPEC-4/AC-114', 'SPEC-4/AC-115', 'SPEC-4/AC-116', 'SPEC-4/AC-129', 'SPEC-4/AC-130', 'SPEC-4/AC-136', 'SPEC-4/AC-137' | SPEC-4/AC-63, SPEC-4/AC-91, SPEC-4/AC-97, SPEC-4/AC-98, SPEC-4/AC-113, SPEC-4/AC-114, SPEC-4/AC-115, SPEC-4/AC-116, SPEC-4/AC-129, SPEC-4/AC-130, SPEC-4/AC-136, SPEC-4/AC-137, DSN-1/RZ-79 | apps/api/src/ops-cli/release/release-state.machine.ts, apps/api/test/ops-cli/release-state-rollback.test.ts | TK-31 |
| [ ] | TK-33 | Kho bản ghi `release` trên PostgreSQL và lệnh `release-state` nhận run_id, release_id, event (ghi `digest`, `run_id`, `previous_release_id`, `rolled_back_once`); event bị lưới từ chối thì exit 1 và không đổi trạng thái | DSN-1/API-97, DSN-1/DM-36, DSN-1/DM-45 | apps/api/src/ops-cli/release/release.repository.ts, apps/api/src/ops-cli/release/release-state.command.ts, apps/api/src/ops-cli/main.ts, apps/api/test/ops-cli/release-state-command.test.ts | TK-22, TK-32 |
| [ ] | TK-34 | Khóa phát hành bền: `begin` (kind release, rollback, rerun_live_check), `heartbeat`, `end`, `abandon`; `begin` bị từ chối khi khóa còn heartbeat trong `release.lock_stale_after` hoặc (kind release) còn bản ở built, passed_staging, live_check_failed; tiếp quản khóa quá hạn; test đỏ: 'SPEC-4/AC-96', 'SPEC-4/AC-105', 'SPEC-4/AC-128' | SPEC-4/AC-96, SPEC-4/AC-105, SPEC-4/AC-128, DSN-1/RZ-78, DSN-1/DM-45 | apps/api/src/ops-cli/release/release-lock.repository.ts, apps/api/src/ops-cli/release/release-state.command.ts, apps/api/test/ops-cli/release-lock.test.ts | TK-33 |
| [ ] | TK-35 | Lệnh worker `live-check`: kiểm (1) `version` của DSN-1/API-90 bằng `version_id` của bản trong bảng `release`, (2) gọi DSN-1/API-03 không cookie phải 401, (3) `config.json` của web trỏ địa chỉ API của chính môi trường; cổng kiểm scope Gmail là một cổng tiêm vào (DSN-1/API-93 thuộc PLAN sau); in từng kiểm, exit 1 khi lỗi; test đỏ: 'SPEC-4/AC-06', 'SPEC-4/AC-07' | SPEC-4/AC-06, SPEC-4/AC-07, DSN-1/API-92 | apps/api/src/jobs/commands/live-check.ts, apps/api/src/jobs/commands/index.ts, apps/api/test/jobs/live-check.test.ts | TK-24, TK-25, TK-33 |
| [x] | TK-36 | Caddyfile: phục vụ file tĩnh web, proxy `/api` tới api, tự cấp chứng chỉ, chuyển HTTP sang HTTPS, header HSTS, giới hạn body từ biến môi trường; test Testcontainers Caddy với `localhost`: 'SPEC-4/AC-39' | SPEC-4/AC-39, DSN-1/DEC-08, DSN-1/CMP-16 | infra/caddy/Caddyfile, infra/tests/caddyfile.test.ts, infra/package.json, infra/tsconfig.json, infra/vitest.config.ts, pnpm-workspace.yaml, vitest.config.ts (gói `infra` mới để test hạ tầng import được testcontainers và chạy trong `pnpm test:unit`) | TK-04 |
| [ ] | TK-37 | Dockerfile một image (api, worker, ops-cli, web tĩnh, `RELEASE_VERSION` nạp lúc build) và Compose api, worker, web-static (chép web vào volume, sinh `config.json` từ cấu hình), caddy; log driver awslogs; test `docker compose config` kiểm api và worker cùng image | DSN-1/CMP-16, DSN-1/DM-36, DSN-1/DM-43 | infra/docker/Dockerfile, infra/docker/web-static-entrypoint.sh, infra/compose/docker-compose.yml, infra/tests/compose.test.ts | TK-25, TK-36 |
| [ ] | TK-38 | Script triển khai chạy trên EC2 qua SSM: chép toàn bộ tệp cấu hình của bản đó đè lên bản đang chạy, kéo image theo digest, `docker compose up`; script gọi `aws ssm send-command` dùng chung cho `release-state`, `live-check`; test đỏ: 'SPEC-4/AC-14' (giá trị sửa tay bị đè bằng giá trị trong version control) | SPEC-4/AC-14, DSN-1/RZ-80, DSN-1/DEC-09 | infra/scripts/remote-deploy.sh, infra/scripts/ssm-run.sh, infra/tests/remote-deploy.test.ts | TK-37 |
| [x] | TK-39 | Bước quét bí mật toàn bộ lịch sử bằng gitleaks (`fetch-depth: 0`), có phát hiện thì exit khác 0; test đỏ: 'SPEC-4/AC-15' commit chứa khóa riêng làm bước lỗi | SPEC-4/AC-15, DSN-1/RZ-81 | infra/scripts/secret-scan.sh, .gitleaks.toml, infra/tests/secret-scan.test.ts, vitest.config.ts (đăng ký project `infra`) | TK-03 |
| [ ] | TK-40 | Workflow `ci` cho push và pull request: lint, typecheck, `pnpm install --frozen-lockfile`, test:unit, secret-scan, Playwright ba engine và 375 px; test cấu trúc YAML | DSN-1/RZ-97, DSN-1/RZ-96, DSN-1/DEC-12 | .github/workflows/ci.yml, infra/tests/workflow-ci.test.ts | TK-05, TK-06, TK-39 |
| [ ] | TK-41 | Workflow `release` phần 1 (push lên main): config-check, `begin`, secret-scan, unit, build image một lần, push ECR, event `built`; mỗi job bắt đầu bằng `heartbeat`; job chạy khi bước trước lỗi hoặc bị hủy (`if: failure()` hoặc `cancelled()`) gọi `end`; không `concurrency`, không `continue-on-error`; config-check lỗi không build, không cảnh báo, không lấy khóa; test cấu trúc đỏ: 'SPEC-4/AC-12', 'SPEC-4/AC-117' | SPEC-4/AC-12, SPEC-4/AC-117, DSN-1/RZ-78, DSN-1/API-98 | .github/workflows/release.yml, infra/tests/workflow-release.test.ts | TK-09, TK-34, TK-38, TK-39, TK-40 |
| [ ] | TK-42 | Workflow `release` phần 2: deploy staging qua SSM, bộ cô lập, UI e2e, smoke test (bước smoke gọi script do PLAN sau cấp); mỗi bước `needs` bước trước, bước lỗi dừng chuỗi, đặt `failed` và gửi đúng một cảnh báo; job production `needs` mọi job staging; test cấu trúc đỏ: 'SPEC-4/AC-05' | SPEC-4/AC-05, DSN-1/RZ-77, DSN-1/RZ-90, DSN-1/API-98 | .github/workflows/release.yml, infra/tests/workflow-release.test.ts | TK-41 |
| [ ] | TK-43 | Workflow `release` phần 3: deploy production đúng digest đã qua staging trong cùng run, chạy `live-check`; kiểm lỗi thì event đặt `live_check_failed`, cảnh báo, dừng, không rollback tự động; `end` ở job cuối; test cấu trúc đỏ: 'SPEC-4/AC-64', 'SPEC-4/AC-06', 'SPEC-4/AC-07', 'SPEC-4/AC-97' | SPEC-4/AC-06, SPEC-4/AC-07, SPEC-4/AC-64, SPEC-4/AC-97, DSN-1/RZ-78, DSN-1/API-98 | .github/workflows/release.yml, infra/tests/workflow-release.test.ts | TK-35, TK-42 |
| [ ] | TK-44 | Workflow `rollback` và `rerun-live-check` (`workflow_dispatch`, environment production): `begin` kind tương ứng, rollback lấy bản trước và cấu hình theo git SHA của nó, chạy `live-check`, `end` cả khi lỗi hay hủy; test cấu trúc YAML | DSN-1/RZ-79, DSN-1/API-99 | .github/workflows/rollback.yml, .github/workflows/rerun-live-check.yml, infra/tests/workflow-rollback.test.ts | TK-34, TK-43 |
| [x] | TK-45 | Mẫu chính sách IAM (chỗ trống cho id tài khoản và tên môi trường, không điền id thật): role EC2 mỗi môi trường chỉ RDS, SSM prefix `/<env>/`, SES, log, đĩa tạm của môi trường mình và không có `rds:DeleteDBSnapshot`, `rds:ModifyDBInstance`, `rds:DeleteDBInstance`; role OIDC GitHub chỉ ECR push và `ssm:SendCommand` tới EC2 của môi trường; test phân tích JSON: 'SPEC-4/AC-22', 'SPEC-4/AC-45', 'SPEC-4/AC-81' | SPEC-4/AC-22, SPEC-4/AC-45, SPEC-4/AC-81, DSN-1/RZ-92, DSN-1/DM-42, DSN-1/RZ-81 | infra/aws/iam/ec2-role-policy.json, infra/aws/iam/github-oidc-role-policy.json, infra/tests/iam-policies.test.ts, vitest.config.ts (đăng ký project `infra`) | TK-03 |
| [ ] | TK-46 | CẦN OWNER: tệp cấu hình hai môi trường `infra/config/staging.yaml` và `infra/config/production.yaml` qua `config-check`; owner cấp các giá trị không được suy ra (`ops.mailbox`, origin web mỗi môi trường, `release.lock_stale_after` sau khi đo ở staging, hộp thư kiểm tra, danh sách admin directory); khóa có mặc định trong DSN-1 (giới hạn byte, `company.timezone`) điền theo DSN-1 | DSN-1/DM-37, DSN-1/RZ-77 | infra/config/staging.yaml, infra/config/production.yaml, infra/tests/config-files.test.ts | TK-09, TK-07 |
| [ ] | TK-47 | CẦN OWNER (quyền AWS): sổ tay dựng staging và production tách hẳn: EC2 (Docker, agent SSM, auto-recovery), RDS PostgreSQL (backup 35 ngày, PITR, deletion protection, final snapshot), tham số SSM `/<env>/settings` và `/<env>/secrets`, log group 90 ngày, danh tính SES gửi, repo ECR kèm chính sách vòng đời giữ digest bản live và bản trước, OIDC GitHub, tạo role DB api và role dọn audit có LOGIN; kết thúc bằng danh sách kiểm 'SPEC-4/AC-01' không mục nào dùng chung; test: JSON lifecycle hợp lệ | SPEC-4/AC-01, DSN-1/RZ-77, DSN-1/DM-42, DSN-1/DM-43, DSN-1/DEC-01, DSN-1/DEC-04, DSN-1/RSK-01 | infra/aws/provisioning.md, infra/aws/ecr-lifecycle.json, infra/tests/ecr-lifecycle.test.ts | TK-45, TK-46 |
| [ ] | TK-48 | CẦN OWNER (quyền Google Cloud và Workspace admin): sổ tay WIF mỗi môi trường chỉ tin role EC2 của môi trường đó, service account, quyền Service Account Token Creator, delegation theo scope của hằng TK-28; bước kiểm tay 'SPEC-4/AC-17' workload khác bị từ chối | SPEC-4/AC-17, DSN-1/RZ-82, DSN-1/RSK-04 | infra/gcp/wif-setup.md | TK-28, TK-47 |
| [ ] | TK-49 | CẦN OWNER (quyền admin GitHub): GitHub Environments `staging`, `production` (production cần người duyệt), branch protection `main` chỉ merge qua pull request, bắt buộc review code owner và job unit pass, cấm force push và xóa nhánh; `.github/CODEOWNERS` cho `infra/config/` và `.github/workflows/` (người do owner chỉ định); cấu hình dạng JSON áp bằng `gh api`; test đỏ: 'SPEC-4/AC-58' | SPEC-4/AC-58, DSN-1/RZ-80, DSN-1/RZ-97, DSN-1/DEC-09 | .github/CODEOWNERS, infra/github/branch-protection.json, infra/github/apply-settings.sh, infra/tests/branch-protection.test.ts | TK-40 |

## 8. Notes

Ràng buộc của máy kiểm cần biết trước khi đọc kết quả `check`: T05 đòi mọi AC của mọi SPEC cha của DSN-1 có task trong một PLAN con. PLAN-1 chỉ ghi AC mà task nền thực sự làm pass (SPEC-4/AC-01, rồi số hiệu AC của SPEC-4: 02, 04, 05, 06, 07, 08, 12, 13, 14, 15, 16, 17, 22, 27, 37, 39, 40, 45, 47, 48, 58, 63, 64, 81, 91, 95, 96, 97, 98, 105, 108, 109, 110, 111, 113 tới 117, 119, 120, 121, 128 tới 130, 136, 137; thêm SPEC-1/AC-110 và SPEC-2/AC-47). Mọi AC còn lại thuộc hành vi của PLAN sau; T05 sẽ còn báo cho chúng cho đến khi các PLAN đó được viết, và không được lấp bằng cách gán AC cho task không làm chúng pass.

Quy ước thực hiện (lựa chọn nhỏ chưa có trong DSN-1, không tạo DEC vì không phải câu hỏi cho owner; đổi được mà không đổi hành vi):
- Bộ chạy migration là một runner nhỏ đọc tệp SQL đánh số trong `apps/api/src/db/migrations/` và ghi bảng `schema_migration`; truy cập dữ liệu dùng driver `pg`. Thư viện cron cho worker chọn ở TK-25. Tên role DB (api, dọn audit) chọn ở TK-18 và được cấp LOGIN ở TK-47.
- Một image duy nhất (DSN-1/RZ-77, DSN-1/DM-36) chứa cả web tĩnh; Caddy nhận web qua volume do service `web-static` chép ra (TK-37).
- `pnpm test:unit` chạy toàn bộ Vitest, gồm các test cần Docker (Testcontainers); bộ cô lập alias của DSN-1/RZ-90 là một thư mục test riêng `apps/api/test/isolation`, do PLAN sau thêm và job staging của TK-42 gọi.
- `.skyline/config.json` hiện không có khóa nào khai báo lệnh test; ba script `typecheck`, `test:unit`, `test:e2e` ở TK-01, TK-03, TK-05 là tên đã giao cho PLAN này.
- Test của task pipeline (TK-40 tới TK-44) kiểm cấu trúc YAML (thứ tự `needs`, không `continue-on-error`, không `concurrency`, có `end` khi lỗi); chạy thật chỉ xảy ra ở lần phát hành staging đầu tiên.
- Phần tên người cụ thể của SPEC-4/AC-95 không có luật máy, do review kiểm.

Task cần owner (cột Task ghi "CẦN OWNER"): TK-46 (giá trị cấu hình), TK-47 (AWS), TK-48 (Google Cloud và Workspace), TK-49 (GitHub). Quyết định hoặc dữ liệu mở cần owner trước khi các task liên quan xong:
- `release.lock_stale_after` không có mặc định (DSN-1/DM-45); giá trị chốt sau khi đo thời gian dài nhất giữa hai lần gọi `release-state` của một run ở staging; TK-46 chỉ hoàn tất sau đó.
- Địa chỉ gửi (From) của thư cảnh báo SES: DSN-1/DEC-13 chỉ nêu SES, role IAM của EC2 và địa chỉ nhận `ops.mailbox`; SES đòi danh tính gửi đã xác minh nhưng DSN-1 và SPEC-4 không nêu địa chỉ đó. TK-29 và TK-47 cần owner nói địa chỉ hoặc tên miền gửi.
- Người được đặt trong `.github/CODEOWNERS` (DSN-1/RZ-80) và người duyệt environment production (TK-49).
- Nhà cung cấp giám sát bên ngoài (DSN-1/DEC-15, spike) và alias thử nghiệm mang dấu test (DSN-1/RSK-07): ngoài phạm vi PLAN-1, cần owner quyết trước PLAN chứa chúng.

Điểm chưa phủ: `scope-check` (DSN-1/API-93) chưa có, nên `live-check` ở TK-35 nhận cổng kiểm scope Gmail được tiêm; không bản phát hành production thật nào được coi là đạt kiểm live trước khi một PLAN sau nối cổng này với kiểm scope thật (SPEC-4/AC-92, SPEC-4/AC-123, SPEC-4/AC-124 chưa được task nào của PLAN-1 phủ vì cần Google thật). Ma trận phiên bản trình duyệt của SPEC-4/AC-107 chưa có cơ chế (DSN-1/RZ-96 đã nêu). Nhật ký xóa dòng audit theo múi giờ công ty (DSN-1/RZ-19) là việc của job dọn ở PLAN sau; TK-18 chỉ dựng bảng, trigger, role và `append`.
