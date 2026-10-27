---
id: SPEC-1
title: Đăng nhập, phiên, mật khẩu và vai trò
version: 0.1.0
status: approved
owner: HoaNguyen
flow: project
depth: outline
risk: high
review:
parent: [BRIEF-1@0.1.0]
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-27
approved_hash: sha256:d86af5833afe75ae2373b061
---

# SPEC-1: Đăng nhập, phiên, mật khẩu và vai trò

<!-- Skyline SPEC (project flow, outline): the trunk. Scope, glossary, key data, states and main transitions, rules with their conditions, permissions, main flows and stated NFR, every row with its Source: enough to agree scope and estimate. Acceptance criteria, decision tables, exact guards and boundaries come with skyline:detail (depth: full), required before design or planning. One row, one fact. Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). Each unknown becomes a CLARIFY marker; never guess. -->

## 1. Scope

Hiện thực BRIEF-1/C-01, BRIEF-1/C-02, BRIEF-1/C-03 và BRIEF-1/C-87, cùng phần tài khoản đăng nhập và mật khẩu của BRIEF-1/C-88. Quản lý alias, hub và cấp phát trên Google thuộc SPEC riêng của module Accounts & Admin.

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | Tài khoản đăng nhập | Bản ghi đăng nhập trong app của một alias hoặc một admin: địa chỉ, tên hiển thị, hub, vai trò và trạng thái | SRC-1#L111 |
| T-02 | Vai trò | Alias hoặc admin; cố định lúc đăng nhập; admin không có hộp thư | SRC-1#L258, SRC-1#L317 |
| T-03 | Phiên | Token ngẫu nhiên dài, không mang dữ liệu đọc được, giữ ở server, có thời hạn | SRC-1#L252, SRC-1#L320 |
| T-04 | Mật khẩu tạm | Mật khẩu admin đặt cho tài khoản khác, người dùng phải thay ở lần đăng nhập sau | SRC-1#L115 |
| T-05 | Khóa tạm | Khoảng thời gian từ chối mọi lần đăng nhập sau nhiều lần sai liên tiếp | SRC-1#L256, SRC-1#L322 |
| T-06 | Bản ghi đăng nhập khác | Ticket, authorization code hoặc browser-session ID dùng cho SSO; không phải phiên | SRC-1#L319 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | Account.address | text | có | lưu chữ thường; so khớp theo R-01 | SRC-1#L107, SRC-1#L112 |
| DF-02 | Account.display_name | text | có | không rỗng, tối đa 100 ký tự | SRC-1#L112 |
| DF-03 | Account.role | alias \| admin | có | R-16 | SRC-1#L258, SRC-1#L317 |
| DF-04 | Account.state | enabled \| disabled \| setup incomplete \| clean-up pending | có | chỉ enabled đăng nhập được (R-01) | SRC-1#L111, SRC-1#L114, SRC-1#L116 |
| DF-05 | Account.password_hash | text | có | R-03 | SRC-1#L251, SRC-1#L321 |
| DF-06 | Account.must_change_password | boolean | có | R-14 | SRC-1#L115 |
| DF-07 | Account.hub | tham chiếu hub | với alias | R-08; admin không chiếm slot hub | SRC-1#L120, SRC-1#L334 |
| DF-08 | Session.token | text ngẫu nhiên | có | R-05 | SRC-1#L252, SRC-1#L320 |
| DF-09 | Session.account | tham chiếu tài khoản | có | | SRC-1#L320 |
| DF-10 | Session.expires_at | thời điểm | có | mặc định 24 giờ sau khi tạo, cấu hình được | SRC-1#L252, SRC-1#L320 |
| DF-11 | FailedAttempts | bộ đếm theo tài khoản và theo nguồn | có | R-12 | SRC-1#L256, SRC-1#L322 |
| DF-12 | AuditEntry | actor, target, thời điểm, nguồn, kết quả | có | chỉ thêm, R-19 | SRC-1#L327 |

## 4. States

| Code | Machine | State | Kind |
| --- | --- | --- | --- |
| S-01 | Phiên | active | initial |
| S-02 | Phiên | ended | terminal |
| S-03 | Khóa đăng nhập | open | initial |
| S-04 | Khóa đăng nhập | locked | normal |

| Code | From | Event | Guard | To | Rules |
| --- | --- | --- | --- | --- | --- |
| X-01 | S-01 | đăng xuất | | S-02 | R-09 |
| X-02 | S-01 | hết hạn | | S-02 | R-05 |
| X-03 | S-01 | đổi mật khẩu, vai trò, hub hoặc trạng thái tài khoản | | S-02 | R-10 |
| X-04 | S-03 | sai liên tiếp tới ngưỡng | | S-04 | R-12 |
| X-05 | S-04 | hết thời gian chờ | | S-03 | R-12 |

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Người dùng đăng nhập bằng địa chỉ và mật khẩu của mình; địa chỉ được bỏ khoảng trắng hai đầu và so khớp không phân biệt hoa thường; chỉ tài khoản enabled đăng nhập được; alias vào hộp thư riêng, admin vào khu admin | SRC-1#L107, SRC-1#L116 |
| R-02 | Địa chỉ không tồn tại và mật khẩu sai cho cùng mã phản hồi, cùng thông báo, với thời gian tương tự | SRC-1#L107, SRC-1#L321 |
| R-03 | Mật khẩu chỉ lưu dạng băm có salt bằng thuật toán chậm (Argon2id, hoặc bcrypt cost từ 12); không màn hình, phản hồi, log hay export nào chứa mật khẩu hay mã băm; phiên chỉ mở khi xác minh mật khẩu thành công rõ ràng | SRC-1#L251, SRC-1#L321 |
| R-04 | Mọi đường đặt mật khẩu (tự đổi, admin đặt lại, tạo tài khoản, công cụ hàng loạt) dùng một chính sách kiểm ở server: ít nhất 8 ký tự, có chữ thường, chữ hoa, chữ số và ký tự đặc biệt; phản hồi nêu từng luật bị vi phạm | SRC-1#L257, SRC-1#L321 |
| R-05 | Phiên hết hạn sau thời gian cấu hình được (mặc định 24 giờ), được kiểm ở mọi request; phiên hết hạn tự bị xóa khỏi kho dữ liệu; sau khi bị từ chối, client bỏ phiên đã lưu và về trang đăng nhập | SRC-1#L252, SRC-1#L320 |
| R-06 | Mọi endpoint backend cần phiên hợp lệ, trừ đăng nhập và một danh sách endpoint SSO công khai được review; endpoint mới được bảo vệ mặc định; path lạ trả 404 | SRC-1#L253, SRC-1#L316 |
| R-07 | Chỉ token do chính đăng nhập của app cấp mới được nhận là phiên; ticket, authorization code và browser-session ID bị từ chối 401 trên mọi route | SRC-1#L319 |
| R-08 | Alias không có hub dùng được (chưa gán, hub bị tắt hoặc bị gỡ) bị từ chối đăng nhập với thông báo "chưa thiết lập đúng, liên hệ admin", không có hub mặc định thay thế, và nhóm vận hành nhận cảnh báo nêu tên alias qua kênh không phụ thuộc hộp thư hub hay tài khoản cá nhân nào: email tới một hộp thư vận hành riêng | SRC-1#L319, SRC-1#L334, SRC-6#L20, SRC-6#L21 |
| R-09 | Đăng xuất thu hồi phiên ở server trước khi xác nhận; client xóa token, địa chỉ, tên hiển thị và vai trò đã lưu rồi về trang đăng nhập | SRC-1#L254, SRC-1#L320 |
| R-10 | Đổi hoặc đặt lại mật khẩu, đổi vai trò, đổi hub, tắt tài khoản, xóa alias hay retire hub kết thúc mọi phiên hiện có của tài khoản đó | SRC-1#L255, SRC-1#L320 |
| R-11 | Người dùng tự đổi mật khẩu bằng mật khẩu hiện tại, mật khẩu mới và xác nhận; mật khẩu hiện tại sai thì bị từ chối và phiên vẫn còn; mật khẩu mới trùng mật khẩu hiện tại bị từ chối | SRC-1#L108 |
| R-12 | Lần sai mật khẩu bị giới hạn theo tài khoản và theo nguồn, ở cả đăng nhập và bước kiểm mật khẩu hiện tại khi đổi mật khẩu; vượt ngưỡng cấu hình được (ví dụ 5 lần trong 15 phút) thì mọi lần thử bị từ chối trong thời gian chờ, kể cả mật khẩu đúng; đăng nhập thành công đặt lại bộ đếm; mỗi lần khóa được ghi log | SRC-1#L256, SRC-1#L322 |
| R-13 | Trang đăng nhập hiện gợi ý "Forgot password? Contact your admin" với địa chỉ liên hệ đặt trong cấu hình; không có đường đặt lại mật khẩu qua email mà không cần đăng nhập | SRC-1#L109 |
| R-14 | Admin đặt mật khẩu tạm cho tài khoản khác theo R-04; mật khẩu cũ hết hiệu lực ngay và mọi phiên kết thúc; ở lần đăng nhập sau người dùng phải đổi mật khẩu trước mọi việc khác; admin không đặt lại mật khẩu của chính mình theo cách này; tài khoản không tồn tại bị từ chối | SRC-1#L115 |
| R-15 | Admin của app không đọc được nội dung email của alias bằng vai trò admin (R-16); việc đặt mật khẩu tạm (R-14) không lén lút được: khi đăng nhập, alias được báo admin nào đặt lại mật khẩu và lúc nào, mọi lần đặt lại ghi audit (R-19), và mật khẩu cũ của alias ngừng hoạt động | BRIEF-1/G-06, BRIEF-1/C-87, SRC-6#L17, SRC-6#L18 |
| R-16 | Vai trò được kiểm ở server: chỉ admin dùng chức năng admin; chỉ alias dùng chức năng hộp thư (mail, lịch, file, tài liệu, SSO); cả hai đăng xuất và đổi mật khẩu của mình được | SRC-1#L258, SRC-1#L317 |
| R-17 | Admin cấp hoặc thu hồi vai trò admin cho tài khoản khác; cấp cho alias đang dùng cần admin xác nhận alias mất quyền hộp thư trong lúc là admin nhưng giữ địa chỉ và slot hub; admin không tự thu hồi vai trò của mình; admin cuối cùng không bị hạ; thay đổi áp dụng từ request tiếp theo của tài khoản đó | SRC-1#L110 |
| R-18 | Cập nhật một thuộc tính tài khoản (mật khẩu, trạng thái, vai trò) chỉ đổi thuộc tính đó, các thuộc tính khác giữ nguyên | SRC-1#L335 |
| R-19 | Đăng nhập thành công và thất bại, khóa tạm, đăng xuất, đổi và đặt lại mật khẩu, đổi vai trò mỗi việc tạo đúng một bản ghi audit chỉ thêm (actor, target, thời điểm, nguồn, kết quả), giữ ít nhất 1 năm; admin xem và lọc theo tài khoản và ngày nhưng không sửa hay xóa được | SRC-1#L327 |
| R-20 | Tài khoản đăng nhập (alias và admin) cùng mật khẩu của app đang chạy được chuyển sang app mới | BRIEF-1/C-88, SRC-4#L24 |

## 6. Permissions

<!-- Columns after Action are actors: BRIEF-n/A-nn. Cells: Y, N, or a rule code (R-nn) meaning "allowed when that rule holds". -->

| Code | Action | BRIEF-1/A-01 Alias user | BRIEF-1/A-02 Admin |
| --- | --- | --- | --- |
| P-01 | Đăng nhập | R-08 | Y |
| P-02 | Đăng xuất | Y | Y |
| P-03 | Đổi mật khẩu của mình | Y | Y |
| P-04 | Đặt mật khẩu tạm cho tài khoản khác | N | R-14 |
| P-05 | Cấp hoặc thu hồi vai trò admin | N | R-17 |
| P-06 | Dùng chức năng hộp thư | Y | N |
| P-07 | Xem nhật ký audit | N | Y |

## 7. Flows

### F-01 Đăng nhập

1. Người dùng nhập địa chỉ và mật khẩu; địa chỉ được chuẩn hóa (R-01).
2. Nếu tài khoản hoặc nguồn đang bị khóa tạm, từ chối (R-12, X-04).
3. Xác minh mật khẩu (R-03); sai hoặc địa chỉ không tồn tại thì trả thông báo chung và tăng bộ đếm (R-02, R-12).
4. Alias không có hub dùng được thì từ chối và cảnh báo vận hành (R-08).
5. Mở phiên (R-05, S-01); bộ đếm lần sai được đặt lại (R-12).
6. Nếu phải đổi mật khẩu, người dùng tới màn hình đổi mật khẩu trước mọi việc khác (R-14).
7. Alias vào hộp thư, admin vào khu admin (R-01, R-16); ghi audit (R-19).

### F-02 Tự đổi mật khẩu

1. Người dùng nhập mật khẩu hiện tại, mật khẩu mới và xác nhận (R-11).
2. Mật khẩu hiện tại sai thì từ chối, phiên còn, bộ đếm tăng (R-11, R-12).
3. Mật khẩu mới vi phạm chính sách hoặc trùng mật khẩu hiện tại thì từ chối (R-04, R-11).
4. Lưu mật khẩu mới (R-03, R-18); mọi phiên khác kết thúc (R-10, X-03); ghi audit (R-19).

### F-03 Admin đặt mật khẩu tạm

1. Admin chọn tài khoản khác và nhập mật khẩu tạm (R-14, R-04).
2. Đặt lại cho chính mình hoặc cho tài khoản không tồn tại bị từ chối (R-14).
3. Mật khẩu cũ hết hiệu lực, mọi phiên của tài khoản kết thúc (R-10, X-03); ghi audit (R-19).
4. Ở lần đăng nhập sau, người dùng phải đổi mật khẩu (R-14, F-01).

### F-04 Đăng xuất

1. Server thu hồi phiên rồi mới xác nhận (R-09, X-01).
2. Client xóa dữ liệu phiên đã lưu và về trang đăng nhập (R-09); ghi audit (R-19).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Thời gian phản hồi | p95 của đăng nhập | ≤ 2 s | SRC-1#L333 |
| N-02 | Lưu giữ audit | thời gian giữ bản ghi audit | ≥ 1 năm | SRC-1#L327 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |

## 11. Out of scope

- Tạo, tắt, xóa alias, quản lý hub và cấp phát trên Google: SPEC riêng của module Accounts & Admin (BRIEF-1/C-04 tới BRIEF-1/C-11).
- Khôi phục mật khẩu qua email (BRIEF-1/NG-04).
- Đăng nhập SSO vào Google cho danh tính alias: SPEC của module Google SSO & Identity (BRIEF-1/C-69).

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-10-27 | Claude | Outline đầu tiên từ BRIEF-1 và SRC-1 |
| 0.1.0 | 2026-10-27 | HoaNguyen | Approved as an outline (scope baseline) |
