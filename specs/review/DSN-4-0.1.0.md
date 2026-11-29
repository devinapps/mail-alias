---
review_of: DSN-4
version: 0.1.0
---

# Review DSN-4 0.1.0

Reviewer: subagent độc lập (Claude, ngữ cảnh mới, không có lịch sử hội thoại, chỉ đọc), ngày 2026-11-29.

## Reviewer ChatGPT (Codex)

Không chạy được: lượt review timeout sau 600 giây, 0 phát hiện (đầu ra thô ở `~/.skyline-guard/reports/mailalias/2026-11-29-codex-DSN-4-0.1.0.md`). Đây là lỗi lượt review, không phải "không thấy vấn đề".

## Reviewer Claude

Tệp đã đọc: DSN-4, SPEC-10, SPEC-11, SRC-1/3/5/16/17/78/109/110/113/114/115/116/117, `spec-logic.md`, DSN-1, DSN-3, SPEC-2/SPEC-9 (dòng liên quan), `fixtures/sso-*.json`, `fixtures/identity-*.json`, mã app cũ (`oidcFlow.js`, `docAccount.js`, `idpIdentity.js`, `index.js`, `storage.js`, `docGrant.js`, `gcpAuth.js`). Kiểm chéo của người điều phối: F-01 (`storage.js:119` ghi `doc_account`), F-09 (`docGrant.js:22,262` `permissions.list` 403 cho viewer), F-16 (đường dẫn fixture) đúng như báo.

Loại: 1 Unsupported · 2 Missing path · 3 Contradiction · 4 Hidden decision · 5 Ambiguity · 6 Weak realization · 7 Layer leak · 8 Missing screen state.

| Mục | Loại | Phát hiện (rút gọn) | Cách giải quyết |
| --- | --- | --- | --- |
| F-01 RZ-07, DEC-05, RISK-04 | 1, 3 | DSN nói app cũ không lưu bản ghi danh tính; mã cũ lưu `doc_account`, `doc_account_at` trên dòng alias (`storage.js:119`, `index.js:1365,1456`). RZ-10 ("dữ liệu cũ nêu địa chỉ khác") không thể xảy ra | Câu hỏi cho owner Q-A |
| F-02 RZ-07 | 3, 7 | Điều kiện `enabled` và "không còn phiên" xung đột SPEC-2/R-22 và vòng tròn khi cắt chuyển; thêm điều kiện OU, `recoveryEmail`, Licensing ngoài bảng R-07 | Câu hỏi cho owner Q-A |
| F-03 RZ-07, DEC-06, RISK-04 | 3, 7 | DEC-06 nói đóng dấu danh tính cũ khi nhận lại nhưng RZ-07 không có bước ghi Directory; RISK-04 còn chữ "tùy câu hỏi dấu" | Sửa RISK-04; bước đóng dấu là câu hỏi Q-A |
| F-04 RZ-02, RZ-03 | 6 | `insertUser` không nêu gửi `externalIds` (cần `customType`) và `recoveryEmail`; tạo dở chừng kẹt IDENTITY_ADDRESS_TAKEN | Đã sửa trong RZ-02 |
| F-05 RZ-13, IC-01, RISK-01 | 3 | Grant tự viết trái IC-01; chưa có bằng chứng thứ tự tiêu mã của thư viện; hết hạn theo giây vs AC-77 mili giây | Câu hỏi owner Q-B (spike đọc mã `oidc-provider`) |
| F-06 RZ-15, RZ-14 | 3, 6 | Access token mờ trái SPEC-11/R-05 (JWT RS256) và AC-22/23; app cũ cho access_token = id_token; TTL access token chưa đặt | Câu hỏi owner Q-B |
| F-07 RZ-16 | 2 | Phiên/grant riêng của thư viện và `devInteractions` có thể vượt kiểm RZ-16 | Câu hỏi owner Q-B |
| F-08 RZ-12 | 6 | Middleware chưa nêu POST authorize, tham số lặp, `prompt=none` | Câu hỏi owner Q-B |
| F-09 RZ-23 | 1, 3 | `permissions.list` do hub gọi 403 với viewer (`docGrant.js:22-24`); DSN-3/IC-08 giới hạn scope `drive.file` | Câu hỏi owner Q-C (spike Google thật, scope) |
| F-10 RZ-24 | 2 | Không liệt kê được quyền thì `permissions.create` có thể hạ quyền cao hơn | Câu hỏi owner Q-C |
| F-11 RZ-24, DEC-08 | 3 | Khe 15 phút trái SPEC-11/R-14, AC-89 và SRC-113#L19-23 (owner chọn "Thu hồi ngay"); DEC-08 không ghi supersedes | Câu hỏi owner Q-D |
| F-12 RZ-24, RZ-22 | 2 | Thiếu điểm thu hồi: đổi hub, tắt tài khoản, retire hub, đổi vai trò; không có đường hạ quyền | Câu hỏi owner Q-D |
| F-13 RZ-24, API-11 | 6, 2 | Công việc đối soát và kiểm tra RZ-09 không có CMP, chu kỳ, `job_run`, audit; ghi Google và sổ không nguyên tử | Câu hỏi owner Q-D |
| F-14 DEC-07, RZ-09 | 1, 6 | Giới hạn dung lượng OU không chặn tạo file 0 byte (SPEC-9/R-08); job liệt kê cần mạo danh | Câu hỏi owner Q-E (spike hoặc đổi R-09 thành phát hiện) |
| F-15 RZ-17 | 6 | Chỉ runbook tay cho R-07 | Chấp nhận theo SPEC-11/R-07 ("không có mã"); nêu ở báo cáo |
| F-16 RZ-31, RZ-29, fixture jwks | 6, 3 | Thư viện nhận `jwks` lúc khởi tạo, "làm mới 5 phút" không có cơ chế; Operator đọc khóa riêng cũ; fixture ghi `signing-key`, RZ-29 ghi `signing-keys` | Fixture đã sửa; phần cơ chế: Q-B |
| F-17 RZ-33, RZ-31 | 2, 4 | Khóa mới chưa từng công bố trước cắt chuyển; callback và issuer app cũ chưa có giá trị/nguồn | Câu hỏi owner Q-F |
| F-18 RZ-02, API-06, RZ-27 | 8, 2 | Hộp đồng ý hiện trước khi suy địa chỉ; IDENTITY_MISSING và lỗi Google chung thiếu ở API-06, RZ-27, mockup, fixtures | Câu hỏi owner Q-G |
| F-19 RZ-04, DM-06 | 6 | Giao dịch giữ khóa qua gọi Google; `issued_at` dùng `now()` là giờ bắt đầu giao dịch | Ghi nhận cho PLAN: dùng `clock_timestamp()`, khóa timeout |
| F-20 RZ-06 | 1, 2 | 412 = auto-licensing còn bật, không phải hết hạn mức; chưa có kiểm licence sau tạo | Ghi nhận (RISK-03); chốt ở Q-G |
| F-21 RZ-01 | 5 | Biểu thức địa chỉ chưa nêu, độ dài 64 ký tự | Ghi nhận cho PLAN/test |
| F-22 RZ-08 | 3 | `provisioning_step` không có bước danh tính (DSN-1/DM-19); vòng đọc lại không giới hạn | Ghi nhận; cần change DSN-1 hoặc bỏ câu |
| F-23 RZ-22 | 3 | Tên hàm thật là `endAllSessions(tx, accountId)` (DSN-1/RZ-10); alias `cleanup_pending` còn ticket | Ghi nhận |
| F-24 RZ-24, RZ-27 | 5, 4 | Mọi lỗi cấp quyền thành SHARING_DISABLED, sai với 5xx | Ghi nhận |
| F-25 RZ-26 | 5 | "Chạm hạn mức" tính ≥ hay > | Ghi nhận |
| F-26 RISK-07 | 3 | R-14 vs R-15 về thư mục | Câu hỏi owner Q-H (`change` SPEC-11) |
| F-27 RZ-32 | 5 | Cột Component ghi CMP-11 nhưng là AuditService của DSN-1/CMP-11; audit đọc công khai không giới hạn | Đã sửa mã tham chiếu |
| F-28 RZ-03 | 6 | Lỗi gaxios mang body chứa mật khẩu | Ghi nhận cho PLAN |
| F-29 DEC-06..09 | 1 | Dựa SRC-117 còn draft | Duyệt cùng DSN-4 (`--with-sources`) |
| F-30 API-04, API-10 | 2, 6 | Thiếu dòng lỗi/fixture: grant khác, từ chối vì còn phiên, `--preview` | Ghi nhận |
| F-31 DM-10, RZ-22 | 5 | Ánh xạ `accountId` ↔ `account_id` của adapter | Ghi nhận |
| F-32 RZ-18 | 5 | Ticket nằm trong query, log Caddy | Ghi nhận |
| F-33 RZ-11 | 5 | Thiếu cấu hình SSO thì dừng cả app hay chỉ SSO | Ghi nhận |

## Ba điểm hàng đầu

1. Đường file ngoài hub (F-09, F-10, F-11, F-13): RZ-23/RZ-24 dựa vào `permissions.list` của hub, đo thấy 403, cùng scope `drive.file` và khe thu hồi 15 phút.
2. Nhận lại danh tính (F-01, F-02, F-03, F-04): app cũ có lưu `doc_account`; điều kiện `enabled` + không có phiên xung đột SPEC-2/R-22.
3. Tích hợp `oidc-provider` (F-05, F-06, F-07, F-16, F-17): grant tự viết trái IC-01, access token mờ trái R-05, phiên riêng của thư viện, thay khóa nóng.

## Cách giải quyết

Số phát hiện làm artifact đổi trong lượt này: 3 (F-04, F-27, F-03/RISK-04) cộng 1 fixture (F-16). Các mục Q-A..Q-H cần owner; chưa `review-stamp` cho tới khi trả lời và sửa lại.
