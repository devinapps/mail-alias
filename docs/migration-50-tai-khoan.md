# Chuyển dữ liệu 50 tài khoản từ app cũ sang app mới (không gồm SSO)

Phạm vi theo quyết định của owner (SRC-132#L21): chuyển dữ liệu trước, hoãn SSO. `alias-mail.inapps.net` vẫn ở hệ cũ (Lambda, CloudFront) làm nhà cung cấp OIDC cho danh tính `.doc@`; app mới chạy trên `mailalias.inapps.technology` (máy `stg-code`, thư mục `/opt/mail-alias`). DSN-4 giữ draft.

Đây là bản nháp chưa chạy lần nào. Mỗi bước ghi dữ liệu thật (cơ sở dữ liệu production, Google Workspace) cần owner xác nhận riêng.

## Đã xác minh
- Bảng DynamoDB `alias-mail-aliases` (ap-southeast-1, cùng tài khoản AWS 679966165411) có đúng **50** bản ghi (đếm chỉ đọc, 2026-11-30). Các bảng liên quan: `alias-mail-hubs`, `alias-mail-sessions`, `alias-mail-shared`.
- App mới đang chạy trên `stg-code` bằng image `mail-alias:current` = commit `5473d3de6`. Mã app và migration của `main` hiện tại không khác bản này (82 tệp khác nhau đều là `specs/`, `fixtures/`, `.skyline/`).
- Các lệnh có sẵn trong `apps/api/src/ops-cli`: `hash-format-report`, `migrate-accounts --prepare|--apply`, `migrate --preview|--apply`, `migrate-mail-state`. Biến môi trường đọc app cũ: `LEGACY_AWS_REGION`, `LEGACY_ALIASES_TABLE` (mặc định `alias-mail-aliases`), `LEGACY_DYNAMODB_ENDPOINT` (chỉ để thử).

## Đã kiểm trên server và dữ liệu thật (2026-11-30, chỉ đọc)
- Image `mail-alias:current` có `dist/ops-cli` với `main.js`, `migrate/`, `migrate-accounts.command.js`, `migrate-mail-state.command.js`, `legacy/` (đủ các lệnh cần).
- `secrets.env` chỉ có `POSTGRES_PASSWORD`, `SIGNING_KEY`, `DB_OWNER_PASSWORD`, `DB_API_PASSWORD`, `DB_AUDIT_PASSWORD`. **Không có `LEGACY_AWS_REGION`** (và compose cũng không đặt `AWS_REGION`), nên đọc DynamoDB cũ sẽ thiếu region.
- Vai trò `mailalias-production-ec2` (instance profile của `stg-code`) chỉ cho `ssm:GetParameter` trên `/production/*`, `kms:Decrypt`; có Deny một số hành động RDS và `ssm:PutParameter`. **Không có quyền DynamoDB**, nên `hash-format-report`, `migrate-accounts` và `migrate` chạy trên server sẽ bị từ chối khi đọc `alias-mail-aliases`. Cách xử lý (owner chọn): thêm quyền đọc (`dynamodb:Scan`, `dynamodb:DescribeTable`) trên bốn bảng `alias-mail-*` vào vai trò đó, hoặc xuất dữ liệu cũ ra tệp rồi đưa vào.
- Dữ liệu `alias-mail-aliases` (50 dòng, không đọc `password_hash`): cả 50 có `alias_email`, `display_name`, `hub_account`; 14 có `calendar_id`; 4 có `is_admin = true`; 2 có `doc_account` (danh tính `.doc@`, dành cho giai đoạn SSO). **Không dòng nào có `disabled`, `state`, `status`, `cleanup_pending`, `cleanup_leftover` hay `must_change_password`**, nên mọi alias được xem là `enabled` và các "giả định" về tên thuộc tính trạng thái trong `old-app.reader.ts` không gây sai lệch với dữ liệu hiện có.
- Bảng `alias-mail-hubs` (khóa `hub_email`, thuộc tính `enabled`, `alias_count`, `capacity`) có 4 hub: `dev.personal@inapps.net` (30/30), `dev@inapps.net` (14/30), `hoa.tran@inapps.net` (3/30), và `anh.huynh@inapps.net` (0/30, `enabled = false`). Alias chỉ trỏ tới 3 hub đầu. Mã đọc hiện lấy hub từ `hub_account` của alias nên **không chuyển hub `anh.huynh@inapps.net`** (hub tắt, không có alias); nếu muốn giữ hub này thì cần sửa mã.

## Chưa xác minh, cần người có quyền kiểm trước khi chạy
4. Thứ tự giữa `migrate-accounts` (DSN-1/RZ-20, chép `password_hash`, `state`, `must_change_password`) và `migrate` (DSN-1/RZ-43, INSERT hub và account, giữ chỗ, chạy probe) chưa rõ: cả hai tạo bản ghi `account`, và `migrate-accounts --prepare` báo `already_exists` nếu `migrate` đã chạy. Cần xem `migrate.service.ts` hoặc hỏi người viết trước khi chạy cả hai.
5. `migrate --apply` gọi Google thật (tạo nhóm, send-as, hai thư thử cho từng alias, DSN-1/RZ-28). Cần xác nhận cấu hình Google production (`directory_admin`, `service_account`, `probe_mailboxes`) đủ cho 50 alias, và hạn mức Google.

## Chuẩn bị (trước mọi thay đổi)
1. Sao lưu cơ sở dữ liệu production `mailalias` (snapshot RDS hoặc `pg_dump` theo cách hiện có).
2. Bật Point-in-Time Recovery hoặc xuất bốn bảng DynamoDB `alias-mail-*` (chỉ đọc, giữ nguyên hệ cũ), và bản sao S3 `alice-mail-data`.
3. Ghi lại digest và tag image hiện tại để quay lại (`mail-alias:prev-…` đã có).
4. Thông báo cho 50 người dùng cửa sổ chuyển, vì mật khẩu và phiên có thể đổi (RZ-20: không chép phiên).

## Các bước (mỗi bước dừng chờ owner)
1. **Báo cáo định dạng băm** (chỉ đọc): `ops-cli hash-format-report`. Kỳ vọng ra số lượng theo từng định dạng; nếu có định dạng lạ thì dừng.
2. **Danh sách cần xử lý** (chỉ đọc): `ops-cli migrate-accounts --prepare`. Xử lý hết mục trùng, tên hiển thị rỗng hay dài, alias không hub, hub thiếu trước khi đi tiếp.
3. **Xem trước** (chỉ đọc): `ops-cli migrate --preview`. Đối chiếu số hub và alias với 50.
4. **Áp dụng** (ghi dữ liệu thật, Google thật), theo SRC-133:
   1. `ops-cli migrate --apply`: tạo hub, 46 alias (trạng thái chờ thiết lập, kèm băm) và chạy kiểm ready.
   2. `ops-cli migrate-accounts --prepare --skip-existing` (chỉ đọc) rồi `ops-cli migrate-accounts --apply --skip-existing`: chép các tài khoản còn thiếu, tức 4 admin; alias đã có thì bỏ qua thay vì báo `already_exists`. Cờ `--skip-existing` là bản thêm ở `fix(SPEC-1/AC-44)`; hành vi mặc định không đổi.
   Cả hai lệnh chạy lại an toàn (idempotent theo địa chỉ). Cần image đã chứa cờ này (build lại và deploy, xem bước chuẩn bị).
5. **Trạng thái thư**: `ops-cli migrate-mail-state` trước khi bật đồng bộ mail (SPEC-3/R-31).
   **Bài học lần chạy 2026-11-30:** `migrate --apply` chuyển alias sang `enabled`, và worker lập tức đồng bộ thư của chúng, tạo dòng trạng thái sai (chưa đọc, spam không vào `imported`); `migrate-mail-state` giữ nguyên dòng đã có nên không sửa được. Lần sau **dừng `mail-alias-worker-1` trước `migrate --apply`** và chỉ bật lại sau `migrate-mail-state`. Lệnh lấy metadata Gmail nay theo lô 25 thư, nghỉ 600ms, thử lại theo `Retry-After` (commit `07fb121`); với hộp thư lớn (hub có 6.000 thư) vẫn có thể gặp 429 sau nhiều phút, chạy lại là an toàn (idempotent).
6. **Kiểm tra**: đăng nhập thử vài alias, xem hộp thư, hai thư thử probe; đối chiếu số tài khoản trong PostgreSQL với 50.

## Quay lại
- Hệ cũ không bị đổi bởi các lệnh trên (đọc DynamoDB chỉ đọc); người dùng vẫn dùng được hệ cũ.
- Hoàn tác dữ liệu mới: khôi phục snapshot cơ sở dữ liệu đã chụp ở bước chuẩn bị; Google group và send-as đã tạo cần gỡ theo danh sách của lệnh `migrate`.

## Việc hoãn (SSO)
- Không chuyển `alias-mail.inapps.net` sang app mới cho tới khi OIDC provider và danh tính `.doc@` có mã (SPEC-10, SPEC-11, DSN-4).
- Danh tính `.doc@` của hệ cũ vẫn do hệ cũ quản lý; alias bị xóa ở app mới trong thời gian này để sót tài khoản `.doc@` ở Google, cần xử lý tay hoặc hoãn xóa alias.
