---
id: SPEC-2
title: Quản lý alias, hub và cấp phát trên Google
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
approved_hash: sha256:27e77eab0d93360c8d1695c2
---

# SPEC-2: Quản lý alias, hub và cấp phát trên Google

<!-- Skyline SPEC (project flow, outline): the trunk. Scope, glossary, key data, states and main transitions, rules with their conditions, permissions, main flows and stated NFR, every row with its Source: enough to agree scope and estimate. Acceptance criteria, decision tables, exact guards and boundaries come with skyline:detail (depth: full), required before design or planning. One row, one fact. Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). Each unknown becomes a CLARIFY marker; never guess. -->

## 1. Scope

Hiện thực BRIEF-1/C-04, BRIEF-1/C-05, BRIEF-1/C-06, BRIEF-1/C-07, BRIEF-1/C-08, BRIEF-1/C-09, BRIEF-1/C-10, BRIEF-1/C-11, cùng phần hub và alias của BRIEF-1/C-88. Đăng nhập, phiên, mật khẩu và vai trò thuộc SPEC-1.

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | Hub | Tài khoản Workspace có licence mà hộp thư, lịch và Drive chứa nhiều alias | SRC-1#L15 |
| T-02 | Alias | Địa chỉ bổ sung trên một hub, tự nó không phải tài khoản Google | SRC-1#L15 |
| T-03 | Sức chứa còn lại | Sức chứa của hub (mặc định 30) trừ số alias Google đang liệt kê cho hub đó | SRC-1#L121, SRC-1#L376 |
| T-04 | Cấp phát | Mọi thứ Google cần cho một alias: địa chỉ dạng group trên hub, danh tính send-as, lịch riêng, thư mục file riêng | SRC-1#L117, SRC-1#L118 |
| T-05 | Ready | Alias đã qua hai thư thử: nhận được qua hub, và gửi đi với alias là người gửi | SRC-1#L336 |
| T-06 | Quản trị viên directory | Danh tính Workspace admin riêng mà backend mạo danh cho Directory API, đặt trong cấu hình | SRC-1#L355, SRC-1#L386 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | Hub.address | email | có | user Workspace có licence | SRC-1#L122 |
| DF-02 | Hub.capacity | số nguyên | có | mặc định 30 | SRC-1#L376 |
| DF-03 | Hub.state | enabled \| disabled | có | | SRC-1#L122, SRC-1#L354 |
| DF-04 | Hub.load | số nguyên | có | tính từ danh sách alias của Google (R-12) | SRC-1#L121, SRC-1#L337 |
| DF-05 | Account.provisioning_steps | danh sách bước và kết quả | với alias | R-04 | SRC-1#L117 |
| DF-06 | Account.cleanup_leftovers | danh sách tài nguyên Google còn sót | không | R-08 | SRC-1#L114 |
| DF-07 | Announcement | tiêu đề, nội dung, số người nhận, số đã gửi, lỗi theo alias | có | R-17 | SRC-1#L123, SRC-1#L260 |
| DF-08 | ReconciliationReport | theo hub: alias trong app, địa chỉ Google chuyển về hub, tải lưu, chênh lệch | có | R-14 | SRC-1#L337 |

## 4. States

| Code | Machine | State | Kind |
| --- | --- | --- | --- |
| S-01 | Tài khoản | setup incomplete | initial |
| S-02 | Tài khoản | enabled | normal |
| S-03 | Tài khoản | disabled | normal |
| S-04 | Tài khoản | clean-up pending | normal |
| S-05 | Tài khoản | deleted | terminal |
| S-06 | Hub | enabled | initial |
| S-07 | Hub | disabled | terminal |

| Code | From | Event | Guard | To | Rules |
| --- | --- | --- | --- | --- | --- |
| X-01 | S-01 | mọi bước cấp phát xong và alias ready | | S-02 | R-04, R-07 |
| X-02 | S-01 | tạo login admin | | S-02 | R-02 |
| X-03 | S-02 | admin tắt login | | S-03 | R-10 |
| X-04 | S-03 | admin bật lại login | | S-02 | R-10 |
| X-05 | S-02 | xóa, mọi bước dọn Google xong | | S-05 | R-08, R-09 |
| X-06 | S-02 | xóa, một bước dọn Google lỗi | | S-04 | R-08 |
| X-07 | S-04 | xóa lại, các bước còn lại xong | | S-05 | R-08 |
| X-08 | S-03 | xóa, mọi bước dọn Google xong | | S-05 | R-08, R-09 |
| X-09 | S-06 | admin tắt hoặc retire hub | | S-07 | R-13, R-21 |

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Admin liệt kê mọi tài khoản đăng nhập với địa chỉ, tên hiển thị, hub (hoặc không có), dấu admin và trạng thái, kèm tổng số khớp số dòng; không mật khẩu, mã băm hay bí mật nào được gửi tới màn hình admin | SRC-1#L111 |
| R-02 | Khi tạo alias từ địa chỉ, tên hiển thị, hub và mật khẩu ban đầu, server kiểm mọi đầu vào trước khi ghi: địa chỉ sai định dạng hoặc ngoài các domain cấu hình bị từ chối, địa chỉ hợp lệ lưu chữ thường, tên hiển thị rỗng hoặc dài hơn 100 ký tự bị từ chối, hub không tồn tại, bị tắt hoặc đầy bị từ chối, mật khẩu yếu bị từ chối (SPEC-1/R-04); yêu cầu bị từ chối không để lại tài khoản, thay đổi tải hub hay thay đổi Google | SRC-1#L112 |
| R-03 | Không tạo login (alias hay admin) cho địa chỉ đã thuộc một user Workspace thật, một alias hay một group; app kiểm directory Google trước khi ghi và báo tên xung đột; login admin cho nhân viên dùng địa chỉ riêng như name.admin@company-domain | SRC-1#L113, SRC-1#L477 |
| R-04 | Một thao tác của admin tạo alias: tạo login, chuyển địa chỉ về hub đã chọn, đăng ký địa chỉ làm send-as trên hộp thư hub, chuẩn bị lịch riêng và thư mục file riêng, không có bước trình duyệt hay thao tác tay ở Google console; admin thấy kết quả từng bước; bước lỗi được nêu tên và tài khoản ở setup incomplete; gửi lại cùng địa chỉ chỉ làm các bước còn thiếu, không tạo trùng; lịch và thư mục có trước lần đăng nhập đầu | SRC-1#L117, SRC-1#L383 |
| R-05 | Mỗi địa chỉ alias trên Google là một Google Group với hub là thành viên duy nhất, nhận mail từ mọi người, chỉ tham gia qua lời mời, không có thành viên ngoài, không kiểm duyệt và có lưu trữ thư | SRC-1#L118, SRC-1#L377 |
| R-06 | Một bước cấp phát chỉ tính là xong khi đọc lại từ Google thấy có hiệu lực, với thử lại có back-off trong vài phút trước khi báo lỗi; phản hồi xung đột chỉ được nhận khi đúng hub dự định đang giữ địa chỉ, còn nếu user thật, hub khác hay group không liên quan đang giữ thì thất bại và nêu bên đang giữ | SRC-1#L336, SRC-1#L380, SRC-1#L381 |
| R-07 | Alias chỉ ready sau hai kiểm: thư thử gửi tới alias được giao tới hub cho alias đó, và thư thử từ alias tới nơi với alias, không phải hub, là người gửi; alias chưa ready không đăng nhập và không gửi mail được | SRC-1#L336, SRC-1#L385 |
| R-08 | Xóa alias cần bước xác nhận nêu tên alias; xóa chính mình hoặc tài khoản không tồn tại bị từ chối; xóa gỡ cấu hình Google, login và mọi phiên; nếu một bước dọn Google lỗi thì login bị chặn ngay, tài khoản ở clean-up pending với từng phần còn sót, và bấm Delete lần nữa chỉ thử lại các bước còn lại | SRC-1#L114 |
| R-09 | Khi xóa alias, app gỡ mọi tài nguyên Google phục vụ địa chỉ đó (group hoặc plain alias, send-as trên hub, tài khoản Google liên kết để soạn tài liệu), quyết định gỡ gì bằng cách hỏi Google cái gì đang tồn tại chứ không dựa vào vai trò hay bản ghi cấu hình; một bước chỉ xong khi Google xác nhận tài nguyên đã mất | SRC-1#L119 |
| R-10 | Admin tắt và bật lại login mà không xóa tài khoản hay cấu hình Google; tài khoản bị tắt không đăng nhập được và phiên kết thúc (SPEC-1/R-10); mail tới địa chỉ đó vẫn được nhận và giữ; bật lại khôi phục đăng nhập với cùng mật khẩu và dữ liệu; tài khoản bị tắt được đánh dấu trong danh sách và bị loại khỏi thông báo | SRC-1#L116 |
| R-11 | Mỗi alias thuộc đúng một hub enabled; không gán alias vào hub bị tắt hoặc đầy; ô chọn hub chỉ có hub enabled còn chỗ, hiện tải/sức chứa và mặc định chọn hub ít tải nhất; khi mọi hub đầy thì từ chối với thông báo sức chứa và không ghi gì; login admin không chiếm slot hub | SRC-1#L120, SRC-1#L121 |
| R-12 | Quyết định sức chứa dùng số alias Google thực sự liệt kê cho hub, không dùng bộ đếm lưu trong app | SRC-1#L121, SRC-1#L337 |
| R-13 | Admin xem mọi hub với tải và sức chứa, thêm hub chỉ bằng địa chỉ một user Workspace có licence (không màn hình đồng ý, không đăng nhập trình duyệt, không lưu token) sau khi app xác nhận mạo danh được hộp thư đó, và tắt hub; hub bị tắt không còn trong ô chọn nhưng vẫn trong danh sách hub với ghi chú và lịch sử | SRC-1#L122 |
| R-14 | Báo cáo đối soát mỗi hub so alias gán trong app, địa chỉ Google chuyển về hub và tải đã lưu, liệt kê từng chênh lệch theo địa chỉ, không đếm login admin; chạy theo yêu cầu và hằng ngày, cảnh báo vận hành khi có chênh lệch, và không thay đổi gì khi chưa có admin xác nhận | SRC-1#L121, SRC-1#L337 |
| R-15 | Backend tới hộp thư hub và directory Google chỉ qua một service identity có domain-wide delegation, với token ngắn hạn lấy không cần key tải về và không thông tin đăng nhập cá nhân nào; Directory API mạo danh quản trị viên directory đặt trong cấu hình; backend chỉ mạo danh các hộp thư trong danh sách hub của chính môi trường đó cộng quản trị viên directory | SRC-1#L259, SRC-1#L314, SRC-1#L386 |
| R-16 | Health check delegation lấy token cho từng scope, từng scope một, cho cả quản trị viên directory và một hộp thư hub, và giải thích lỗi bằng lời dễ hiểu (thiếu scope, thiếu role ký token, delegation chưa ủy quyền, user thiếu hoặc bị khóa, API chưa bật); chạy theo yêu cầu từ khu admin, sau mỗi thay đổi delegation và hằng ngày; cảnh báo vận hành khi lỗi | SRC-1#L355, SRC-1#L388 |
| R-17 | Admin gửi một thông báo tới mọi alias active: mỗi alias nhận một thư riêng gửi tới chính nó từ hộp thư nhân viên liên kết của admin; trước khi gửi admin xác nhận "Gửi <tiêu đề> tới N alias?" với N là alias enabled không phải admin sau khi bỏ trùng địa chỉ không phân biệt hoa thường; lỗi ở một người nhận không dừng phần còn lại; admin thấy tổng, số đã gửi và lỗi theo alias; tiêu đề hoặc nội dung rỗng, tiêu đề có xuống dòng, không có người nhận, hay admin không có hộp thư liên kết gửi được đều bị từ chối, không bao giờ dùng địa chỉ hub thay | SRC-1#L123, SRC-1#L260 |
| R-18 | Chuyển hộp thư nhân viên thành alias: giải phóng địa chỉ bằng đổi tên tài khoản nhân viên, chờ địa chỉ thôi trỏ về tài khoản đó, rồi mới gắn vào hub; xóa tài khoản cũ là bước riêng, chỉ được làm sau khi hub giữ địa chỉ và bản sao đã kiểm, kèm cảnh báo file đã chuyển chủ sẽ không trở lại; chiều ngược lại gỡ địa chỉ khỏi hub trước khi đổi tên tài khoản trở lại; mỗi lần chuyển bắt đầu bằng chạy thử | SRC-1#L124, SRC-1#L356 |
| R-19 | Chuyển alias giữa các hub làm từng alias một; chạy thử kiểm sức chứa hub đích trước khi ghi; alias chỉ tính là đã chuyển khi Google xác nhận hub đích giữ địa chỉ, send-as chạy trên hub đích và tài khoản trỏ tới hub đích; sau khi chuyển alias vẫn thấy mail, lịch và file trước đó | SRC-1#L357, SRC-1#L378 |
| R-20 | Nâng cấp plain alias có sẵn lên dạng group cùng địa chỉ, giữ send-as, có cách rollback; lặp probe giao thư tới khi tới nơi và báo thời gian địa chỉ không nhận thư; bỏ qua địa chỉ đã nâng cấp và login admin | SRC-1#L358 |
| R-21 | Thay đổi hàng loạt (chuyển nhiều alias, retire hub, chuyển dữ liệu) hiện preview mọi thay đổi trước khi áp dụng, chạy lại an toàn và báo kết quả từng mục; retire hub chuyển mọi alias của nó, kết thúc phiên liên quan và giữ bản ghi hub ở trạng thái disabled | SRC-1#L354 |
| R-22 | Hub, alias và cấu hình hub của app đang chạy được chuyển sang app mới | BRIEF-1/C-88, SRC-4#L24 |
| R-23 | Tạo, sửa, xóa tài khoản, chuyển alias và thay đổi hub mỗi việc tạo đúng một bản ghi audit chỉ thêm (actor, target, thời điểm, nguồn, kết quả) | SRC-1#L327 |

## 6. Permissions

<!-- Columns after Action are actors: BRIEF-n/A-nn. Cells: Y, N, or a rule code (R-nn) meaning "allowed when that rule holds". -->

| Code | Action | BRIEF-1/A-01 Alias user | BRIEF-1/A-02 Admin |
| --- | --- | --- | --- |
| P-01 | Liệt kê tài khoản | N | Y |
| P-02 | Tạo alias hoặc login admin | N | R-02 |
| P-03 | Tắt hoặc bật lại login | N | Y |
| P-04 | Xóa alias | N | R-08 |
| P-05 | Thêm hoặc tắt hub | N | Y |
| P-06 | Chạy health check delegation | N | Y |
| P-07 | Xem báo cáo đối soát hub | N | Y |
| P-08 | Gửi thông báo tới mọi alias | N | R-17 |
| P-09 | Chuyển hộp thư nhân viên thành alias và ngược lại | N | R-18 |
| P-10 | Chuyển alias giữa các hub | N | R-19 |
| P-11 | Nâng cấp plain alias lên dạng group | N | Y |

## 7. Flows

### F-01 Tạo alias

1. Admin nhập địa chỉ, tên hiển thị, hub và mật khẩu ban đầu; ô chọn hub mặc định là hub ít tải nhất (R-11).
2. Server kiểm đầu vào (R-02) và kiểm directory Google tìm chủ đang giữ địa chỉ (R-03); lỗi thì dừng, không ghi gì.
3. Tạo login ở setup incomplete (S-01), rồi tạo group trên hub (R-05), đăng ký send-as, chuẩn bị lịch và thư mục (R-04), mỗi bước đọc lại từ Google (R-06).
4. Bước lỗi được nêu tên, tài khoản ở setup incomplete; admin gửi lại để làm các bước còn thiếu (R-04).
5. Hai thư thử đạt thì alias ready (R-07, X-01); ghi audit (R-23).

### F-02 Xóa alias

1. Admin xác nhận trên hộp thoại nêu tên alias (R-08).
2. App hỏi Google các tài nguyên đang tồn tại và gỡ từng cái, chờ Google xác nhận đã mất (R-09).
3. Mọi bước xong thì tài khoản bị xóa (X-05); một bước lỗi thì login bị chặn và tài khoản ở clean-up pending (X-06), bấm Delete lần nữa chỉ thử lại phần còn lại (X-07); ghi audit (R-23).

### F-03 Thêm hub

1. Admin nhập địa chỉ một user Workspace có licence (R-13).
2. App xác nhận mạo danh được hộp thư đó qua delegation (R-13, R-15); lỗi thì giải thích theo health check (R-16).
3. Hub được bật và chọn được ngay (S-06); ghi audit (R-23).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Sức chứa hub | số alias tối đa trên một hub | ≤ 30 alias | SRC-1#L376 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |

## 11. Out of scope

- Đăng nhập, phiên, mật khẩu và vai trò: SPEC-1.
- Chép mail, lịch và file khi chuyển hộp thư hoặc chuyển hub: SPEC của từng module Mail, Calendar và Drive (BRIEF-1/C-20, BRIEF-1/C-44).
- Tài khoản Google soạn tài liệu của alias: SPEC của module Google SSO & Identity (BRIEF-1/C-67).

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-10-27 | Claude | Outline đầu tiên từ BRIEF-1 và SRC-1 |
| 0.1.0 | 2026-10-27 | HoaNguyen | Approved as an outline (scope baseline) |
