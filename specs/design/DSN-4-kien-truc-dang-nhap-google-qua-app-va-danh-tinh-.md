---
id: DSN-4
title: Kiến trúc đăng nhập Google qua app và danh tính alias
version: 0.1.0
status: draft
owner: HoaNguyen
risk: high
review:
parent: [SPEC-10@0.1.0, SPEC-11@0.1.0]
supersedes:
approved_by:
approved_at:
approved_hash:
---

# DSN-4: Kiến trúc đăng nhập Google qua app và danh tính alias

<!-- Skyline DESIGN: how the SPEC is built. Every rule of the parent SPEC gets an RZ row, every data field a DM row. Decisions list options; the owner chooses and the choice cites the owner's words (SRC). -->

## 1. Scope

Kiến trúc cho danh tính Google của alias (SPEC-10) và cho việc app làm nhà cung cấp đăng nhập OpenID Connect rồi mở file trong Google (SPEC-11), xây trên DSN-1: Google client và Directory (DSN-1/CMP-05), Auth và phiên (DSN-1/CMP-02), guard phiên và vai trò (DSN-1/CMP-14), audit (DSN-1/CMP-11), PostgreSQL (DSN-1/CMP-15), lệnh vận hành (DSN-1/CMP-18), kho bí mật SSM (DSN-1/DEC-10). Dùng lại kiểm quyền, thẻ chủ và thư mục gốc của Drive (DSN-3/CMP-02, DSN-3/CMP-03, DSN-3/CMP-04). Phần giao diện lấy từ mockup đã duyệt SRC-115. Mục tiêu cắt chuyển: app mới chạy trên alias-mail.inapps.net với issuer, đường dẫn endpoint, client id và secret của app cũ (SPEC-11/R-23).

## 2. Components

| Code | Component | Responsibility | Path |
| --- | --- | --- | --- |
| CMP-01 | OIDC provider | Dựng `oidc-provider` mount ở `/oidc` và `/.well-known/openid-configuration`: discovery, authorize, token, userinfo, JWKS; cấu hình một client, PKCE S256 bắt buộc, chỉ RS256, chỉ grant authorization_code; kiểm trước yêu cầu authorize; grant authorization_code tự đăng ký để theo thứ tự kiểm của SPEC-11/R-03; cầu nối interaction đọc phiên SSO | apps/api/src/sso/provider |
| CMP-02 | OIDC storage adapter | Adapter PostgreSQL cho `oidc-provider`: mã ủy quyền, access token, interaction, grant; đổi mã nguyên tử; ghi cột account_id để hủy theo alias | apps/api/src/sso/oidc-adapter |
| CMP-03 | Open ticket service | Cấp ticket mở, đổi ticket nguyên tử, tạo phiên SSO; chỉ nhận alias, từ chối admin | apps/api/src/sso/open-ticket |
| CMP-04 | SSO session cookie | Đọc và đặt cookie phiên SSO đúng thuộc tính; chỉ đọc đúng tên, lấy cookie đầu tiên | apps/api/src/sso/sso-session |
| CMP-05 | Signing key store | Nạp khóa ký riêng và client secret từ SSM, tính kid RFC 7638, chọn khóa ký theo lịch, xuất JWKS công khai, báo lỗi chỉ nêu vị trí | apps/api/src/sso/signing-keys |
| CMP-06 | Open file service | `POST /api/sso/open`: kiểm quyền file như đọc, đồng ý lộ địa chỉ, tạo danh tính khi cần, cấp quyền theo vai trò, dựng đích, cấp ticket | apps/api/src/sso/open-file |
| CMP-07 | New doc service | Tạo Doc hay Sheet mới do hub sở hữu cho alias rồi chuyển sang CMP-06 | apps/api/src/sso/new-doc |
| CMP-08 | Identity service | Suy địa chỉ danh tính, tạo, nhận ra, kiểm own_identity, xử lý hạn mức, gỡ khi xóa alias; một chỗ duy nhất ghi `account.identity_*` | apps/api/src/identity |
| CMP-09 | Identity adoption command | Lệnh vận hành `identity-adopt` nhận lại danh tính app cũ: xem trước, áp dụng, báo cáo | apps/api/src/ops-cli/identity |
| CMP-10 | Grant ledger và revoker | Ghi mỗi quyền đã cấp cho danh tính vào sổ; thu hồi theo alias và file; chạy ở mọi điểm app đổi quyền của alias | apps/api/src/identity/grants |
| CMP-11 | SSO error pages | Trang HTML lỗi của các endpoint SSO (yêu cầu không hợp lệ, ticket không hợp lệ, không đủ điều kiện, phiên hết hạn) có nút "Về app", không bao giờ chuyển hướng lỗi | apps/api/src/sso/error-pages |
| CMP-12 | Web mở trong Google | Nút Mở trong Google kèm nhãn địa chỉ, hộp đồng ý, hộp thoại lỗi, link mở tay, theo SRC-115 | apps/web/src/drive/open-in-google |
| CMP-13 | Runbook SSO | Runbook hồ sơ SSO trong Google Admin, thay khóa ký, cắt chuyển và chạy thử staging | infra/ops/sso-runbook.md |

## 3. Data mapping

Migration `apps/api/src/db/migrations/0052_sso_identity.sql`, chỉ thêm, không sửa hay xóa gì đã có.

| Code | Spec field | Storage | Notes |
| --- | --- | --- | --- |
| DM-01 | SPEC-10/DF-01 | PostgreSQL `account.identity_address` (text NULL, UNIQUE, CHECK identity_address = lower(btrim(identity_address))) | Chỉ CMP-08 ghi; NULL tới khi tạo hay nhận lại (SPEC-10/R-02, SPEC-10/R-07) |
| DM-02 | SPEC-10/DF-02 | PostgreSQL `account.identity_created_at` (timestamptz NULL, CHECK (identity_address IS NULL) = (identity_created_at IS NULL)) | Giờ tạo hay giờ nhận lại, ghi cùng DM-01 |
| DM-03 | SPEC-11/DF-01 | PostgreSQL `sso_open_ticket.account_id` (uuid NOT NULL, FK → account ON DELETE CASCADE) | Cố định lúc cấp; bảng có `token_hash bytea PRIMARY KEY` (SHA-256 của ticket), `redeemed_at timestamptz NULL` |
| DM-04 | SPEC-11/DF-02 | PostgreSQL `sso_open_ticket.file_id` (text NOT NULL) | Cố định lúc cấp |
| DM-05 | SPEC-11/DF-03 | PostgreSQL `sso_open_ticket.destination` (text NOT NULL) | Đã qua kiểm của SPEC-11/R-15; request đổi ticket không có tham số đích |
| DM-06 | SPEC-11/DF-04 | PostgreSQL `sso_open_ticket.issued_at` (timestamptz NOT NULL) | Hạn tính từ đây, tới mili giây (SPEC-11/R-08) |
| DM-07 | SPEC-11/DF-05 | PostgreSQL `sso_session.account_id` (uuid NOT NULL, FK → account ON DELETE CASCADE) | Bảng có `token_hash bytea PRIMARY KEY`; lấy từ ticket đã đổi |
| DM-08 | SPEC-11/DF-06 | PostgreSQL `sso_session.issued_at` (timestamptz NOT NULL) | Hạn 300 giây tính từ đây (SPEC-11/R-09) |
| DM-09 | SPEC-11/DF-13 | PostgreSQL `sso_session.file_id` (text NOT NULL) | Để bản ghi audit của authorize nêu file (SPEC-11/R-22) |
| DM-10 | SPEC-11/DF-07 | PostgreSQL `oidc_model.payload` (jsonb) khóa `accountId` của dòng `model = 'AuthorizationCode'` | `accountId` là địa chỉ danh tính lấy từ phiên SSO; bảng `oidc_model(model text, id text, payload jsonb NOT NULL, account_id uuid NULL FK → account ON DELETE CASCADE, expires_at timestamptz NOT NULL, consumed_at timestamptz NULL, created_at timestamptz NOT NULL, PRIMARY KEY (model, id))` |
| DM-11 | SPEC-11/DF-08 | PostgreSQL `oidc_model.created_at` của dòng AuthorizationCode | Tuổi mã tính từ đây tới mili giây (SPEC-11/R-03) |
| DM-12 | SPEC-11/DF-09 | PostgreSQL `oidc_model.payload` khóa `codeChallenge` kèm `codeChallengeMethod = 'S256'` | |
| DM-13 | SPEC-11/DF-10 | PostgreSQL `oidc_model.payload` khóa `nonce` | Chỉ có khi Google gửi |
| DM-14 | SPEC-11/DF-11 | PostgreSQL `sso_open_ack.account_id` (uuid NOT NULL, FK → account ON DELETE CASCADE) | PRIMARY KEY (account_id, file_id) |
| DM-15 | SPEC-11/DF-12 | PostgreSQL `sso_open_ack.file_id` (text NOT NULL) | Kèm `acknowledged_at timestamptz NOT NULL` |
| DM-16 | SPEC-11/R-14 | PostgreSQL `identity_file_grant(account_id uuid FK → account ON DELETE CASCADE, file_id text, permission_id text NOT NULL, role text NOT NULL, granted_at timestamptz NOT NULL, PRIMARY KEY (account_id, file_id))` | Sổ quyền đã cấp cho danh tính, để thu hồi theo alias và file (CMP-10); không là trường của SPEC, là chỗ lưu cho rule SPEC-11/R-14 |

## 4. Interfaces

| Code | Operation | Input | Output | Errors | Covers |
| --- | --- | --- | --- | --- | --- |
| API-01 | `GET /.well-known/openid-configuration` (công khai, không xác thực) | fixtures/sso-discovery.request.json | fixtures/sso-discovery.response.json | 503 SSO_NOT_CONFIGURED khi issuer hay client chưa cấu hình, fixtures/sso-discovery.unconfigured.response.json (SPEC-11/R-01) | SPEC-11/R-01, SPEC-11/R-22, SPEC-11/R-23 |
| API-02 | `GET /oidc/jwks.json` (công khai) | fixtures/sso-jwks.request.json | fixtures/sso-jwks.response.json | 503 SSO_KEY_UNAVAILABLE khi khóa không dùng được, fixtures/sso-jwks.unavailable.response.json (SPEC-11/R-20) | SPEC-11/R-19, SPEC-11/R-20, SPEC-11/R-21, SPEC-11/R-22 |
| API-03 | `GET /oidc/authorize` (công khai, cần cookie phiên SSO) | fixtures/sso-authorize.request.json | 302 tới callback kèm mã, fixtures/sso-authorize.response.json | 400 trang lỗi không chuyển hướng, fixtures/sso-authorize.invalid.response.json (SPEC-11/R-02); 403 trang "không đủ điều kiện", fixtures/sso-authorize.not-eligible.response.json (SPEC-11/R-06); phiên SSO quá 300 giây cũng 400 trang lỗi (SPEC-11/R-09) | SPEC-11/R-02, SPEC-11/R-06, SPEC-11/R-09, SPEC-11/R-10, SPEC-11/R-22, SPEC-11/F-01, SPEC-11/F-05 |
| API-04 | `POST /oidc/token` (công khai, xác thực client) | fixtures/sso-token.request.json | 200, fixtures/sso-token.response.json, kèm Cache-Control no-store | 401 invalid_client, fixtures/sso-token.invalid-client.response.json (SPEC-11/R-03); 400 invalid_grant, fixtures/sso-token.invalid-grant.response.json (SPEC-11/R-03); 503 SSO_KEY_UNAVAILABLE (SPEC-11/R-20) | SPEC-11/R-03, SPEC-11/R-04, SPEC-11/R-10, SPEC-11/R-20, SPEC-11/R-22, SPEC-11/F-01 |
| API-05 | `GET /oidc/userinfo` (công khai, bearer token do app cấp) | fixtures/sso-userinfo.request.json | 200, fixtures/sso-userinfo.response.json, no-store | 401 invalid_token, fixtures/sso-userinfo.invalid-token.response.json (SPEC-11/R-05) | SPEC-11/R-05, SPEC-11/R-22 |
| API-06 | `POST /api/sso/open` (phiên alias) | fixtures/sso-open.request.json; trường `acknowledged` true sau khi alias đồng ý trong hộp đồng ý | 200 `ready` kèm `openUrl`, fixtures/sso-open.response.json; 200 `consent_required` kèm địa chỉ, tên file và tên chủ, fixtures/sso-open.consent-required.response.json | 404 NOT_FOUND cùng một thân cho mọi file không qua SPEC-11/R-13, fixtures/sso-open.not-found.response.json (SPEC-11/R-13); 409 SHARING_DISABLED, fixtures/sso-open.sharing-disabled.response.json (SPEC-11/R-17); 409 IDENTITY_CAP_REACHED, fixtures/sso-open.cap-reached.response.json (SPEC-10/R-06); 422 IDENTITY_NOT_DERIVABLE, fixtures/sso-open.not-derivable.response.json (SPEC-10/R-01); 409 IDENTITY_ADDRESS_TAKEN, fixtures/sso-open.occupied.response.json (SPEC-10/R-05); 503 SSO_UNAVAILABLE, fixtures/sso-open.sso-unavailable.response.json (SPEC-11/R-17); 403 ADMIN_HAS_NO_MAILBOX, fixtures/sso-open.admin.response.json (SPEC-1/R-16) | SPEC-10/R-02, SPEC-10/R-04, SPEC-10/R-05, SPEC-10/R-06, SPEC-11/R-08, SPEC-11/R-13, SPEC-11/R-14, SPEC-11/R-15, SPEC-11/R-17, SPEC-11/R-18, SPEC-11/F-01, SPEC-11/F-05, SPEC-11/F-06 |
| API-07 | `GET /oidc/open?ticket=` (công khai; đặt cookie phiên SSO, chuyển tới trang chọn tài khoản của Google) | fixtures/sso-ticket.request.json | 302, fixtures/sso-ticket.response.json, Set-Cookie đúng thuộc tính của SPEC-11/R-09 | 400 trang "ticket không hợp lệ" cùng một câu cho ticket không tồn tại, đã dùng hay hết hạn, fixtures/sso-ticket.invalid.response.json (SPEC-11/R-08) | SPEC-11/R-08, SPEC-11/R-09, SPEC-11/R-10, SPEC-11/R-15, SPEC-11/R-22, SPEC-11/F-01, SPEC-11/F-05 |
| API-08 | `POST /api/sso/new-doc` (phiên alias) | fixtures/sso-new-doc.request.json | 200, fixtures/sso-new-doc.response.json, cùng dạng `openUrl` như API-06 | 409 QUOTA_EXCEEDED, fixtures/sso-new-doc.quota.response.json (SPEC-9/R-08); các lỗi của API-06 | SPEC-11/R-16, SPEC-11/F-04 |
| API-09 | `GET /api/sso/identity` (phiên alias) | fixtures/sso-identity.request.json | 200 `identityAddress`, fixtures/sso-identity.response.json; 200 `identityAddress: null` khi không suy ra được, fixtures/sso-identity.not-derivable.response.json | 401 khi không có phiên | SPEC-10/R-01, SPEC-11/R-18 |
| API-10 | Lệnh ops `identity-adopt --preview\|--apply` (CMP-09, chạy trên máy Operator như các lệnh `migrate`, DSN-1/API-96) | fixtures/identity-adopt.request.json | fixtures/identity-adopt.response.json: báo cáo nhận lại gồm danh tính đã ghi, bị bỏ qua kèm lý do, không đổi kèm ghi chú | exit 1 kèm báo cáo các alias đã ghi trước lỗi, fixtures/identity-adopt.partial.response.json (SPEC-10/R-07); thiếu `DATABASE_URL`, `CONFIG_FILE` hay `LEGACY_AWS_REGION` thì exit 1 (DSN-1/IC-07) | SPEC-10/R-07, SPEC-10/R-10, SPEC-10/F-03 |
| API-11 | Hàm nội bộ `revokeIdentityGrants(accountId, fileId?, cause)` (CMP-10) | fixtures/identity-revoke.request.json | fixtures/identity-revoke.response.json | lỗi Google thì giữ dòng sổ, báo vận hành, thử lại ở lượt đối soát | SPEC-11/R-14, SPEC-11/R-22 |
| API-12 | Hàm nội bộ `removeIdentity(aliasAddress, recordedIdentity)` (CMP-08, bước dọn của SPEC-2/R-09) | fixtures/identity-remove.request.json | fixtures/identity-remove.response.json | kết quả một phần nêu tài khoản còn sót và chuyển alias sang clean-up pending, fixtures/identity-remove.partial.response.json (SPEC-10/R-08) | SPEC-10/R-08, SPEC-10/F-04 |

## 5. Rule realization

| Code | Spec rule | Component | Enforcement |
| --- | --- | --- | --- |
| RZ-01 | SPEC-10/R-01 | CMP-08 | Hàm thuần `deriveIdentityAddress(alias)`: trim và lower; khớp biểu thức địa chỉ; tên miền phải bằng cấu hình `identity.domain` (inapps.net); phần trước @ kết thúc bằng `.doc` thì trả null; ngược lại `<phần trước @>.doc@<domain>`. Null thì API-06 trả 422 IDENTITY_NOT_DERIVABLE và API-09 trả `identityAddress: null`. Không đoạn mã nào ghi vào `account.address` hay gọi Directory cho địa chỉ alias; CHECK DM-01 giữ chữ nhỏ. Viết mới theo SPEC, không chép mã app cũ (IC-02) |
| RZ-02 | SPEC-10/R-02 | CMP-06, CMP-08 | Thứ tự cố định trong `openFile`: (1) kiểm quyền file (RZ-23); (2) kiểm đồng ý (RZ-28); (3) `account.identity_address` NULL thì suy địa chỉ (RZ-01) rồi tạo trong OU `/cloud-identity-only` (body `insertUser` mang `recoveryEmail` là địa chỉ alias và `externalIds` kiểu custom có `customType` cố định, giá trị id alias, DEC-06, để danh tính tạo dở chừng vẫn nhận ra được ở RZ-05) và ghi DM-01, DM-02 trong một giao dịch; (4) đã ghi thì `Directory.getUser` xác nhận còn tồn tại, không còn thì 502 IDENTITY_MISSING, báo vận hành qua DSN-1/CMP-10, không tạo lại. Bước (3) chỉ chạy sau (1) và (2), vì vậy alias từ chối đồng ý hay file không qua kiểm quyền không tạo gì và không trừ hạn mức; lần mở sau không gọi Directory ghi |
| RZ-03 | SPEC-10/R-03 | CMP-08 | Mật khẩu sinh bằng `crypto.randomBytes(21).toString('base64url')` (28 ký tự), sinh lại tới khi có chữ nhỏ, chữ hoa và chữ số; truyền thẳng vào `Directory.insertUser` với `changePasswordAtNextLogin: false` rồi gán lại biến; không có cột, log, response hay route nào nhận nó; logger che mọi trường tên password (DSN-1/CMP-14); bộ quét thông tin xác thực (`google/credential-scan.ts`) giữ cho mã không lưu nó; không có chức năng đặt lại |
| RZ-04 | SPEC-10/R-04 | CMP-08 | Trong `openFile` khóa dòng `account` bằng `SELECT ... FOR UPDATE` cùng `pg_advisory_xact_lock(hashtextextended('identity:' \|\| account_id, 0))`; lần mở thứ hai thấy DM-01 đã ghi thì bỏ qua bước tạo và đi tiếp (cả hai mở được file). `Directory.insertUser` trả 409 thì đọc lại và qua kiểm own_identity (RZ-05). Hai alias tranh suất cuối: Google chấp nhận một lần chèn, lần còn lại bị từ chối vì hết suất và nhận IDENTITY_CAP_REACHED (RZ-06) |
| RZ-05 | SPEC-10/R-05 | CMP-08 | `isOwnIdentity(account, user)` đúng khi: `user.primaryEmail` bằng địa chỉ suy ra, `orgUnitPath` bằng `/cloud-identity-only`, và (dấu của app khớp `account.id`: `externalIds` kiểu custom có giá trị `account.id`, DEC-06; hoặc `account.identity_address` đã bằng địa chỉ đó nhờ nhận lại qua RZ-07). Không đúng thì 409 IDENTITY_ADDRESS_TAKEN, không ghi DM-01, không gọi `updateUser`, `deleteUser`, `permissions.*` với địa chỉ đó. Tài khoản trong OU mà không có dấu, hay có dấu mà ngoài OU, hay danh tính cũ bị bỏ qua đều rơi vào nhánh không phải của app |
| RZ-06 | SPEC-10/R-06 | CMP-08 | `insertUser` không đặt licence và không gọi Licensing API ghi; Google trả 412 hay lỗi hết suất khi chèn thì map thành 409 IDENTITY_CAP_REACHED, không tạo gì. Alias đã ghi DM-01 không đi qua bước chèn, vì vậy mở file được khi chạm hạn mức. Lệnh nhận lại bỏ qua danh tính đang giữ licence trả phí (RZ-07) và không gỡ licence |
| RZ-07 | SPEC-10/R-07 | CMP-09 | `identity-adopt`: đọc `OldApp` qua `OldAppReader` (DSN-1/DEC-17, chỉ đọc); với mỗi alias suy địa chỉ (RZ-01) rồi hỏi Directory. Khớp khi: alias có trong `account`, trạng thái `enabled` (không `cleanup_pending`, không `disabled`), người dùng Google tồn tại ở đúng địa chỉ suy ra, nằm trong `/cloud-identity-only`, `recoveryEmail` bằng địa chỉ alias, và không giữ licence trả phí (hỏi Licensing API). Khớp thì `UPDATE account SET identity_address = $1, identity_created_at = now() WHERE id = $2 AND identity_address IS NULL` rồi một bản ghi audit `sso_identity_adopted`; không khớp thì chỉ vào báo cáo, không gọi Directory ghi. `--apply` từ chối chạy khi còn phiên chưa hết hạn trong bảng `session` (đăng nhập đã mở). Lỗi giữa chừng thì exit 1 và báo cáo nêu các alias đã ghi; mỗi alias là một giao dịch, vì vậy chạy lại an toàn (RZ-10) |
| RZ-08 | SPEC-10/R-08 | CMP-08 | `removeIdentity` là một bước của luồng dọn SPEC-2/R-09: với từng ứng viên trong {địa chỉ suy ra, `account.identity_address`}: `getUser`; không còn thì coi như đã gỡ; không phải own_identity (RZ-05) thì bỏ qua, không sửa; là own_identity thì `deleteUser` rồi `getUser` lại tới khi Google xác nhận không còn. Bước hỏng làm alias ở `cleanup_pending` (SPEC-2/S-04) với kết quả một phần nêu tên tài khoản; xóa lại chỉ chạy bước hỏng nhờ `provisioning_step`. Danh tính đã tạo mà chưa ghi lên alias vẫn tìm thấy nhờ địa chỉ suy ra. Xóa alias xóa cứng dòng `account`, vì vậy mọi dòng DM-03..DM-16 của alias đi theo `ON DELETE CASCADE` |
| RZ-09 | SPEC-10/R-09 | CMP-08, CMP-13 | Danh tính không có đường tạo file qua app: Doc và Sheet mới chỉ do app tạo (RZ-26). Chặn trong Google theo DEC-07: giới hạn dung lượng của OU `/cloud-identity-only` trong Admin console (thiết lập tay một lần, ghi vào runbook CMP-13), cộng công việc kiểm tra định kỳ liệt kê file do danh tính sở hữu và báo vận hành nếu thấy |
| RZ-10 | SPEC-10/R-10 | CMP-09 | Câu `UPDATE ... WHERE identity_address IS NULL` (RZ-07) trả 0 dòng với alias đã có danh tính, vì vậy không đổi; nếu dữ liệu app cũ nêu địa chỉ khác địa chỉ đang ghi thì ghi một dòng "không đổi" kèm ghi chú vào báo cáo; không `UPDATE` nào ghi đè DM-01 |
| RZ-11 | SPEC-11/R-01 | CMP-01 | `oidc-provider` bật discovery với `scopes` openid email profile, `clientAuthMethods` client_secret_basic và client_secret_post, `pkce.required` luôn với S256, `enabledJWA` chỉ RS256, `grantTypes` chỉ authorization_code. Lúc khởi động và mỗi request kiểm `sso.issuer`, client id và secret (RZ-29) có đủ không; thiếu thì API-01 trả 503 SSO_NOT_CONFIGURED thay vì tài liệu thiếu. Mỗi lần lấy ghi audit `sso_discovery_read` (RZ-32) |
| RZ-12 | SPEC-11/R-02 | CMP-01, CMP-11 | Middleware chạy trước provider ở `/oidc/authorize`: so `redirect_uri` bằng đúng chuỗi callback đã đăng ký, `client_id` bằng client cấu hình, `response_type = 'code'`, scope chứa `openid`, `code_challenge` có mặt và `code_challenge_method = 'S256'`. Thiếu điều kiện nào thì render trang lỗi 400 của CMP-11, không redirect, và provider không được gọi; `renderError` của provider cũng trỏ về CMP-11, vì vậy không lỗi nào thành chuyển hướng |
| RZ-13 | SPEC-11/R-03 | CMP-01, CMP-02 | Grant authorization_code tự đăng ký, kiểm theo bảng quyết định SPEC-11/R-03 đúng thứ tự: client (so `timingSafeEqual` trên hai SHA-256, giá trị rỗng không bao giờ khớp, sai thì invalid_client), grant, mã tồn tại và chưa dùng, tuổi `now() - created_at <= 60 s` tới mili giây, PKCE verifier (không khớp thì invalid_grant, mã chưa tiêu), rồi mới tiêu mã (RZ-20). Không tồn tại và đã dùng cùng câu chữ invalid_grant. Mọi phản hồi token mang `Cache-Control: no-store` và `Pragma: no-cache` |
| RZ-14 | SPEC-11/R-04 | CMP-01, CMP-05 | `findAccount(accountId)` trả `claims()` gồm `sub` và `email` bằng địa chỉ danh tính (cũng là `accountId`), `email_verified: true`; `nonce` chỉ chép khi Google gửi; `ttl.IdToken = 300` cố định; header có `kid` của khóa đang ký (RZ-31); không bật request object, vì vậy bên gọi không chọn được thuật toán hay thời hạn |
| RZ-15 | SPEC-11/R-05 | CMP-01, CMP-02 | Access token là chuỗi mờ lưu ở `oidc_model` (không phải JWT), vì vậy không có header để bên gọi gài thuật toán; userinfo tra bản ghi, kiểm `expires_at`, `iss`, `aud` đã lưu rồi trả `sub`, `email`, `email_verified` kèm `Cache-Control: no-store`. Token không có, hết hạn hay sai issuer hoặc audience trả 401 `invalid_token` |
| RZ-16 | SPEC-11/R-06 | CMP-01, CMP-04 | `interactions.url` trỏ về bộ xử lý của app: đọc cookie phiên SSO (RZ-19), nạp `sso_session` nối `account`; chỉ khi phiên còn hiệu lực, `account.role = 'alias'` và `identity_address` khác NULL mới gọi `interactionFinished` với `accountId = identity_address`; mọi trường hợp khác (không có phiên, phiên gắn địa chỉ hub, alias chưa có danh tính) render "không đủ điều kiện" 403 và không ký gì. `login_hint` không được đọc ở đâu cả. Hub không có dòng `account` đăng nhập, vì vậy không bao giờ có `sso_session`, không cần danh sách hub. Phiên admin gọi `POST /api/sso/open` bị `RolesGuard` từ chối bằng thông báo của SPEC-1/R-16 |
| RZ-17 | SPEC-11/R-07 | CMP-13 | Không có mã: runbook `infra/ops/sso-runbook.md` ghi hồ sơ SSO chỉ gán cho OU `/cloud-identity-only`, và bước kiểm sau mỗi thay đổi cài đặt SSO hay OU: một tài khoản nhân viên đăng nhập Google bằng mật khẩu riêng và nhận mail. Việc này chạy tay bởi Workspace admin và là điều kiện của lần chạy thử staging trước cắt chuyển (RZ-33) |
| RZ-18 | SPEC-11/R-08 | CMP-03, CMP-06 | `POST /api/sso/open` chỉ nhận phiên alias (`RolesGuard`). Ticket là 32 byte `crypto.randomBytes` base64url, bảng giữ SHA-256; hàng `sso_open_ticket` ghi alias, file, đích và `issued_at` lúc cấp, không gắn phiên hay trình duyệt. Đổi ticket (API-07) không nhận tham số đích; ticket không tồn tại, đã dùng hay quá 60 giây trả cùng trang "ticket không hợp lệ". Đổi thành công tạo `sso_session` với giá trị ngẫu nhiên mới, không chứa và không bằng token phiên app |
| RZ-19 | SPEC-11/R-09 | CMP-04 | Cookie `sso_session` với thuộc tính `HttpOnly; Secure; SameSite=Lax; Path=/oidc; Max-Age=300` và không có thuộc tính Domain (host-only); `Path` đúng chuỗi trình duyệt thấy vì Caddy không viết lại đường dẫn. Giá trị 32 byte ngẫu nhiên, bảng giữ SHA-256. Đọc cookie bằng phép so tên chính xác, bỏ qua cookie có tên chỉ chứa tên đó, trùng tên thì lấy cái đầu tiên. Authorize kiểm `now() - issued_at <= 300 s` tới mili giây, quá thì trang lỗi 400 |
| RZ-20 | SPEC-11/R-10 | CMP-02, CMP-03 | Ticket: `UPDATE sso_open_ticket SET redeemed_at = now() WHERE token_hash = $1 AND redeemed_at IS NULL AND now() - issued_at <= interval '60 seconds' RETURNING account_id, file_id, destination`. Mã: `consume` của adapter là `UPDATE oidc_model SET consumed_at = now() WHERE model = 'AuthorizationCode' AND id = $1 AND consumed_at IS NULL RETURNING ...`. Không dòng trả về thì từ chối. Dưới READ COMMITTED khóa dòng của UPDATE buộc hai request đồng thời phân thắng bại: đúng một bên nhận dòng |
| RZ-21 | SPEC-11/R-11 | CMP-03 | `SessionGuard` (DSN-1/CMP-14) chỉ tra bảng `session`; ticket, cookie SSO và mã nằm ở bảng khác, vì vậy không bao giờ khớp `session.token_hash` và mọi route trả 401. Sáu route công khai của DSN-4 (API-01..05, API-07) thêm vào `REVIEWED_PUBLIC_ROUTES` ở `auth/public-routes.reviewed.ts`; route khác của app vẫn được bảo vệ mặc định |
| RZ-22 | SPEC-11/R-12 | CMP-02, CMP-03 | Hàm duy nhất kết thúc phiên theo SPEC-1/R-10 (`SessionService.endAllForAccount`, DSN-1/CMP-02) được mở rộng: cùng giao dịch xóa `sso_open_ticket` và `sso_session` của alias và các dòng `oidc_model` có `account_id` của alias. Mọi sự kiện SPEC-11/R-12 (đổi hay đặt lại mật khẩu kể cả mật khẩu tạm, đổi vai trò, đổi hub, tắt tài khoản, retire hub) đã đi qua hàm đó; xóa alias xóa qua ON DELETE CASCADE. Bản ghi của alias khác không bị đụng |
| RZ-23 | SPEC-11/R-13 | CMP-06 | Kiểm quyền dùng đúng đường đọc file của Drive (DSN-3/CMP-03): file mang thẻ chủ của alias qua; file chủ là hub mà không mang thẻ alias bị từ chối trước khi xét bằng chứng; file ngoài hub chỉ qua khi `permissions.list` của file có quyền ghi trực tiếp cho địa chỉ của alias (bằng chứng duy nhất, không đọc thư mời, vì vậy công tắc mail DSN-1/DM-47 không liên quan). File trong thùng rác, không tồn tại, của alias khác hay thiếu bằng chứng đều trả 404 NOT_FOUND cùng một thân. Mở file chỉ có một cửa vào là API-06, không route nào nhận link |
| RZ-24 | SPEC-11/R-14 | CMP-06, CMP-10 | `roleFor`: file mang thẻ của alias thì `writer`; file ngoài hub thì đọc vai trò của alias trên file, owner hay organizer thành `writer`, reader, commenter, writer giữ nguyên, không xác định được thành `reader`. `permissions.list` xem danh tính đã có quyền chưa: bằng hoặc cao hơn thì không ghi, thấp hơn thì `permissions.update`, chưa có thì `permissions.create` với `sendNotificationEmail=false`; mỗi lần ghi thêm hay sửa dòng `identity_file_grant`. Với thư mục không gọi `permissions.*` nào. Cấp lỗi vì lý do khác chủ tắt chia sẻ lại thì trả 409 SHARING_DISABLED dùng chung thông báo của RZ-27. Thu hồi: `revokeIdentityGrants` xóa quyền theo `permission_id` trong sổ và dòng sổ, gọi ở mọi điểm app đổi quyền của alias (chia sẻ, gỡ chia sẻ, chuyển file, Trash, xóa alias); thay đổi quyền làm thẳng trong Google được bắt bằng công việc đối soát mỗi 15 phút so sổ `identity_file_grant` với quyền thật rồi gọi `revokeIdentityGrants` (DEC-08) |
| RZ-25 | SPEC-11/R-15 | CMP-06, CMP-12 | `buildDestination(file)`: Docs, Sheets, Slides theo `mimeType` thành `docs.google.com/{document\|spreadsheets\|presentation}/d/{id}/edit`, thư mục thành `drive.google.com/drive/folders/{id}`, loại khác thành `drive.google.com/file/d/{id}/view`. `id` phải khớp `^[A-Za-z0-9_-]+$` (có "/" hay ".." thì từ chối); đích dựng bằng `new URL`, phải là `https:` và host thuộc {docs.google.com, drive.google.com}, không thì từ chối trước mọi chuyển hướng. API-07 chuyển tới `https://accounts.google.com/AccountChooser?Email=<danh tính>&continue=<đích đã kiểm, mã hóa>`; đích không an toàn không bao giờ được bọc. Web gọi `window.open` đồng bộ trong lúc bấm rồi đổi địa chỉ khi API-06 trả về; `window.open` trả null thì hiện link tự bấm (SRC-115, màn Link mở tay), không mở ở tab hiện tại |
| RZ-26 | SPEC-11/R-16 | CMP-07 | `newDoc(kind)`: kiểm hạn mức dung lượng theo SPEC-9/R-08 (DSN-3); `files.create` qua hub (DSN-3/CMP-04) với `mimeType` Docs hay Sheets, tên mặc định, `parents` là thư mục gốc của alias (DSN-3/CMP-02), `appProperties.owner` là id alias (DSN-3/CMP-03); chạm hạn mức thì 409 QUOTA_EXCEEDED. Tạo xong chuyển sang `openFile` từ bước kiểm quyền; file hiện trong danh sách Drive nhờ thẻ. Đây là đường tạo Doc và Sheet duy nhất |
| RZ-27 | SPEC-11/R-17 | CMP-06, CMP-11, CMP-12 | Bảng mã lỗi → hộp thoại ở CMP-12: SHARING_DISABLED (có `fileName`, `ownerName`, `previewable`; nút "Xem trong app" khi `previewable`), IDENTITY_CAP_REACHED, IDENTITY_NOT_DERIVABLE, IDENTITY_ADDRESS_TAKEN, SSO_UNAVAILABLE, NOT_FOUND; hộp thoại hiện ngay tại nút đã bấm, tên dài cắt một dòng (SRC-78#L62). Danh tính đã có quyền (sổ `identity_file_grant` hay `permissions.list`) thì bỏ qua bước cấp, vì vậy không gặp SHARING_DISABLED. Các trang lỗi SSO do CMP-11 render, mỗi trang có nút "Về app" tới `/`; khóa ký hay cài đặt SSO không dùng được thì API-06 trả 503 trước khi cấp ticket |
| RZ-28 | SPEC-11/R-18 | CMP-06, CMP-12 | API-09 cấp địa chỉ để nút hiện nhãn "mở dưới tên …" trước khi bấm. Trong `openFile` sau kiểm quyền: file mang thẻ của alias thì không hỏi; file ngoài hub và không có dòng `sso_open_ack` mà `acknowledged` không là true thì trả `consent_required` (chưa tạo gì); `acknowledged` true thì `INSERT INTO sso_open_ack ... ON CONFLICT DO NOTHING` rồi đi tiếp. Alias từ chối thì web không gọi lại, vì vậy không ghi quyền, nút mở lại. Lần sau thấy dòng ack thì không hỏi |
| RZ-29 | SPEC-11/R-19 | CMP-05 | Khóa ký riêng ở SSM Parameter Store SecureString `/mailalias/<env>/sso/signing-keys` và client secret ở `/mailalias/<env>/sso/client-secret` (DSN-1/DEC-10); chính sách IAM chỉ cho vai trò runtime của api đọc (`infra/aws/iam`); không có giá trị nào trong mã, cấu hình hay image. Nạp khi khởi động và làm mới mỗi 5 phút. Thiếu hay hỏng thì CMP-05 từ chối ký và lỗi chỉ nêu tên tham số, không nội dung (logger che theo DSN-1/CMP-14) |
| RZ-30 | SPEC-11/R-20 | CMP-05, CMP-01 | JWKS dựng từ danh sách trắng `{alg, e, kid, kty, n, use}` (use `sig`, alg `RS256`), không nhóm trường nào của khóa riêng đi vào; `kid` là `calculateJwkThumbprint` (RFC 7638), vì vậy giữ nguyên qua các lần gọi và khởi động lại. Khóa không dùng được thì API-02 và API-04 trả 503 SSO_KEY_UNAVAILABLE |
| RZ-31 | SPEC-11/R-21 | CMP-05, CMP-13 | Tham số khóa chứa danh sách `{jwk, publishAt, signAt, retireAt}`. JWKS công bố mọi khóa có `publishAt <= now < retireAt`; khóa ký là khóa có `signAt` mới nhất không quá `now`. Operator (phiên MFA, DSN-1/DEC-16) thêm khóa mới với `publishAt = now` và `signAt = publishAt + sso.signing_key_switch_delay` (mặc định 86400 giây, DEC-09; JWKS trả `Cache-Control: max-age=3600`), rồi đặt `retireAt` của khóa cũ bằng `signAt` của khóa mới cộng 300 giây (hạn ID token, SPEC-11/R-04). Không đổi mã và không khởi động lại: CMP-05 làm mới mỗi 5 phút |
| RZ-32 | SPEC-11/R-22 | CMP-01, DSN-1/CMP-11 | Dùng `AuditService` chung (DSN-1/CMP-11), thêm các `action`: `sso_discovery_read`, `sso_jwks_read`, `sso_identity_created`, `sso_identity_removed`, `sso_identity_adopted`, `sso_grant_written`, `sso_grant_revoked`, `sso_ticket_redeemed`, `sso_authorize`, `sso_token_issued`, `sso_refused`. Bản ghi chỉ có `actor`, `target`, `action`, `result`: alias và danh tính nằm ở `actor`, `target`; file, vai trò và "có ghi quyền hay không" nằm trong `result`; mọi từ chối ghi lý do ở `result`. Không trường nào nhận client secret, mã, ticket, cookie hay JWT |
| RZ-33 | SPEC-11/R-23 | CMP-01, CMP-05, CMP-13 | Cấu hình `sso.issuer = https://alias-mail.inapps.net`; provider mount ở `/oidc` với `routes` đặt `authorization = /authorize`, `token = /token`, `jwks = /jwks.json`, `userinfo = /userinfo` và discovery ở `/.well-known/openid-configuration`, đúng đường dẫn app cũ. Client id và secret lấy từ app cũ đặt vào SSM (RZ-29); khóa ký mới đi theo RZ-31. Runbook CMP-13 đặt thứ tự: chạy thử toàn bộ SPEC-11/F-01 trên staging, chạy `identity-adopt`, rồi mới trỏ DNS `alias-mail.inapps.net` sang app mới |

## 6. Decisions

| Code | Question | Options | Chosen | Source |
| --- | --- | --- | --- | --- |
| DEC-01 | Thư viện nhà cung cấp OIDC | `oidc-provider`; `jose` cộng endpoint tự viết | `oidc-provider` (đã được OpenID chứng nhận, làm sẵn discovery, JWKS, PKCE, kiểm client, cấp mã và token), thêm adapter PostgreSQL và cầu nối interaction | SRC-114#L19, SRC-114#L24, SRC-3#L21 |
| DEC-02 | Cách tổ chức mã | Thư mục module theo quy ước hiện có; tự nạp module; tách service | Hai thư mục module `apps/api/src/sso/` và `apps/api/src/identity/`, đăng ký trong `app.module.ts` như các module khác, không đổi cấu trúc | SRC-114#L20, SRC-114#L24 |
| DEC-03 | Làm wireframe trước khi khóa API | Vẽ mockup trước; bỏ qua | Vẽ mockup trước, đã duyệt (SRC-115); dòng API-06, API-08, API-09 suy từ dữ liệu của năm màn hình | SRC-114#L21, SRC-114#L24, SRC-116#L24 |
| DEC-04 | Nơi cất khóa ký và client secret | SSM Parameter Store SecureString; Secrets Manager | SSM Parameter Store SecureString theo môi trường (DSN-1/DEC-10) | SRC-16#L22, SRC-16#L28 |
| DEC-05 | Nguồn danh sách alias khi nhận lại danh tính | Đọc DynamoDB cũ chỉ đọc; app cũ xuất JSON | Đọc trực tiếp DynamoDB của app cũ, chỉ đọc, xem trước rồi mới ghi (DSN-1/DEC-17); sự tồn tại của danh tính hỏi Directory; cách dùng `doc_account` của app cũ chờ owner (RISK-04) | SRC-17#L25, SRC-17#L28, SRC-109#L20 |
| DEC-06 | Dấu của app trên danh tính | `externalIds` custom; chỉ OU và địa chỉ; trường khác | `externalIds` kiểu custom có giá trị id alias cùng `recoveryEmail` là địa chỉ alias; đóng dấu cả lên danh tính cũ khi nhận lại (RZ-07) | SRC-117#L18, SRC-117#L24 |
| DEC-07 | Cách chặn danh tính tự tạo file trong Google | Giới hạn dung lượng theo OU; tắt dịch vụ theo OU; chỉ kiểm tra định kỳ | Giới hạn dung lượng OU `/cloud-identity-only` cộng công việc định kỳ liệt kê file do danh tính sở hữu và báo vận hành; chưa kiểm chứng trên Google thật | SRC-117#L19, SRC-117#L24 |
| DEC-08 | Cách thu hồi quyền ngay khi thay đổi làm thẳng trong Google | Gọi thu hồi tại điểm đổi quyền của app cộng đối soát 15 phút; Drive changes watch từng hub | Gọi thu hồi tại mọi điểm app đổi quyền cộng đối soát mỗi 15 phút | SRC-117#L20, SRC-117#L24 |
| DEC-09 | Chờ giữa công bố khóa ký mới và ký bằng nó | 24 giờ với `max-age=3600`; ngắn hơn | 24 giờ (86400 giây), JWKS `max-age=3600`; cache thật của Google kiểm bằng lần chạy thử staging | SRC-117#L21, SRC-117#L24 |

## 7. Implementation constraints

| Code | Constraint | Source |
| --- | --- | --- |
| IC-01 | Giao thức OIDC do thư viện `oidc-provider` thực hiện, không tự viết phần ký token, PKCE hay kiểm client | SRC-114#L19, SRC-114#L24, SRC-3#L21 |
| IC-02 | Viết mới, không chép mã từ repo app cũ; công thức suy địa chỉ, cấp ticket, ký token dựng lại từ SPEC; repo cũ chỉ để tra hành vi | SRC-5#L18, BRIEF-1/K-33 |
| IC-03 | Khóa ký riêng, client secret và mật khẩu danh tính không nằm trong mã, cấu hình, log, audit hay DB | SRC-16#L22, SRC-1#L310, SRC-1#L312 |
| IC-04 | Mọi trạng thái SSO (ticket, phiên, mã, token, đồng ý, sổ quyền) ở PostgreSQL, không thêm kho dữ liệu mới | SRC-16#L17, SRC-16#L28 |
| IC-05 | Issuer và đường dẫn endpoint giữ đúng như app cũ trên alias-mail.inapps.net | SRC-110#L21, SRC-110#L24 |
| IC-06 | Giao diện theo mockup đã duyệt và quy tắc giao diện SRC-78; hộp thoại ngay tại nút, tên dài cắt một dòng | SRC-116#L24, SRC-78#L62 |
| IC-07 | Mọi thay đổi directory và quyền Drive được xác nhận bằng đọc lại; xung đột không bao giờ coi là thành công (DSN-1/IC-06) | BRIEF-1/K-09 |
| IC-08 | Tài liệu dự án viết bằng tiếng Việt | BRIEF-1/K-34 |

## 8. Risks

| Code | Risk | Impact | Mitigation |
| --- | --- | --- | --- |
| RISK-01 | Thư viện `oidc-provider` có thể tiêu mã trước khi kiểm PKCE verifier, trái SPEC-11/R-03 ("mã vẫn đổi được bằng verifier đúng") | Một lần thử verifier sai làm mất mã của alias | Grant authorization_code tự đăng ký kiểm theo thứ tự SPEC-11/R-03 (RZ-13); test đỏ cho ca verifier sai rồi đúng trước khi viết mã |
| RISK-02 | Chưa biết Google cache JWKS bao lâu; ký bằng khóa mới quá sớm thì Google từ chối token | Alias không mở được file trong lúc xoay khóa hay cắt chuyển | Công bố trước, chờ rồi mới ký (RZ-31); chạy thử trên staging trước khi trỏ DNS (RZ-33) |
| RISK-03 | Kiểm licence trả phí ở SPEC-10/R-07 cần Licensing API (scope và quyền admin mới) mà DSN-1 chưa khai | Lệnh nhận lại không đọc được licence, hoặc phải bổ sung scope trong Google Admin | Workspace admin khai scope trước; thiếu quyền thì lệnh dừng và báo, không áp dụng |
| RISK-04 | App cũ ghi `doc_account` và `doc_account_at` lên dòng alias (`storage.js:119`, kiểm bởi review DSN-4) nhưng không có dấu trên Google (địa chỉ tạo ở OU `/cloud-identity-only` với `recoveryEmail` là alias); danh sách "chép từ dữ liệu app cũ" (SPEC-10/R-07) cần quyết dùng `doc_account` làm bản ghi gốc hay chỉ suy ra [CLARIFY: nhận lại lấy `doc_account` của app cũ làm gốc rồi đối chiếu Directory, hay chỉ suy từ alias; và thứ tự cắt chuyển với điều kiện alias `enabled`, không còn phiên (RZ-07, SPEC-2/R-22)] | Nhận lại sai nếu hai tài khoản trùng OU và recoveryEmail; thiếu dấu để nhận ra danh tính của app cũ | Điều kiện khớp nhiều lớp (RZ-07), xem trước bằng `--preview`; đóng dấu khi nhận lại tùy câu hỏi dấu của app ở RZ-05 |
| RISK-05 | Thay đổi quyền làm thẳng trong Google (không qua app) không kích hoạt thu hồi ngay | Danh tính giữ quyền sau khi alias đã mất | Cách bắt thay đổi ở RZ-24; đối soát định kỳ làm lưới an toàn |
| RISK-06 | Chưa có cách đã kiểm chứng để chặn danh tính tạo file trong Google | Danh tính dùng dung lượng chung vượt hạn mức của alias | Cách chặn ở RZ-09; chạy thử trên Google thật trước khi duyệt |
| RISK-07 | SPEC-11/R-14 không cấp quyền thư mục còn SPEC-11/R-15 mở thư mục trong Drive: danh tính có thể thấy "không có quyền" ở Google | Nút Mở trên thư mục có thể không dùng được | Ghi nhận cho owner; sửa bằng `change` SPEC-11 nếu chạy thử xác nhận |
| RISK-08 | Cầu nối interaction của `oidc-provider` với phiên SSO của app là chỗ tích hợp mới | Lỗi cấu hình làm authorize chuyển hướng lỗi hoặc ký cho sai danh tính | Middleware kiểm trước (RZ-12) và test đỏ cho từng dòng bảng quyết định SPEC-11/R-02, SPEC-11/R-06 |
| RISK-09 | Client secret và client id của app cũ phải chuyển sang SSM của app mới | Lộ secret khi chuyển, hoặc sai giá trị làm Google từ chối | Chuyển qua phiên Operator có MFA (DSN-1/DEC-16), kiểm bằng lần chạy thử staging |

## 9. Diagrams

Luồng mở file trong Google (SPEC-11/F-01).

```mermaid
flowchart TD
  A["CMP-12 nút Mở"] --> B["API-06 mở file"]
  B --> C{"RZ-23 qua kiểm quyền"}
  C -- không --> X["404 NOT_FOUND"]
  C -- có --> D{"RZ-28 cần đồng ý"}
  D -- chưa đồng ý --> E["consent_required"]
  D -- ổn --> F["CMP-08 danh tính"]
  F --> G["RZ-24 cấp quyền"]
  G --> H["CMP-03 cấp ticket"]
  H --> I["API-07 đổi ticket"]
  I --> J["Google AccountChooser"]
  J --> K["API-03 authorize"]
  K --> L["API-04 token"]
  L --> M["Mở file trong Google"]
```

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-11-25 | Claude | Bản nháp đầu từ SPEC-10 0.1.0, SPEC-11 0.1.0, SRC-114, SRC-115, SRC-116 |
