---
id: SPEC-2
title: Quản lý alias, hub và cấp phát trên Google
version: 0.8.0
status: approved
owner: HoaNguyen
flow: project
depth: full
risk: high
review:
parent: [BRIEF-1@1.1.0]
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-30
approved_hash: sha256:ccab60fd7f8d6206f6332f77
---

# SPEC-2: Quản lý alias, hub và cấp phát trên Google

<!-- Skyline SPEC (project flow, full): exact behaviour. Every rule has an acceptance criterion; state machines are walked cell by cell; rules with two or more conditions have a decision table. One row, one fact. Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). Each unknown becomes a CLARIFY marker; never guess. -->

## 1. Scope

Hiện thực BRIEF-1/C-04, BRIEF-1/C-05, BRIEF-1/C-06, BRIEF-1/C-07, BRIEF-1/C-08, BRIEF-1/C-09, BRIEF-1/C-10, BRIEF-1/C-11, cùng phần hub và alias của BRIEF-1/C-88. Đăng nhập, phiên, mật khẩu và vai trò thuộc SPEC-1; việc admin đặt mật khẩu tạm của BRIEF-1/C-04 là SPEC-1/R-14, và chuyển mật khẩu cùng login admin từ app cũ là SPEC-1/R-20. Tên công nghệ Google trong SPEC này (service identity, domain-wide delegation, Directory API) là ràng buộc của khách hàng ở BRIEF-1/K-05 và BRIEF-1/K-06, không phải lựa chọn thiết kế.

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | Hub | Tài khoản Workspace có licence mà hộp thư, lịch và Drive chứa nhiều alias | SRC-1#L15 |
| T-02 | Alias | Địa chỉ bổ sung trên một hub, tự nó không phải tài khoản Google | SRC-1#L15 |
| T-03 | Tải của hub | Số địa chỉ alias mà Google thực sự chuyển về hub đó: group có hub là thành viên và plain alias còn sót; không đếm login admin | SRC-1#L121, SRC-1#L337, SRC-1#L376 |
| T-04 | Cấp phát | Mọi thứ Google cần cho một alias: địa chỉ dạng group trên hub, danh tính send-as, lịch riêng, thư mục file riêng | SRC-1#L117, SRC-1#L118 |
| T-05 | Ready | Alias đã qua hai thư thử: nhận được qua hub, và gửi đi với alias là người gửi | SRC-1#L336 |
| T-06 | Quản trị viên directory | Danh tính Workspace admin riêng mà backend mạo danh cho Directory API, đặt trong cấu hình, tách khỏi các hub | SRC-1#L355, SRC-1#L386 |
| T-07 | Hộp thư liên kết của admin | Hộp thư nhân viên mà app gửi thông báo của admin từ đó | SRC-1#L123, SRC-1#L260 |
| T-08 | Hộp thư kiểm tra | Hộp thư riêng đặt trong cấu hình, nơi app đọc thư thử gửi từ alias | SRC-7#L28, SRC-7#L45 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | Hub.address | email | có | user Workspace có licence | SRC-1#L122 |
| DF-02 | Hub.capacity | số nguyên | có | mặc định 30, sửa được từ 1 đến 30 (R-13) | SRC-1#L376, SRC-7#L29 |
| DF-03 | Hub.state | enabled \| disabled | có | | SRC-1#L122, SRC-1#L354 |
| DF-04 | Hub.stored_load | số nguyên | có | tải lưu trong app, cập nhật mỗi lần tạo, xóa hay chuyển alias; chỉ để hiển thị và đối soát (R-14), không dùng để quyết định sức chứa (R-12) | SRC-1#L121, SRC-1#L337 |
| DF-05 | Account.provisioning_steps | danh sách bước và kết quả | với alias | R-04 | SRC-1#L117 |
| DF-06 | Account.cleanup_leftovers | danh sách tài nguyên Google còn sót | không | R-08 | SRC-1#L114 |
| DF-07 | Announcement | tiêu đề, nội dung, số người nhận, số đã gửi, lỗi theo alias | có | R-17 | SRC-1#L123, SRC-1#L260 |
| DF-08 | ReconciliationReport | theo hub: alias trong app, địa chỉ Google chuyển về hub, tải lưu, chênh lệch | có | R-14 | SRC-1#L337 |
| DF-09 | Account.linked_mailbox | email | không | chỉ với admin; đọc từ cấu hình môi trường, không có thao tác đặt hay sửa trên giao diện; phải là hộp thư nhân viên có licence, không phải hub, alias hay hộp thư kiểm tra, app kiểm khi khởi động và khi gửi; R-15, R-17 | SRC-1#L123, SRC-1#L260, SRC-10#L26, SRC-10#L53, SRC-12#L24, SRC-12#L43 |
| DF-10 | Account.migrated_disabled | cờ | với alias chuyển từ app cũ | đặt khi alias disabled ở app cũ; giữ qua mọi lần gửi lại; chỉ mất khi admin bật tay (X-04); R-22 | SRC-10#L28, SRC-10#L53 |
| DF-11 | Account.disabled_before_move | cờ | với alias | đặt khi alias disabled sang setup incomplete qua X-20; giữ qua mọi lần gửi lại; chỉ mất khi admin bật tay (X-04); R-19 | SRC-13#L31, SRC-13#L46 |
| DF-12 | Hub.retiring | cờ | có | đặt khi lệnh retire bắt đầu chuyển alias; hub mang cờ vẫn enabled nhưng không nhận alias mới (R-11); R-21 | SRC-13#L33, SRC-13#L46 |

## 4. States

| Code | Machine | State | Kind |
| --- | --- | --- | --- |
| S-01 | Tài khoản | setup incomplete | initial |
| S-02 | Tài khoản | enabled | normal |
| S-03 | Tài khoản | disabled | normal |
| S-04 | Tài khoản | clean-up pending | normal |
| S-05 | Tài khoản | deleted | terminal |
| S-06 | Hub | enabled | initial |
| S-07 | Hub | disabled | normal |
| S-08 | Hub | deleted | terminal |

| Code | From | Event | Guard | To | Rules |
| --- | --- | --- | --- | --- | --- |
| X-01 | S-01 | cấp phát | ready and not migrated_disabled and not disabled_before_move | S-02 | R-04, R-07 |
| X-17 | S-01 | cấp phát | ready and migrated_disabled | S-03 | R-07, R-22 |
| X-21 | S-01 | cấp phát | ready and not migrated_disabled and disabled_before_move | S-03 | R-07, R-19 |
| X-10 | S-01 | cấp phát | not ready | S-01 | R-04, R-06 |
| X-02 | S-01 | tạo login admin | | S-02 | R-02, R-03, R-11 |
| X-11 | S-01 | xóa | cleanup_ok | S-05 | R-08, R-09 |
| X-12 | S-01 | xóa | not cleanup_ok | S-04 | R-08, R-09 |
| X-03 | S-02 | admin tắt login | | S-03 | R-10 |
| X-05 | S-02 | xóa | cleanup_ok | S-05 | R-08, R-09 |
| X-06 | S-02 | xóa | not cleanup_ok | S-04 | R-08 |
| X-04 | S-03 | admin bật lại login | | S-02 | R-10 |
| X-08 | S-03 | xóa | cleanup_ok | S-05 | R-08, R-09 |
| X-13 | S-03 | xóa | not cleanup_ok | S-04 | R-08 |
| X-07 | S-04 | xóa | cleanup_ok | S-05 | R-08 |
| X-14 | S-04 | xóa | not cleanup_ok | S-04 | R-08 |
| X-18 | S-01 | nhập từ app cũ | cleanup_pending_in_old_app | S-04 | R-22 |
| X-19 | S-02 | chuyển hub | add_target_failed and readd_old_failed | S-01 | R-19 |
| X-20 | S-03 | chuyển hub | add_target_failed and readd_old_failed | S-01 | R-19 |
| X-09 | S-06 | admin retire hub | no_pending_alias and enough_capacity and no_alias_left_after_moves | S-07 | R-21 |
| X-16 | S-06 | admin tắt hub | no_alias | S-07 | R-13 |
| X-15 | S-07 | admin bật lại hub | impersonation_ok | S-06 | R-13 |
| X-22 | S-07 | admin xóa hẳn hub | no_account_and_no_active_job | S-08 | R-24 |

Lưới trạng thái × event (ô không có chuyển trạng thái là bị từ chối, không đổi gì):

| Trạng thái \ Event | cấp phát | tạo login admin | tắt | bật lại | xóa | chuyển hub | chuyển đổi về hộp thư thật | nhập từ app cũ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| setup incomplete | X-01 / X-17 / X-21 / X-10 | X-02 | từ chối; chỉ xóa hoặc chạy lại cấp phát (SRC-7#L24) | từ chối | X-11 / X-12 | từ chối | từ chối | X-18 khi alias clean-up pending ở app cũ; ngược lại ở lại setup incomplete (R-22) |
| enabled | từ chối (không còn bước thiếu) | từ chối | X-03 | từ chối | X-05 / X-06 | R-19, ở lại enabled; X-19 khi thêm ở hub đích lỗi và thêm lại vào hub cũ cũng lỗi | R-18 | từ chối |
| disabled | từ chối | từ chối | từ chối | X-04 | X-08 / X-13 | R-19, ở lại disabled; X-20 khi thêm ở hub đích lỗi và thêm lại vào hub cũ cũng lỗi | R-18 | từ chối |
| clean-up pending | từ chối | từ chối | từ chối (login đã bị chặn) | từ chối; chỉ xóa lại (SRC-7#L25) | X-07 / X-14 | từ chối | từ chối | từ chối |
| deleted | not found | not found | not found | not found | not found | not found | not found | not found |

| Trạng thái hub \ Event | tắt | retire | bật lại | xóa hẳn |
| --- | --- | --- | --- | --- |
| enabled | X-16 khi hub không còn alias; còn alias thì từ chối (R-13) | X-09 khi không còn alias setup incomplete hay clean-up pending, đủ chỗ trống, và sau các lần chuyển không còn alias nào trên hub; thiếu một trong hai điều kiện đầu thì từ chối trước khi ghi; còn alias chuyển lỗi thì hub ở enabled với cờ retiring (R-21) | từ chối | từ chối; phải tắt trước (R-24) |
| disabled | từ chối | từ chối | X-15 khi còn mạo danh được; ngược lại từ chối (SRC-7#L26) | X-22 khi không còn alias nào và không còn job đang chạy; ngược lại từ chối (R-24) |

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Admin liệt kê mọi tài khoản đăng nhập với địa chỉ, tên hiển thị, hub (hoặc không có), dấu admin và trạng thái (enabled, disabled, setup incomplete hoặc clean-up pending), kèm tổng số khớp số dòng; alias được cấp vai trò admin vẫn hiện hub của nó; không mật khẩu, mã băm hay bí mật nào được gửi tới màn hình admin | SRC-1#L110, SRC-1#L111, SRC-1#L114 |
| R-02 | Khi tạo tài khoản, server kiểm mọi đầu vào trước khi ghi theo bảng quyết định của R-02: địa chỉ sai định dạng hoặc ngoài các domain cấu hình bị từ chối, địa chỉ hợp lệ lưu chữ thường, tên hiển thị rỗng hoặc dài hơn 100 ký tự bị từ chối, mật khẩu yếu bị từ chối (SPEC-1/R-04); với alias, hub không tồn tại, bị tắt hoặc đầy bị từ chối kèm tải và sức chứa; login admin không có hub; yêu cầu bị từ chối không để lại tài khoản, thay đổi tải hub hay thay đổi Google; server báo mọi lỗi đầu vào cùng lúc; tên hiển thị và địa chỉ được bỏ ký tự trắng ở hai đầu trước khi kiểm, như lúc đăng nhập; độ dài 100 ký tự đếm theo ký tự Unicode sau chuẩn hóa NFC; khi nhiều hub cùng ít tải nhất, ô chọn mặc định hub được thêm sớm nhất | SRC-1#L112, SRC-1#L120, SRC-1#L121, SRC-8#L35, SRC-8#L80 |
| R-03 | Không tạo login (alias hay admin) cho địa chỉ đã thuộc một user Workspace thật, một alias hay một group; app kiểm directory Google trước khi ghi và báo tên xung đột; ngoại lệ duy nhất là lần gửi lại một alias đang setup incomplete mà bên giữ địa chỉ là group của chính alias đó trên hub dự định; login admin cho nhân viên dùng địa chỉ riêng như name.admin@company-domain; bản ghi deleted cũ không chặn tạo lại cùng địa chỉ | SRC-1#L113, SRC-1#L117, SRC-1#L336, SRC-1#L379, SRC-1#L477 |
| R-04 | Một thao tác của admin tạo alias: tạo login, chuyển địa chỉ về hub đã chọn, đăng ký địa chỉ làm send-as trên hộp thư hub, chuẩn bị lịch riêng và thư mục file riêng, không có bước trình duyệt hay thao tác tay ở Google console; admin thấy kết quả từng bước; bước lỗi được nêu tên và tài khoản ở setup incomplete; gửi lại cùng địa chỉ chỉ làm các bước còn thiếu, không tạo trùng; lịch và thư mục có trước lần đăng nhập đầu; gửi lại một alias ở setup incomplete chỉ thử lại với hub đã chọn, muốn đổi hub thì xóa rồi tạo lại; với alias sang setup incomplete qua X-19 hay X-20, hub đã chọn là hub cũ của lần chuyển (R-19); khi một địa chỉ đang được cấp phát hoặc một hub còn đúng một chỗ, yêu cầu thứ hai (gửi lại, xóa, hay tạo alias khác trên cùng hub) bị từ chối ngay với thông báo "đang xử lý"; chỗ trống của hub tính cả các lần tạo đang chạy; mọi thao tác đưa một alias vào một hub (tạo, chuyển hub, retire, chuyển đổi hộp thư, chuyển dữ liệu) giữ chỗ trên hub đó trong cùng một giao dịch có khóa, và hub đã đủ sức chứa (mặc định 30) thì thao tác bị từ chối, không ghi gì; gửi lại một alias ở setup incomplete không tính group dở dang của chính alias đó là một chỗ thêm trên hub: group đó được dùng lại hoặc xóa khi gửi lại | SRC-1#L117, SRC-1#L121, SRC-1#L376, SRC-1#L383, SRC-8#L36, SRC-8#L80, SRC-12#L25, SRC-12#L26, SRC-12#L43, SRC-13#L31, SRC-13#L46 |
| R-05 | Mỗi địa chỉ alias trên Google là một Google Group với hub là thành viên duy nhất, nhận mail từ mọi người, chỉ tham gia qua lời mời, không có thành viên ngoài, không kiểm duyệt và có lưu trữ thư | SRC-1#L118, SRC-1#L377 |
| R-06 | Một bước cấp phát chỉ tính là xong khi đọc lại từ Google thấy có hiệu lực trong tối đa 10 phút tính từ lần gọi đầu của bước (đúng 10 phút 0 giây vẫn tính); quá 10 phút thì bước báo lỗi và nêu tên bước; đăng ký send-as chỉ thử lại lỗi "sendAsEmail is not a valid user or group" với back-off khoảng 0; 1,5; 3; 5 giây và lỗi khác thì báo ngay; phản hồi xung đột không bao giờ tự nó là thành công: app tra bên đang giữ địa chỉ và chỉ nhận khi đúng hub dự định đang giữ; ở bước thêm địa chỉ vào hub đích khi chuyển hub (R-19), xung đột vì hub cũ vừa xóa địa chỉ mà Google chưa nhả thì bước thử lại lệnh thêm với back-off tới khi đọc lại thấy hub đích giữ địa chỉ trong giới hạn 10 phút; theo SRC-1#L380, chỉ bước này được thử lại khi xung đột; khi tạo alias mới (và mọi luồng khác), xung đột mà bên đang giữ không phải hub dự định thì thất bại ngay, không thử lại, và nêu bên đang giữ; điểm này thay phần cho thử lại cả khi tạo mới của SRC-12#L23; ở mọi luồng, user thật, hub khác (ngoài hub cũ của lần chuyển) hay group không liên quan đang giữ thì thất bại và nêu bên đang giữ | SRC-1#L336, SRC-1#L380, SRC-1#L381, SRC-1#L384, SRC-7#L27, SRC-7#L45, SRC-12#L23, SRC-12#L43, SRC-13#L30, SRC-13#L46 |
| R-07 | Alias chỉ ready sau hai kiểm: thư thử gửi tới alias được giao tới hub cho alias đó, và thư thử từ alias tới nơi với alias, không phải hub, là người gửi, đọc ở hộp thư kiểm tra; mỗi thư thử là một bước cấp phát chịu giới hạn 10 phút của R-06, quá hạn thì alias ở setup incomplete và admin gửi lại theo R-04; alias chưa ready không đăng nhập và không gửi mail được | SRC-1#L336, SRC-1#L382, SRC-1#L385, SRC-7#L27, SRC-7#L28, SRC-7#L45 |
| R-08 | Mỗi lần bấm Delete đều có hộp thoại xác nhận nêu tên alias trước khi có gì thay đổi; xóa chính mình hoặc tài khoản không tồn tại bị từ chối; xóa gỡ cấu hình Google, login và mọi phiên; nếu một bước dọn Google lỗi thì login bị chặn và mọi phiên kết thúc ngay, tài khoản ở clean-up pending với từng phần còn sót, và bấm Delete lần nữa chỉ thử lại các bước còn lại; xóa alias hay login admin đều theo rule này; khi đích là một admin, app kiểm "còn ít nhất một admin enabled khác" trong cùng giao dịch có khóa với thao tác xóa, đích là admin enabled cuối cùng thì từ chối, và khi một thao tác tắt hoặc xóa admin khác đang giữ khóa thì thao tác đến sau bị từ chối với thông báo "đang xử lý", không đổi gì | SRC-1#L114, SRC-1#L320, SRC-8#L37, SRC-10#L29, SRC-10#L53 |
| R-09 | Khi xóa alias, app gỡ mọi tài nguyên Google phục vụ địa chỉ đó (group hoặc plain alias, send-as trên hub, tài khoản Google liên kết để soạn tài liệu), quyết định gỡ gì bằng cách hỏi Google cái gì đang tồn tại chứ không dựa vào vai trò hay bản ghi cấu hình; một bước chỉ xong khi Google xác nhận tài nguyên đã mất | SRC-1#L119 |
| R-10 | Admin tắt và bật lại login mà không xóa tài khoản hay cấu hình Google; tài khoản bị tắt không đăng nhập được và phiên kết thúc (SPEC-1/R-10); mail tới địa chỉ đó vẫn được nhận và giữ; bật lại khôi phục đăng nhập với cùng mật khẩu và dữ liệu; tài khoản bị tắt được đánh dấu trong danh sách và bị loại khỏi thông báo; admin không được tự tắt login của mình, không được tắt hoặc xóa admin enabled cuối cùng; các yêu cầu đó bị từ chối, không đổi gì; việc kiểm "còn ít nhất một admin enabled khác" chạy trong cùng giao dịch có khóa với thao tác tắt; do đó khi hai admin tắt hoặc xóa nhau cùng lúc thì thao tác đến sau bị từ chối và luôn còn ít nhất một admin enabled | SRC-1#L116, SRC-8#L37, SRC-8#L80, SRC-10#L29, SRC-10#L53 |
| R-11 | Mỗi alias thuộc đúng một hub enabled; không gán alias vào hub bị tắt hoặc đầy; hub mang cờ retiring (DF-12) không nhận alias mới; ô chọn hub chỉ có hub enabled không mang cờ retiring còn chỗ, hiện tải/sức chứa và mặc định chọn hub ít tải nhất; khi mọi hub đầy thì từ chối với thông báo sức chứa và không ghi gì; login admin không chiếm slot hub | SRC-1#L120, SRC-1#L121, SRC-13#L33, SRC-13#L46 |
| R-12 | Quyết định sức chứa dùng tải của hub đọc từ Google ngay lúc quyết định (T-03), không dùng tải lưu trong app (DF-04); sức chứa mặc định của hub là 30 theo chính sách của công ty, sửa được từ 1 đến 30 (R-13); khi gửi lại một alias ở setup incomplete, group dở dang của chính alias đó không tính thêm vào tải (R-04) | SRC-1#L121, SRC-1#L337, SRC-1#L376, SRC-8#L38, SRC-8#L80, SRC-12#L25, SRC-12#L43 |
| R-13 | Admin xem mọi hub với tải và sức chứa, thêm hub chỉ bằng địa chỉ một user Workspace có licence (không màn hình đồng ý, không đăng nhập trình duyệt, không lưu token) sau khi app xác nhận mạo danh được hộp thư đó; địa chỉ không phải user có licence, đã là hub, hoặc là quản trị viên directory bị từ chối và không hub nào được thêm; hub bị tắt không còn trong ô chọn nhưng vẫn trong danh sách hub với ghi chú và lịch sử; admin bật lại được hub đã tắt khi app vẫn mạo danh được hộp thư đó, ngược lại bị từ chối; admin sửa được sức chứa của từng hub là số nguyên từ 1 đến 30, giá trị nhỏ hơn 1 hoặc lớn hơn 30 bị từ chối; tắt (không retire) một hub còn alias bị từ chối, muốn ngừng hub thì retire (R-21); sức chứa nhỏ hơn tải hiện có vẫn được lưu, hub chỉ ngừng nhận alias mới cho tới khi tải nhỏ hơn sức chứa, không alias nào bị chuyển đi | SRC-1#L122, SRC-1#L376, SRC-1#L386, SRC-7#L26, SRC-7#L29, SRC-7#L45, SRC-8#L39, SRC-8#L80 |
| R-14 | Báo cáo đối soát mỗi hub so alias gán trong app, địa chỉ Google chuyển về hub và tải đã lưu, liệt kê từng chênh lệch theo địa chỉ, không đếm login admin và địa chỉ không chuyển về hub; chạy theo yêu cầu và hằng ngày, cảnh báo vận hành khi có chênh lệch, và không thay đổi gì khi chưa có admin xác nhận; khi admin xác nhận một chênh lệch thuộc bất kỳ loại nào (Google có mà app không có, app có mà Google không chuyển về hub, tải lưu lệch), app chỉ cập nhật tải lưu (DF-04) và đánh dấu chênh lệch đã xem, không tự tạo hay gỡ gì trên Google; admin dùng chức năng tạo hoặc xóa để sửa; quy tắc này không có ngoại lệ, kể cả với địa chỉ còn trên hub cũ sau một lần chuyển hub; đối soát và health check hằng ngày chạy lúc 02:00 giờ công ty | SRC-1#L121, SRC-1#L337, SRC-8#L40, SRC-8#L80, SRC-12#L23, SRC-12#L43 |
| R-15 | Backend tới Google chỉ qua một service identity có domain-wide delegation, với token ngắn hạn lấy không cần key tải về và không thông tin đăng nhập cá nhân nào; Directory API mạo danh quản trị viên directory đặt trong cấu hình; backend mạo danh các hộp thư trong danh sách hub của chính môi trường đó, cộng quản trị viên directory, và chỉ trong đúng luồng cần chúng: hộp thư kiểm tra (R-07), hộp thư liên kết của admin (R-17), hub ứng viên khi thêm hoặc bật lại (R-13), hộp thư nhân viên đang chuyển đổi (R-18), tài khoản cũ đã đổi tên và địa chỉ đích của alias đang trở lại hộp thư thật trong suốt lượt chạy đó (SPEC-3/R-32, SRC-65#L17, SRC-65#L19); yêu cầu mạo danh hộp thư khác bị từ chối và ghi log; danh sách hộp thư kiểm tra và hộp thư liên kết của từng admin đặt trong cấu hình môi trường; hộp thư liên kết phải là hộp thư nhân viên có licence, không phải hub, alias hay hộp thư kiểm tra (R-17) | SRC-1#L122, SRC-1#L123, SRC-1#L124, SRC-1#L259, SRC-1#L260, SRC-1#L314, SRC-1#L356, SRC-1#L386, SRC-7#L28, SRC-8#L41, SRC-8#L80, SRC-10#L26, SRC-10#L53, SRC-12#L24, SRC-12#L43, SRC-65#L17, SRC-65#L19 |
| R-16 | Health check delegation lấy token cho từng scope, từng scope một, cho cả quản trị viên directory và hộp thư hub, và giải thích lỗi bằng lời dễ hiểu (thiếu scope, thiếu role ký token, delegation chưa ủy quyền, user thiếu hoặc bị khóa, API chưa bật); chạy theo yêu cầu từ khu admin, hằng ngày, và do người sửa delegation chạy theo yêu cầu ngay sau mỗi lần sửa ở Google console; bản kiểm cho mọi hub và mọi scope theo lịch giám sát là SPEC-4/R-06; cảnh báo vận hành khi lỗi; health check chạy tay đặt và gỡ dấu "không truy cập được" (SPEC-1/T-07) theo đúng điều kiện của health check tự động (SRC-12#L31): chỉ đặt dấu khi mạo danh hub thất bại, hub không tồn tại, hoặc lỗi Gmail API ở 2 lượt kiểm liên tiếp; lỗi Calendar hay Drive và lỗi Gmail API một lượt không đặt dấu; dấu chỉ được gỡ khi một lượt có mạo danh hub và Gmail API cùng đạt, lỗi Calendar hay Drive không ngăn gỡ dấu; lượt chạy tay và lượt tự động cùng tính vào "2 lượt liên tiếp" | SRC-1#L355, SRC-1#L369, SRC-1#L388, SRC-1#L482, SRC-11#L21, SRC-11#L42, SRC-12#L31, SRC-12#L43, SRC-13#L22, SRC-13#L46 |
| R-17 | Admin gửi một thông báo tới mọi alias active: mỗi alias nhận một thư riêng gửi tới chính nó từ hộp thư liên kết của admin, gửi song song tối đa 5 thư cùng lúc (giá trị cấu hình được); trước khi gửi admin xác nhận "Gửi <tiêu đề> tới N alias?" với N là alias enabled không phải admin sau khi bỏ trùng địa chỉ không phân biệt hoa thường; lỗi ở một người nhận không dừng phần còn lại; admin thấy tổng, số đã gửi và lỗi theo alias, và nhận một thư tóm tắt ở hộp thư liên kết; tiêu đề rỗng, nội dung rỗng, tiêu đề có CR hoặc LF, không có người nhận, hay admin không có hộp thư liên kết gửi được, mỗi trường hợp bị từ chối với thông báo riêng, không bao giờ dùng địa chỉ hub thay; tab trong tiêu đề được phép; hộp thư liên kết của từng admin đặt trong cấu hình môi trường (R-15), không có thao tác đặt hay sửa trên giao diện, và "gửi được" nghĩa là hộp thư đó là hộp thư nhân viên có licence, không phải hub, alias hay hộp thư kiểm tra, và app mạo danh được nó; app kiểm điều này khi khởi động và mỗi lần gửi, hộp thư không đạt thì coi như admin không có hộp thư liên kết gửi được; tiêu đề hoặc nội dung chỉ có ký tự trắng tính là rỗng; mỗi lần xác nhận gửi đúng một đợt, nút xác nhận bị khóa khi đang gửi; nút "gửi lại cho các alias lỗi" chỉ gửi tới các alias lỗi | SRC-1#L123, SRC-1#L260, SRC-1#L399, SRC-8#L41, SRC-8#L42, SRC-8#L80, SRC-10#L26, SRC-10#L53, SRC-12#L24, SRC-12#L43 |
| R-18 | Chuyển hộp thư nhân viên thành alias: chạy thử trước; kiểm hub đích còn chỗ (R-11); chép mail (theo SPEC-3/R-26 và SPEC-3/R-27), lịch và file của hộp thư nhân viên sang hub khi địa chỉ còn nhận thư (trong MVP chỉ chép mail: lịch và file chưa chép, kết quả job ghi rõ "lịch và file chưa chép" và hộp thoại xóa tài khoản cũ cảnh báo điều đó; trong MVP "phần chưa chép" và "bản sao đã kiểm" chỉ xét mail; chuyển hub và retire vẫn chưa bật, SRC-71#L17, SRC-71#L19), đây là đường duy nhất chuyển hộp thư nhân viên thành alias (SRC-67#L17, SRC-67#L20), và chỉ khi chép xong không còn phần chưa chép mới giải phóng địa chỉ; quá 5 lượt chép hoặc 60 phút mà vẫn còn phần chưa chép thì dừng, không đổi tên, địa chỉ vẫn ở hộp thư nhân viên, kết quả liệt kê phần chưa chép, có cảnh báo vận hành và admin chạy lại được; giải phóng địa chỉ bằng đổi tên tài khoản nhân viên thành `<phần trước @>.old-<yyyymmdd>@<tên miền>` theo ngày bắt đầu đổi tên ở múi giờ công ty, thêm hậu tố "-2", "-3"... khi tên đó đã có, tên được chốt một lần và giữ nguyên khi thử lại, chờ địa chỉ thôi trỏ về tài khoản đó và thử gỡ địa chỉ cũ mà Google tự thêm làm alias của tài khoản đã đổi tên cho tới khi nó thật sự mất, rồi mới gắn vào hub; bước chờ địa chỉ thôi trỏ về tài khoản đã đổi tên và bước gỡ alias Google tự thêm cùng có tối đa 10 phút tính từ lúc đổi tên xong, đúng 10 phút 0 giây vẫn tính như R-06, quá thì dừng (SRC-66#L29, SRC-66#L31); mỗi lần admin chạy lại bước này, app đọc Google trước, địa chỉ đã mất thì đi tiếp ngay, còn trỏ thì chờ thêm tối đa 10 phút tính từ lúc chạy lại (SRC-68#L21, SRC-68#L23); sau lần chép đạt, sau khi đổi tên và sau khi gắn vào hub có một thư thử gửi tới địa chỉ, và thư nào chưa tới hộp thư đang giữ địa chỉ sau 5 phút (đúng 5 phút 0 giây vẫn tính) thì dừng (SRC-66#L25, SRC-66#L27, SRC-67#L17); thư không chép được (lỗi từng thư của SPEC-3/R-27) được liệt kê trong kết quả, lượt chép còn thư lỗi tính là chưa đạt, và admin chạy lại kèm xác nhận chấp nhận bỏ đúng các thư đã liệt kê thì job đi tiếp, thư lỗi mới ngoài danh sách đó vẫn làm job dừng, tài khoản cũ vẫn giữ bản gốc của chúng (SRC-68#L25, SRC-68#L27); thư đã được xác nhận bỏ tính là đã xử lý khi xét bản sao đã kiểm, nên tài khoản cũ vẫn xóa được, và hộp thoại xóa có thêm dòng "N thư không chép được sẽ mất cùng tài khoản này" với N là số thư đã xác nhận bỏ (SRC-69#L17, SRC-69#L19); khi dừng, job báo bước lỗi, có cảnh báo vận hành, và admin chạy lại thì job đi tiếp từ bước dở mà không đổi tên lần nữa (SRC-65#L25, SRC-66#L29); sau khi gắn, alias chạy lại hai kiểm ready của R-07 trước khi gửi được; xóa tài khoản cũ là bước riêng, chỉ được làm sau khi hub giữ địa chỉ, một lần chép bù từ tài khoản cũ sau thời điểm hub giữ địa chỉ không còn phần chưa chép (bản sao đã kiểm), và đã thấy một thư thật (không phải thư thử) tới alias sau thời điểm hub giữ địa chỉ (SRC-1#L146), kèm hộp thoại xác nhận "Xóa tài khoản <tên đã đổi> (trước đây là <địa chỉ nhân viên>)? File Drive do tài khoản này sở hữu sẽ chuyển cho admin hoặc bị xóa theo cài đặt Workspace." và nút Xóa, không có xác nhận thì không xóa; chiều ngược lại (alias trở lại hộp thư thật) chỉ có một đường là SPEC-3/R-32, có chép thư, trong đó địa chỉ được gỡ khỏi hub trước khi tài khoản cũ được đổi tên trở lại (SRC-68#L17, SRC-68#L19); chiều ngược chép cả file và lịch nhưng sau MVP, MVP chỉ chép mail (SRC-69#L21, SRC-69#L23) | SRC-1#L124, SRC-1#L146, SRC-1#L356, SRC-1#L381, SRC-1#L385, SRC-1#L389, SRC-63#L19, SRC-63#L23, SRC-63#L27, SRC-63#L33, SRC-63#L37, SRC-63#L41, SRC-63#L45, SRC-65#L25, SRC-66#L25, SRC-66#L27, SRC-66#L29, SRC-66#L31, SRC-67#L17, SRC-67#L20, SRC-68#L17, SRC-68#L19, SRC-68#L21, SRC-68#L23, SRC-68#L25, SRC-68#L27, SRC-69#L17, SRC-69#L19, SRC-69#L21, SRC-69#L23 |
| R-19 | Trong MVP chuyển alias giữa các hub chưa bật và trả 501 cho tới khi có bộ chép lịch và file (SRC-71#L17, SRC-71#L19); chuyển alias giữa các hub làm từng alias một; chạy thử kiểm tổng chỗ trống của hub đích cho mọi alias trong lệnh trước khi ghi bất cứ gì; trong lúc chuyển mọi phiên của alias kết thúc (SPEC-1/R-10) và alias không gửi được; alias chỉ tính là đã chuyển khi Google xác nhận hub đích giữ địa chỉ, tài khoản trỏ tới hub đích, và hai kiểm ready của R-07 đạt trên hub đích; mail, lịch và file trước đó của alias được chép sang hub đích, và sau khi chuyển alias thấy chúng từ hub đích; thời gian địa chỉ không nhận thư được đo và báo cho từng alias (N-02); mỗi alias giữ chỗ trên hub đích theo R-04 trước khi đổi gì trên Google; chỗ của alias trên hub cũ được giữ suốt lần chuyển, kể cả sau khi xóa địa chỉ ở hub cũ; trong thời gian đó không lần tạo hay thao tác nào khác chiếm được chỗ đó; với từng alias, app xóa địa chỉ ở hub cũ rồi mới thêm ở hub đích, không bao giờ tạo trước địa chỉ trên hub đích; bước thêm ở hub đích theo R-06; thêm ở hub đích lỗi thì app thêm lại địa chỉ vào hub cũ và báo lỗi cho admin trong kết quả của alias đó, alias tiếp tục dùng hub cũ: tài khoản vẫn trỏ hub cũ, alias gửi và nhận thư trên hub cũ như trước khi chuyển; thêm lại vào hub cũ cũng lỗi thì tài khoản trỏ hub cũ, chỗ giữ ở hub đích được nhả, alias sang setup incomplete (X-19, X-20), vận hành nhận cảnh báo, và gửi lại theo R-04 dùng hub cũ; alias disabled trước khi chuyển được đánh dấu disabled_before_move (DF-11) và sau lần gửi lại thành công vẫn ở disabled (X-21); chép mail, lịch hay file lỗi sau khi hub đích đã giữ địa chỉ thì alias ở lại hub đích, tài khoản trỏ hub đích, không chuyển ngược về hub cũ; app tự thử lại phần chép lỗi; vẫn lỗi thì admin được báo trong kết quả của alias và vận hành nhận cảnh báo, cả hai liệt kê từng phần chưa chép | SRC-1#L357, SRC-1#L378, SRC-1#L380, SRC-1#L382, SRC-1#L385, SRC-1#L479, SRC-7#L30, SRC-7#L45, SRC-11#L27, SRC-11#L42, SRC-12#L23, SRC-12#L26, SRC-12#L43, SRC-13#L31, SRC-13#L32, SRC-13#L46, SRC-71#L17, SRC-71#L19 |
| R-20 | Nâng cấp plain alias có sẵn lên dạng group cùng địa chỉ: chạy thử trước; làm từng địa chỉ một; giữ send-as; danh sách thư của địa chỉ giống hệt trước và sau, và một thư thử từ người ngoài group tới nơi, trước khi sang địa chỉ kế; probe giao thư chịu giới hạn 10 phút của R-06; lệnh hàng loạt dừng ở địa chỉ đầu tiên không đạt, chạy lại thì bỏ qua địa chỉ đã nâng cấp; rollback khôi phục plain alias; báo thời gian địa chỉ không nhận thư; bỏ qua login admin | SRC-1#L358, SRC-1#L360, SRC-7#L27, SRC-7#L45 |
| R-21 | Trong MVP retire hub chưa bật và trả 501 cho tới khi có bộ chép lịch và file (SRC-71#L17, SRC-71#L19); thay đổi hàng loạt (chuyển nhiều alias, retire hub, chuyển dữ liệu) hiện preview mọi thay đổi trước khi áp dụng, preview không đổi gì, chạy lại an toàn và báo kết quả từng mục; retire hub chuyển mọi alias của nó, kết thúc phiên liên quan và giữ bản ghi hub ở trạng thái disabled; khi retire hub, preview đề xuất hub ít tải nhất cho từng alias và admin xác nhận; tổng chỗ trống không đủ thì từ chối toàn bộ trước khi ghi; hub còn alias ở setup incomplete hoặc clean-up pending thì retire bị từ chối cho tới khi các alias đó được xóa hoặc hoàn tất; khi retire bắt đầu chuyển, hub mang cờ retiring (DF-12): vẫn enabled nhưng không nhận alias mới; một alias chuyển lỗi giữa chừng thì các alias đã chuyển giữ nguyên ở hub mới, hub ở enabled với cờ retiring, admin thấy danh sách alias lỗi và chạy lại retire; hub chỉ sang disabled (retired, X-09) khi không còn alias nào | SRC-1#L354, SRC-1#L357, SRC-8#L43, SRC-8#L80, SRC-13#L33, SRC-13#L46, SRC-71#L17, SRC-71#L19 |
| R-22 | Hub, alias và cấu hình hub của app đang chạy được chuyển sang app mới; alias chuyển sang ở setup incomplete và chỉ thành enabled sau khi chạy lại hai kiểm ready của R-07; mật khẩu và login admin chuyển theo SPEC-1/R-20; vận hành chạy chuyển dữ liệu bằng công cụ có preview theo R-21; alias disabled ở app cũ được đánh dấu migrated_disabled (DF-10) và sang disabled sau khi qua kiểm ready (X-17); cờ này giữ qua mọi lần gửi lại theo R-04; do đó alias đó chỉ thành enabled khi admin bật tay (X-04); alias clean-up pending ở app cũ vào clean-up pending với phần còn sót qua chuyển trạng thái "nhập từ app cũ" (X-18) | BRIEF-1/C-88, SRC-4#L24, SRC-7#L31, SRC-7#L45, SRC-8#L44, SRC-8#L80, SRC-10#L28, SRC-10#L53 |
| R-23 | Mọi thao tác quản trị của SPEC này, gồm cả lần bị từ chối, tạo đúng một bản ghi audit chỉ thêm (actor, target, thời điểm, nguồn, kết quả): tạo, gửi lại, tắt, bật lại, xóa tài khoản; thêm, tắt, bật lại, retire, xóa hẳn, sửa sức chứa hub; chuyển alias; chuyển đổi hộp thư; nâng cấp plain alias; gửi thông báo; xác nhận đối soát. Ngoại lệ duy nhất: lời xóa tài khoản cũ sau chuyển đổi của admin cho một job chuyển đổi có tồn tại (ở bất kỳ trạng thái nào) mà chưa xác nhận (trường xác nhận thiếu hay khác true; lời lấy chữ hộp thoại, không xóa gì) không tạo bản ghi audit; lời của người không phải admin, lời cho job không tồn tại, và lời có xác nhận (xóa được hay bị từ chối) vẫn tạo đúng một bản ghi | SRC-1#L102, SRC-1#L327, SRC-81#L15, SRC-81#L19 |
| R-24 | Admin xóa hẳn một hub rỗng: chỉ hub ở disabled (S-07), không còn tài khoản nào trỏ tới (kể cả alias disabled, setup incomplete, clean-up pending) và không có job quản trị đang chạy trên hub; hub enabled bị từ chối với yêu cầu tắt trước, hub còn tài khoản bị từ chối kèm số tài khoản còn lại; lời xóa cần xác nhận ở server, thiếu xác nhận thì từ chối và không ghi gì; xóa thành công thì mọi dữ liệu do app giữ riêng cho hub (chỉ mục thư, con trỏ đồng bộ, chỗ giữ, dấu không truy cập được, mục đối soát) được xóa cùng hub trong một giao dịch, hub biến khỏi danh sách và ô chọn hub, và địa chỉ hub được thêm lại được như hub mới (R-13); thao tác chỉ xóa bản ghi trong app: hộp thư Google của hub, mail trong đó và quyền delegation giữ nguyên, app không xóa gì trên Google; lịch sử audit của hub được giữ (R-23); xóa hẳn kết thúc mọi phiên liên quan (không có, vì hub không còn tài khoản) | SRC-85#L15 |

<!-- decision: R-02 -->
| C: là login admin | C: địa chỉ đúng định dạng và thuộc domain cấu hình | C: tên hiển thị dài từ 1 tới 100 ký tự | C: hub enabled và còn chỗ | C: mật khẩu đạt SPEC-1/R-04 | A: kết quả |
| --- | --- | --- | --- | --- | --- |
| - | N | - | - | - | từ chối, không ghi gì; một phản hồi nêu lỗi địa chỉ cùng mọi lỗi tên hiển thị, hub (với alias) và mật khẩu khác |
| - | Y | N | - | - | từ chối, không ghi gì; một phản hồi nêu lỗi tên hiển thị cùng mọi lỗi hub (với alias) và mật khẩu khác |
| N | Y | Y | N | - | từ chối, không ghi gì; một phản hồi nêu lỗi hub kèm tải/sức chứa cùng mọi luật mật khẩu bị vi phạm |
| N | Y | Y | Y | N | từ chối, không ghi gì; một phản hồi nêu từng luật mật khẩu bị vi phạm |
| Y | Y | Y | - | N | từ chối, không ghi gì; một phản hồi nêu từng luật mật khẩu bị vi phạm |
| N | Y | Y | Y | Y | tiếp tục kiểm directory (R-03), rồi cấp phát |
| Y | Y | Y | - | Y | tiếp tục kiểm directory (R-03), rồi tạo login admin enabled không có hub |

<!-- decision: R-06 -->
| C: Google trả xung đột | C: hub dự định đang giữ địa chỉ | C: bước thêm ở hub đích khi chuyển hub và hub cũ chưa nhả địa chỉ | C: đọc lại thấy có hiệu lực trong ≤ 10 phút | A: kết quả bước |
| --- | --- | --- | --- | --- |
| N | - | - | Y | xong |
| N | - | - | N | lỗi, nêu tên bước |
| Y | Y | - | Y | xong |
| Y | Y | - | N | lỗi, nêu tên bước |
| Y | N | Y | Y | thử lại lệnh thêm với back-off; xong khi đọc lại thấy hub đích giữ địa chỉ |
| Y | N | Y | N | lỗi, nêu tên bước; R-19 thêm lại địa chỉ vào hub cũ |
| Y | N | N | - | lỗi ngay, nêu bên đang giữ |

<!-- decision: R-08 -->
| C: tài khoản đích là chính admin | C: tài khoản đích tồn tại | C: một thao tác tắt hoặc xóa admin khác đang giữ khóa | C: đích là admin enabled cuối cùng | C: mọi bước dọn Google xong | A: kết quả |
| --- | --- | --- | --- | --- | --- |
| Y | - | - | - | - | từ chối, không đổi gì |
| N | N | - | - | - | từ chối, not found |
| N | Y | Y | - | - | từ chối với thông báo "đang xử lý", không đổi gì |
| N | Y | N | Y | - | từ chối, không đổi gì |
| N | Y | N | N | Y | deleted |
| N | Y | N | N | N | clean-up pending, login bị chặn, phiên kết thúc, liệt kê phần còn sót |

<!-- decision: R-11 -->
| C: hub enabled | C: hub không mang cờ retiring | C: tải đọc từ Google < sức chứa | A: có trong ô chọn hub |
| --- | --- | --- | --- |
| N | - | - | không |
| Y | N | - | không |
| Y | Y | N | không |
| Y | Y | Y | có |

<!-- decision: R-17 -->
| C: tiêu đề không rỗng | C: nội dung không rỗng | C: tiêu đề không có CR hoặc LF | C: có ít nhất một người nhận | C: admin có hộp thư liên kết gửi được | A: kết quả |
| --- | --- | --- | --- | --- | --- |
| N | - | - | - | - | từ chối, lỗi tiêu đề rỗng |
| Y | N | - | - | - | từ chối, lỗi nội dung rỗng |
| Y | Y | N | - | - | từ chối, lỗi xuống dòng trong tiêu đề |
| Y | Y | Y | N | - | từ chối, lỗi không có người nhận |
| Y | Y | Y | Y | N | từ chối, nêu lý do và cách sửa hộp thư liên kết |
| Y | Y | Y | Y | Y | hỏi xác nhận rồi gửi |

## 6. Permissions

<!-- Columns after Action are actors: BRIEF-n/A-nn. Cells: Y, N, or a rule code (R-nn) meaning "allowed when that rule holds". -->

| Code | Action | BRIEF-1/A-01 Alias user | BRIEF-1/A-02 Admin |
| --- | --- | --- | --- |
| P-01 | Liệt kê tài khoản | N | Y |
| P-02 | Tạo alias hoặc login admin | N | R-02 |
| P-03 | Tắt hoặc bật lại login | N | R-10 |
| P-04 | Xóa alias hoặc login admin | N | R-08 |
| P-05 | Thêm, tắt hoặc bật lại hub | N | R-13 |
| P-06 | Chạy health check delegation | N | Y |
| P-07 | Xem báo cáo đối soát hub | N | Y |
| P-08 | Gửi thông báo tới mọi alias | N | R-17 |
| P-09 | Chuyển hộp thư nhân viên thành alias và ngược lại | N | R-18 |
| P-10 | Chuyển alias giữa các hub | N | R-19 |
| P-11 | Nâng cấp plain alias lên dạng group | N | R-20 |
| P-12 | Sửa sức chứa hub | N | R-13 |
| P-13 | Retire hub | N | R-21 |
| P-15 | Xóa hẳn hub rỗng | N | R-24 |
| P-14 | Xác nhận một chênh lệch đối soát | N | R-14 |

## 7. Flows

### F-01 Tạo alias

1. Admin nhập địa chỉ, tên hiển thị, hub và mật khẩu ban đầu; ô chọn hub chỉ có hub enabled còn chỗ, mặc định là hub ít tải nhất (R-11).
2. Server kiểm đầu vào theo bảng quyết định của R-02; lỗi thì dừng, không ghi gì, ghi audit kết quả từ chối (R-23).
3. Server kiểm directory Google tìm chủ đang giữ địa chỉ (R-03); có xung đột thì dừng, nêu tên xung đột, không ghi gì.
4. Tạo login ở setup incomplete (S-01), rồi tạo group trên hub (R-05), đăng ký send-as, chuẩn bị lịch và thư mục (R-04); mỗi bước đọc lại từ Google trong tối đa 10 phút (R-06).
5. Bước lỗi: tài khoản ở setup incomplete, bước được nêu tên (X-10); admin gửi lại cùng địa chỉ để chỉ làm các bước còn thiếu (R-03, R-04).
6. Hai thư thử đạt thì alias ready và enabled (R-07, X-01); quá hạn thì alias ở setup incomplete, không đăng nhập, không gửi mail được (R-07).
7. Ghi audit (R-23).

### F-02 Xóa alias

1. Admin bấm Delete; hộp thoại nêu tên alias trước khi làm gì, ở mọi lần bấm (R-08).
2. Xóa chính mình hoặc tài khoản không tồn tại bị từ chối (R-08).
3. App hỏi Google các tài nguyên đang tồn tại cho địa chỉ đó và gỡ từng cái, chờ Google xác nhận đã mất (R-09).
4. Mọi bước xong thì tài khoản bị xóa (X-05, X-08, X-11); một bước lỗi thì login bị chặn, phiên kết thúc và tài khoản ở clean-up pending với danh sách phần còn sót (X-06, X-12, X-13).
5. Bấm Delete lần nữa chỉ thử lại phần còn sót (X-07, X-14); ghi audit (R-23).

### F-03 Thêm hub

1. Admin nhập địa chỉ một user Workspace có licence (R-13).
2. Địa chỉ không phải user có licence, đã là hub, hoặc là quản trị viên directory thì bị từ chối (R-13).
3. App xác nhận mạo danh được hộp thư đó qua delegation (R-13, R-15); lỗi thì không thêm hub và giải thích theo health check (R-16).
4. Hub được bật và chọn được ngay (S-06); ghi audit (R-23).

### F-04 Tắt và bật lại login

1. Admin tắt một tài khoản enabled (X-03); phiên kết thúc, mail tới địa chỉ vẫn được nhận (R-10).
2. Tắt tài khoản setup incomplete, disabled hoặc clean-up pending bị từ chối, không đổi gì; tắt chính mình hay admin enabled cuối cùng bị từ chối, việc kiểm chạy trong giao dịch có khóa và thao tác đến sau bị từ chối (R-10).
3. Admin bật lại một tài khoản disabled (X-04); đăng nhập lại bằng cùng mật khẩu (R-10).

### F-05 Gửi thông báo

1. Admin nhập tiêu đề và nội dung; kiểm theo bảng quyết định của R-17, lỗi thì từ chối với thông báo riêng và không gửi gì.
2. App đếm N alias nhận và hỏi "Gửi <tiêu đề> tới N alias?" (R-17).
3. App gửi từng thư riêng từ hộp thư liên kết của admin, tối đa 5 thư cùng lúc; lỗi ở một người nhận không dừng phần còn lại (R-17).
4. Admin thấy tổng, số đã gửi, lỗi theo alias, và nhận thư tóm tắt ở hộp thư liên kết (R-17).

### F-06 Chuyển alias giữa các hub

1. Admin chạy thử; tổng chỗ trống của hub đích không đủ cho mọi alias trong lệnh thì dừng trước khi ghi (R-19, R-21).
2. Với từng alias: giữ chỗ trên hub đích trong giao dịch có khóa (R-04) và giữ chỗ của alias trên hub cũ suốt lần chuyển, kết thúc phiên, chặn gửi, xóa địa chỉ ở hub cũ rồi thêm ở hub đích, thử lại khi hub cũ chưa nhả địa chỉ (R-06, R-19).
3. Thêm ở hub đích lỗi thì app thêm lại địa chỉ vào hub cũ, alias và tài khoản tiếp tục dùng hub cũ, admin thấy lỗi của alias đó; thêm lại cũng lỗi thì tài khoản trỏ hub cũ, chỗ giữ ở hub đích được nhả, alias sang setup incomplete (X-19, X-20), vận hành nhận cảnh báo, và gửi lại dùng hub cũ; alias disabled trước khi chuyển vẫn disabled sau lần gửi lại thành công (R-19, R-04, X-21).
4. Thêm đạt thì tạo lại send-as, trỏ tài khoản tới hub đích, chép mail, lịch và file; chép lỗi thì alias ở lại hub đích, app tự thử lại phần chép lỗi, vẫn lỗi thì báo admin và cảnh báo vận hành kèm danh sách phần chưa chép (R-19).
5. Alias chỉ tính là đã chuyển khi đọc lại từ hub đích thấy địa chỉ và hai kiểm ready đạt (R-19, R-07); thời gian địa chỉ không nhận thư được báo (N-02); lỗi thì báo kết quả theo từng alias, chạy lại chỉ làm phần còn lại (R-21).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |
| AC-01 | 2 alias, 1 admin không có hub, 1 alias đã được cấp vai trò admin trên hub-1, và 1 tài khoản clean-up pending | admin mở danh sách tài khoản | 5 dòng, tổng số là 5; dòng admin gốc có dấu admin và không có hub; dòng alias được nâng lên admin có dấu admin và hub-1; dòng clean-up pending hiện trạng thái đó; phản hồi không có trường mật khẩu, mã băm hay bí mật nào | R-01, P-01 |
| AC-02 | một phiên alias | lần lượt gọi từng chức năng P-01 tới P-14, bỏ qua màn hình admin | mỗi lời gọi trả 403 và không có gì thay đổi | P-01, P-02, P-03, P-04, P-05, P-06, P-07, P-08, P-09, P-10, P-11, P-12, P-13, P-14 |
| AC-03 | hub-1 enabled 10/30 | admin tạo alias với tên hiển thị dài đúng 100 ký tự | tài khoản được tạo | R-02 |
| AC-04 | hub-1 enabled 10/30 | admin tạo alias với tên hiển thị dài 101 ký tự | từ chối, không có tài khoản, tải hub-1 vẫn 10, không có lệnh nào tới Google, có một bản ghi audit kết quả từ chối | R-02, R-23 |
| AC-05 | domain cấu hình là inapps.net | admin tạo alias "An.Nguyen@InApps.net" | tài khoản lưu địa chỉ "an.nguyen@inapps.net" | R-02 |
| AC-06 | domain cấu hình là inapps.net | admin tạo alias "an@gmail.com" | từ chối với lỗi địa chỉ, không ghi gì | R-02 |
| AC-07 | hub-1 enabled 10/30 | admin tạo alias với mật khẩu "abc123" | từ chối, phản hồi nêu từng luật mật khẩu bị vi phạm, không ghi gì | R-02 |
| AC-08 | hub-2 disabled | admin gửi yêu cầu tạo alias trên hub-2 | từ chối với lỗi hub, không ghi gì | R-02, R-11 |
| AC-09 | Google chuyển 30 địa chỉ về hub-3 (sức chứa 30) | admin tạo alias trên hub-3 | từ chối với thông báo hub đầy kèm 30/30, không có tài khoản và không có group nào được tạo | R-02, R-11, R-12 |
| AC-10 | Google chuyển 29 địa chỉ về hub-3 (sức chứa 30) | admin tạo alias trên hub-3 | tài khoản được tạo ở setup incomplete | R-11, R-12 |
| AC-11 | "binh.tran@inapps.net" là một user Workspace có licence | admin tạo alias "binh.tran@inapps.net" | từ chối, thông báo nêu đó là user Workspace, không có tài khoản, thay đổi tải hub hay thay đổi Google | R-03, F-01 |
| AC-12 | địa chỉ chưa ai giữ, hub-1 10/30 | admin tạo alias và mọi bước cấp phát cùng hai thư thử đạt | admin thấy kết quả từng bước, tài khoản đi từ setup incomplete sang enabled, lịch và thư mục riêng có trước lần đăng nhập đầu | R-04, R-07, X-01, F-01 |
| AC-13 | lần tạo alias "giang@inapps.net" trên hub-1 trước dừng vì bước send-as lỗi, group "giang@inapps.net" của hub-1 đã tồn tại | admin gửi lại cùng địa chỉ | kiểm directory không từ chối vì group là của chính alias đó trên hub-1; chỉ bước send-as được chạy, không có group thứ hai nào được tạo, tài khoản ở setup incomplete tới khi đạt (X-10) | R-03, R-04, X-10, F-01 |
| AC-14 | alias "giang@inapps.net" vừa cấp phát trên hub-1 "hub1@inapps.net" | đọc thành viên và cài đặt của group "giang@inapps.net" từ Google | danh sách thành viên chỉ có "hub1@inapps.net" | R-05 |
| AC-15 | alias "chi.le@inapps.net" đã cấp phát | một đồng nghiệp cùng Workspace gửi thư và lời mời họp tới alias | thư và lời mời tới hộp thư hub của alias và giữ "chi.le@inapps.net" trong To, Delivered-To và danh sách khách | R-05 |
| AC-16 | Google trả xung đột khi thêm địa chỉ, và hub-1 (hub dự định) đang giữ địa chỉ đó | bước cấp phát chạy | bước được tính là xong | R-06 |
| AC-17 | Google trả xung đột, hub-2 đang giữ địa chỉ, không có lệnh chuyển hub nào | bước cấp phát trên hub-1 chạy | bước thất bại ngay, thông báo nêu hub-2 là bên đang giữ | R-06 |
| AC-18 | Google báo thành công nhưng đọc lại không thấy group trong suốt 10 phút | bước cấp phát chạy | bước báo lỗi, tài khoản ở setup incomplete | R-06, X-10 |
| AC-19 | alias có send-as nhưng thư thử từ alias tới nơi với From là địa chỉ hub | chạy kiểm ready | alias không ready, đăng nhập bị từ chối và gửi mail bị chặn | R-07 |
| AC-20 | alias "dung.pham@inapps.net" enabled | admin bấm Delete | hộp thoại nêu "dung.pham@inapps.net" xuất hiện trước khi có gì thay đổi | R-08, F-02 |
| AC-21 | admin "admin@inapps.net" đang đăng nhập | admin xóa chính tài khoản "admin@inapps.net" | từ chối, không đổi gì | R-08, P-04 |
| AC-22 | không có tài khoản "khong.co@inapps.net" | admin xóa "khong.co@inapps.net" | từ chối với not found | R-08 |
| AC-23 | alias enabled có 1 phiên đang mở, bước gỡ send-as trên hub lỗi | admin xóa alias | login bị chặn ngay, phiên đang mở trả 401 ở request tiếp theo, tài khoản ở clean-up pending, danh sách phần còn sót chỉ có send-as | R-08, X-06, F-02 |
| AC-24 | tài khoản ở clean-up pending với phần còn sót là send-as | admin bấm Delete lần nữa, xác nhận hộp thoại, và bước gỡ send-as đạt | hộp thoại nêu tên alias xuất hiện lại; chỉ bước gỡ send-as được chạy và tài khoản chuyển sang deleted | R-08, X-07, F-02 |
| AC-25 | tài khoản ở clean-up pending, bước gỡ send-as lại lỗi | admin bấm Delete lần nữa | tài khoản vẫn ở clean-up pending với phần còn sót là send-as | R-08, X-14 |
| AC-26 | một alias dạng group, sau đó được cấp vai trò admin, và có một tài khoản Google soạn tài liệu liên kết | admin xóa alias | group, send-as và tài khoản Google liên kết bị gỡ, Google xác nhận chúng không còn, thư gửi tới địa chỉ sau đó không tới hub | R-09, X-05 |
| AC-27 | một alias ở setup incomplete, chỉ group đã được tạo | admin xóa alias | app hỏi Google, gỡ group, và tài khoản chuyển sang deleted | R-09, X-11 |
| AC-28 | alias ở setup incomplete, bước gỡ group lỗi | admin xóa alias | tài khoản ở clean-up pending với phần còn sót là group | R-08, X-12 |
| AC-29 | alias enabled có 2 phiên đang mở | admin tắt login | cả 2 phiên bị từ chối ở request tiếp theo, đăng nhập bị từ chối, tài khoản có dấu disabled trong danh sách | R-10, X-03, P-03, F-04 |
| AC-30 | alias disabled | một người ngoài gửi thư tới địa chỉ alias | thư được nhận và giữ trong hub | R-10 |
| AC-31 | alias disabled | admin bật lại login | alias đăng nhập được bằng mật khẩu cũ và thấy dữ liệu như trước | R-10, X-04, F-04 |
| AC-32 | alias disabled | admin tắt lại tài khoản đó | từ chối, không đổi gì | R-10, F-04 |
| AC-33 | alias enabled | admin bật lại tài khoản đó | từ chối, không đổi gì | R-10 |
| AC-34 | tài khoản ở clean-up pending | admin tắt tài khoản đó | từ chối, không đổi gì | R-08, F-04 |
| AC-35 | alias disabled, mọi bước dọn Google đạt | admin xóa alias | tài khoản chuyển sang deleted | R-08, X-08 |
| AC-36 | alias disabled, bước gỡ group lỗi | admin xóa alias | tài khoản ở clean-up pending với phần còn sót là group | R-08, X-13 |
| AC-37 | tài khoản đã deleted | admin gọi tắt, bật lại, xóa hoặc chuyển hub tài khoản đó | mỗi lời gọi trả not found | R-08 |
| AC-38 | hub-A enabled 29/30, hub-B enabled 8/30, hub-C enabled 30/30, hub-D disabled | admin mở form tạo alias | ô chọn chỉ có hub-A (29/30) và hub-B (8/30), mặc định chọn hub-B | R-11 |
| AC-39 | mọi hub enabled đều 30/30 | admin tạo alias | từ chối với thông báo sức chứa, không ghi gì | R-11 |
| AC-40 | hub-1 enabled 10/30, "an.admin@inapps.net" chưa ai giữ | admin tạo login admin "an.admin@inapps.net" không chọn hub | login admin enabled ngay, không có hub, tải hub-1 vẫn 10 | R-02, R-11, X-02 |
| AC-41 | app lưu tải hub-1 là 28, Google chuyển 30 địa chỉ về hub-1 | admin mở form tạo alias | hub-1 không có trong ô chọn | R-12 |
| AC-42 | "hub6@inapps.net" là user Workspace có licence và mạo danh được | admin thêm hub "hub6@inapps.net" | hub enabled và có trong ô chọn ngay, không có màn hình đồng ý hay đăng nhập trình duyệt | R-13, F-03, P-05 |
| AC-43 | "hub7@inapps.net" không mạo danh được vì delegation chưa ủy quyền | admin thêm hub "hub7@inapps.net" | không hub nào được thêm, thông báo nêu delegation chưa ủy quyền và cách sửa | R-13, R-16, F-03 |
| AC-44 | hub-2 enabled có lịch sử và 0 alias | admin tắt hub-2 | hub-2 không còn trong ô chọn, vẫn có trong danh sách hub với ghi chú và lịch sử | R-13, X-16 |
| AC-45 | hub-2 disabled | admin tắt hub-2 lần nữa | từ chối, không đổi gì | R-13 |
| AC-46 | Google chuyển "x@inapps.net" về hub-1 nhưng app không có tài khoản đó; một login admin không có hub | chạy báo cáo đối soát | báo cáo liệt kê "x@inapps.net" là chênh lệch của hub-1, không liệt kê login admin, vận hành nhận cảnh báo, app không thay đổi gì | R-14, P-07 |
| AC-47 | danh sách hub của môi trường không có "ceo@inapps.net", và "ceo@inapps.net" không là hộp thư kiểm tra, hộp thư liên kết, hub ứng viên hay hộp thư đang chuyển đổi | backend yêu cầu token mạo danh "ceo@inapps.net" | yêu cầu bị từ chối và ghi log | R-15 |
| AC-48 | một môi trường đang chạy | quét kho dữ liệu, kho file, cấu hình và gói triển khai | không có file key service account, refresh token hay mật khẩu cá nhân nào | R-15 |
| AC-49 | scope Gmail bị gỡ khỏi delegation | admin chạy health check delegation | kết quả lỗi nêu đúng scope Gmail, nguyên nhân scope chưa ủy quyền và cách sửa, vận hành nhận cảnh báo | R-16, P-06 |
| AC-50 | 4 alias enabled, 1 alias disabled, 1 admin | admin gửi thông báo tiêu đề "Họp toàn công ty" | admin được hỏi "Gửi Họp toàn công ty tới 4 alias?" | R-17, P-08, F-05 |
| AC-51 | 4 alias nhận, gửi tới alias thứ 2 lỗi | admin xác nhận gửi | 3 alias nhận mỗi người một thư riêng gửi tới chính mình, admin thấy tổng 4, đã gửi 3, lỗi 1 kèm địa chỉ, và hộp thư liên kết nhận thư tóm tắt | R-17, F-05 |
| AC-52 | tiêu đề "Hi" + CR LF + "Bcc: x@evil.com" | admin gửi thông báo | từ chối với lỗi xuống dòng trong tiêu đề, không thư nào được dựng hay gửi | R-17 |
| AC-53 | admin không có hộp thư liên kết | admin gửi thông báo | từ chối với thông báo nêu lý do và cách sửa, không thư nào gửi từ địa chỉ hub | R-17 |
| AC-54 | hộp thư nhân viên "em.vo@inapps.net" sẽ chuyển thành alias | admin chạy thử chuyển đổi | chạy thử liệt kê thứ sẽ chép và đổi, không có gì thay đổi | R-18, P-09 |
| AC-55 | địa chỉ "em.vo@inapps.net" chưa được gắn vào hub | admin xóa tài khoản nhân viên cũ | từ chối, tài khoản cũ còn nguyên | R-18 |
| AC-56 | hub-4 đang 28/30 | admin chạy thử chuyển 3 alias sang hub-4 | chạy thử dừng trước khi ghi bất cứ gì, báo hub-4 chỉ còn 2 chỗ cho 3 alias | R-19, R-21, P-10, F-06 |
| AC-57 | Google đã giữ địa chỉ trên hub đích nhưng thư thử từ alias tới nơi với From là địa chỉ hub đích | quá trình chuyển alias kiểm kết quả | alias chưa được tính là đã chuyển, alias không gửi được, kết quả của alias đó là lỗi | R-19, F-06 |
| AC-58 | một plain alias "phuc@inapps.net" trên hub-1 có 12 thư, và một địa chỉ đã là group | admin chạy nâng cấp | "phuc@inapps.net" thành group với hub-1 là thành viên, send-as còn, danh sách 12 thư giống hệt trước, một thư thử từ người ngoài group tới nơi, báo cáo nêu thời gian địa chỉ không nhận thư; địa chỉ đã là group bị bỏ qua | R-20, P-11 |
| AC-59 | một lệnh chuyển 5 alias đã hoàn tất | admin chạy lại cùng lệnh | không có thay đổi nào, kết quả từng mục là đã xong | R-21 |
| AC-60 | hub-5 enabled có 3 alias, các hub khác còn tổng 10 chỗ | admin chạy thử retire hub-5 rồi retire thật | chạy thử liệt kê 3 lần chuyển và không đổi gì; sau khi retire 3 alias ở hub khác, không alias hay phiên nào còn trỏ tới hub-5, hub-5 ở disabled | R-21, X-09, P-13 |
| AC-61 | app đang chạy có 5 hub và 60 alias | chạy chuyển dữ liệu sang app mới | app mới có 5 hub và 60 tài khoản alias, mỗi alias trỏ đúng hub như app cũ | R-22 |
| AC-62 | admin tạo một alias thành công | đọc nhật ký audit | có đúng một bản ghi với actor là admin, target là alias, thời điểm, nguồn và kết quả | R-23 |
| AC-63 | bước tạo group trên hub-1, đọc lại từ Google lần đầu thấy group ở phút thứ 9 giây 59 | bước cấp phát chạy | bước được tính là xong | R-06 |
| AC-64 | bước tạo group trên hub-1, đọc lại không thấy group cho tới 10 phút 1 giây | bước cấp phát chạy | bước báo lỗi có nêu tên bước, tài khoản ở setup incomplete | R-06, X-10 |
| AC-65 | hộp thư kiểm tra cấu hình là "probe@inapps.net", alias "lan@inapps.net" đã có send-as | chạy kiểm ready | backend được mạo danh "probe@inapps.net" trong luồng này; thư thử từ alias được đọc ở "probe@inapps.net" với From là "lan@inapps.net"; alias thành enabled | R-07, R-15, X-01 |
| AC-66 | hub-3 enabled với sức chứa 30 và tải 0 | admin lần lượt đặt sức chứa 0, 1, 30, 31 | 0 và 31 bị từ chối, sức chứa không đổi; 1 và 30 được lưu | R-13, P-12 |
| AC-67 | hub-2 disabled, app vẫn mạo danh được hộp thư hub-2 | admin bật lại hub-2 | hub-2 ở enabled và có lại trong ô chọn hub | R-13, X-15, P-05 |
| AC-68 | hub-2 disabled, delegation không còn cho mạo danh hộp thư hub-2 | admin bật lại hub-2 | bị từ chối kèm lời giải thích của health check, hub-2 vẫn disabled | R-13, R-16 |
| AC-69 | alias "an@inapps.net" ở setup incomplete | admin tắt login | bị từ chối, trạng thái vẫn setup incomplete | R-10 |
| AC-70 | tài khoản "binh@inapps.net" ở clean-up pending | admin bật lại login | bị từ chối, trạng thái vẫn clean-up pending | R-08, R-10 |
| AC-71 | alias "chi@inapps.net" trên hub-1 có 3 thư, 1 sự kiện và 2 file | admin chuyển alias sang hub-2 | việc chuyển chỉ được tính là xong khi 3 thư, 1 sự kiện và 2 file đã ở hub-2; sau đó alias thấy đủ chúng từ hub-2 | R-19 |
| AC-72 | app đang chạy có alias "dung@inapps.net" enabled | chạy chuyển dữ liệu sang app mới | trong app mới "dung@inapps.net" ở setup incomplete, chưa đăng nhập được; sau khi hai thư thử đạt thì thành enabled | R-22, R-07, X-01 |
| AC-73 | group "giang@inapps.net" vừa tạo | đọc cài đặt group từ Google | nhận mail từ mọi người, chỉ tham gia qua lời mời, không cho thành viên ngoài, không kiểm duyệt, có lưu trữ thư | R-05 |
| AC-74 | một người ngoài "y@gmail.com" | gửi yêu cầu tự tham gia group "giang@inapps.net" | yêu cầu bị từ chối | R-05 |
| AC-75 | đăng ký send-as trả lỗi "sendAsEmail is not a valid user or group" ở hai lần đầu rồi thành công | bước send-as chạy | bước thử lại theo back-off và xong ở lần thứ 3 | R-06 |
| AC-76 | đăng ký send-as trả lỗi thiếu quyền | bước send-as chạy | bước báo lỗi ngay ở lần đầu, không thử lại | R-06 |
| AC-77 | đang chuyển alias "chi@inapps.net" từ hub-1 sang hub-2, địa chỉ vừa được xóa ở hub-1, lệnh thêm trên hub-2 bị Google trả xung đột ở hai lần đầu vì hub-1 chưa nhả địa chỉ, lần thứ 3 đạt và đọc lại thấy hub-2 giữ địa chỉ ở phút thứ 1 | bước thêm địa chỉ trên hub-2 chạy | bước thử lại lệnh thêm với back-off, không báo lỗi, xong ở phút thứ 1, không có lệnh thêm lại nào tới hub-1 | R-06, R-19, F-06 |
| AC-78 | thư thử tới alias chưa tới hub sau 10 phút | chạy kiểm ready | alias ở setup incomplete, bước "thư thử đến" được nêu tên là lỗi | R-07, X-10 |
| AC-79 | alias "chi@inapps.net" trên hub-1 có 1 phiên đang mở | admin bắt đầu chuyển alias sang hub-2 | phiên trả 401 ở request tiếp theo; trong lúc chuyển alias không gửi được thư | R-19 |
| AC-80 | alias đã chuyển xong | đọc kết quả chuyển | kết quả nêu thời gian địa chỉ không nhận thư của alias, tính bằng giây | R-19, N-02 |
| AC-81 | "giang@inapps.net" là group alias của hub-1 | admin thêm "giang@inapps.net" làm hub | bị từ chối vì không phải user có licence, không hub nào được thêm | R-13, F-03 |
| AC-82 | "hub1@inapps.net" đã là hub | admin thêm "hub1@inapps.net" làm hub lần nữa | bị từ chối, không có hub thứ hai | R-13 |
| AC-83 | địa chỉ quản trị viên directory cấu hình là "dir-admin@inapps.net" | admin thêm "dir-admin@inapps.net" làm hub | bị từ chối | R-13 |
| AC-84 | hộp thư nhân viên "em.vo@inapps.net" vừa được đổi tên và Google tự thêm "em.vo@inapps.net" làm alias của tài khoản đã đổi tên sau 4 phút | chuyển đổi tiếp tục | app thử gỡ alias tự thêm tới khi Google không còn liệt kê nó, rồi mới gắn địa chỉ vào hub | R-18 |
| AC-85 | hộp thư nhân viên chuyển đổi xong thành alias | kiểm sau chuyển đổi | alias chạy lại hai kiểm ready và chỉ gửi được sau khi đạt | R-18, R-07 |
| AC-86 | alias "em.vo@inapps.net" chuyển về hộp thư thật, tài khoản "em.vo.old-20261106@inapps.net" còn | chạy chuyển đổi ngược | thư của alias được chép vào tài khoản cũ trước, rồi địa chỉ được gỡ khỏi hub trước khi tài khoản được đổi tên trở lại | R-18 |
| AC-87 | admin bấm xóa tài khoản nhân viên cũ sau khi hub đã giữ địa chỉ, bản sao đã kiểm và đã thấy một thư thật tới alias | admin xác nhận | admin thấy hộp thoại "Xóa tài khoản em.vo.old-20261106@inapps.net (trước đây là em.vo@inapps.net)? File Drive do tài khoản này sở hữu sẽ chuyển cho admin hoặc bị xóa theo cài đặt Workspace." với nút Xóa trước khi xóa; khi job đã có 2 thư được xác nhận bỏ, hộp thoại có thêm dòng "2 thư không chép được sẽ mất cùng tài khoản này" và vẫn xóa được; gọi xóa không kèm xác nhận bị từ chối và tài khoản còn nguyên | R-18 |
| AC-156 | hộp thư nhân viên "em.vo@inapps.net" chuyển thành alias; job bắt đầu 23:50 ngày 05/11/2026 giờ công ty, lần chép đầu còn 1 thư chưa chép, lần chép thứ hai xong lúc 00:10 ngày 06/11/2026 giờ công ty | chuyển đổi chạy | tài khoản chưa bị đổi tên và "em.vo@inapps.net" vẫn nhận thư ở hộp thư cũ cho tới khi lần chép sau không còn phần chưa chép; sau đó tài khoản thành "em.vo.old-20261106@inapps.net" | R-18 |
| AC-157 | đã có tài khoản "em.vo.old-20261106@inapps.net"; "em.vo@inapps.net" chuyển thành alias lần nữa ngày 06/11/2026 | chuyển đổi đổi tên tài khoản, lần đổi tên đầu lỗi rồi thử lại sau 00:00 ngày 07/11/2026 | tài khoản thành "em.vo.old-20261106-2@inapps.net" và giữ đúng tên đó khi thử lại | R-18 |
| AC-158 | hộp thư nhân viên nhận thư liên tục, mỗi lượt chép còn phần chưa chép | chuyển đổi chạy 5 lượt chép trong 40 phút | job dừng sau lượt thứ 5, tài khoản không bị đổi tên, "em.vo@inapps.net" vẫn nhận thư ở hộp thư cũ, kết quả liệt kê phần chưa chép và có một cảnh báo vận hành | R-18 |
| AC-159 | hub đã giữ "em.vo@inapps.net"; 1 thư tới tài khoản đã đổi tên lúc Google còn trỏ địa chỉ về nó | admin xóa tài khoản cũ | trước đó app đã chép bù thư này sang hub; khi lần chép bù còn phần chưa chép thì từ chối xóa và tài khoản cũ còn nguyên | R-18 |
| AC-160 | "em.vo@inapps.net" đang chuyển thành alias; đổi tên xong lúc 22:00:00; Google còn liệt kê "em.vo" là alias của tài khoản đã đổi tên sau 22:10:00 | Chuyển đổi chạy | Ngay sau 22:10:00 job dừng, chưa gắn vào hub, kết quả báo lỗi bước chờ, có một cảnh báo vận hành; admin chạy lại lúc 22:20:00 khi địa chỉ đã mất thì tài khoản giữ tên đã đổi và job đi tiếp ngay từ bước gắn vào hub | R-18 |
| AC-161 | "em.vo@inapps.net" đang chuyển thành alias; thư thử gửi lúc 22:00:00 sau khi đổi tên | Thư thử chưa tới hộp thư đang giữ địa chỉ sau 22:05:00 | Ngay sau 22:05:00 job dừng ở bước đó, chưa gắn vào hub, kết quả báo thư thử không tới, có một cảnh báo vận hành | R-18 |
| AC-162 | Đổi tên xong lúc 22:00:00; địa chỉ thôi trỏ về tài khoản đã đổi tên và Google hết liệt kê alias tự thêm đúng lúc 22:10:00 | Chuyển đổi chạy | Job không dừng, địa chỉ được gắn vào hub | R-18 |
| AC-163 | Job của "em.vo@inapps.net" đã dừng ở bước chờ lúc 22:10:00; Google vẫn liệt kê "em.vo" là alias của tài khoản đã đổi tên tới 22:25:00 rồi mới hết | Admin chạy lại lúc 22:20:00 | Job không đổi tên lần nữa, chờ tiếp và gắn vào hub sau 22:25:00 (trong 10 phút từ 22:20:00); nếu Google còn liệt kê sau 22:30:00 thì job dừng lại ở bước chờ | R-18 |
| AC-164 | Thư thử gửi lúc 22:00:00 sau khi đổi tên tới hộp thư đang giữ địa chỉ đúng lúc 22:05:00 | Chuyển đổi chạy | Job không dừng ở bước thư thử | R-18 |
| AC-165 | Lượt chép mail của "em.vo@inapps.net" xong với 1 thư lỗi m7 mà mọi lần chạy lại đều lỗi | Chuyển đổi chạy; rồi admin chạy lại không xác nhận; rồi admin chạy lại kèm xác nhận bỏ m7 | Lần đầu và lần chạy lại không xác nhận: job dừng ở bước chép, chưa đổi tên, kết quả liệt kê m7; lần chạy lại có xác nhận: job đi tiếp và đổi tên; m7 vẫn ở tài khoản em.vo.old-20261106@inapps.net; nếu ở lần chạy có xác nhận một thư m8 mới cũng lỗi thì job vẫn dừng và liệt kê m8 | R-18 |
| AC-167 | "em.vo@inapps.net" chuyển thành alias, mọi bước đạt | Chuyển đổi chạy | Ba thư thử (sau lần chép đạt, sau khi đổi tên, sau khi gắn vào hub) đều tới hộp thư đang giữ địa chỉ, 0 thư bị trả về; 1 thư người ngoài gửi tới tài khoản đã đổi tên trong lúc chờ được chép bù sang hub, 0 bản trùng | R-18 |
| AC-168 | Hộp thư nhân viên "em.vo@inapps.net" có 3 sự kiện lịch và 2 file Drive; MVP | Chuyển đổi chạy xong, admin mở hộp thoại xóa tài khoản cũ | Kết quả job ghi "lịch và file chưa chép"; 3 sự kiện và 2 file không có ở hub; hộp thoại xóa có câu cảnh báo lịch và file chưa chép | R-18 |
| AC-169 | Bản MVP đang chạy, hub-1 có 3 alias | Admin gọi chuyển alias sang hub-2 hoặc retire hub-1 | Trả 501, không có thay đổi nào | R-18, R-19, R-21 |
| AC-166 | hub đã giữ "em.vo@inapps.net", bản sao đã kiểm, chưa có thư thật nào (ngoài thư thử) tới alias | admin xác nhận xóa tài khoản cũ | Bị từ chối, tài khoản cũ còn nguyên; sau khi một thư thật tới alias, xóa được | R-18 |
| AC-88 | lệnh nâng cấp 3 plain alias, địa chỉ thứ 2 không qua kiểm (thư thử không tới trong 10 phút) | admin chạy nâng cấp | địa chỉ 1 được nâng cấp, lệnh dừng ở địa chỉ 2, địa chỉ 3 chưa bị đổi | R-20 |
| AC-89 | lệnh nâng cấp ở AC-88 đã dừng | admin chạy rollback địa chỉ 2 rồi chạy lại lệnh | địa chỉ 2 về plain alias; lần chạy lại bỏ qua địa chỉ 1 | R-20 |
| AC-90 | admin tắt một alias | đọc nhật ký audit | có đúng một bản ghi cho việc tắt | R-23 |
| AC-91 | alias "dung.pham@inapps.net" vừa bị xóa và chuyển sang deleted | admin tạo lại alias "dung.pham@inapps.net" | bản ghi deleted cũ không chặn; khi directory Google không còn ai giữ "dung.pham@inapps.net", tài khoản mới được tạo ở setup incomplete với ID khác bản ghi deleted | R-03 |
| AC-92 | admin gửi một thông báo với tiêu đề có ký tự tab | admin xác nhận | thông báo được gửi | R-17 |
| AC-93 | tiêu đề không rỗng, nội dung rỗng | admin gửi thông báo | từ chối với lỗi nội dung rỗng, khác thông báo của tiêu đề rỗng | R-17 |
| AC-94 | 12 alias nhận | admin xác nhận gửi | không lúc nào có hơn 5 thư đang được gửi cùng lúc | R-17 |
| AC-95 | báo cáo đối soát có một chênh lệch | admin xác nhận chênh lệch | có một bản ghi audit cho việc xác nhận | R-14, R-23, P-14 |
| AC-96 | alias "an@inapps.net" ở clean-up pending | admin chuyển alias sang hub-2 | bị từ chối, không đổi gì | R-19 |
| AC-97 | domain cấu hình là inapps.net | admin tạo alias "an@gmail.com" với tên hiển thị dài 101 ký tự và mật khẩu "abc123" | một phản hồi từ chối nêu cùng lúc lỗi địa chỉ, lỗi tên hiển thị và từng luật mật khẩu bị vi phạm, không ghi gì | R-02 |
| AC-98 | domain cấu hình là inapps.net, hub-1 enabled 10/30 | admin tạo alias "  an@inapps.net  " với tên hiển thị "  An  " | tài khoản lưu địa chỉ "an@inapps.net" và tên hiển thị "An" | R-02 |
| AC-99 | hub-1 enabled 10/30 | admin tạo alias với tên hiển thị gồm 100 ký tự Unicode sau chuẩn hóa NFC, nhập ở dạng tách dấu (NFD) dài hơn 100 điểm mã | tài khoản được tạo | R-02 |
| AC-100 | hub-A enabled 8/30 thêm trước, hub-B enabled 8/30 thêm sau | admin mở form tạo alias | ô chọn mặc định hub-A | R-02, R-11 |
| AC-101 | alias "giang@inapps.net" ở setup incomplete trên hub-1 | admin gửi lại cùng địa chỉ với hub-2 | từ chối, tài khoản vẫn trên hub-1 ở setup incomplete, không có lệnh nào tới Google cho hub-2 | R-04 |
| AC-102 | địa chỉ "hoa@inapps.net" đang được cấp phát | admin gửi lại hoặc xóa "hoa@inapps.net" | từ chối ngay với thông báo "đang xử lý", không đổi gì | R-04 |
| AC-103 | hub-1 enabled 29/30, một lần tạo alias trên hub-1 đang chạy | admin tạo alias khác trên hub-1 | từ chối ngay với thông báo "đang xử lý", không có tài khoản mới, tải hub-1 vẫn 29 | R-04, R-11 |
| AC-104 | admin "admin@inapps.net" enabled đang đăng nhập | admin tắt login "admin@inapps.net" | từ chối, tài khoản vẫn enabled | R-10, P-03 |
| AC-105 | "admin@inapps.net" là admin enabled cuối cùng, một admin khác đang disabled | yêu cầu tắt hoặc xóa "admin@inapps.net" | mỗi yêu cầu bị từ chối, tài khoản vẫn enabled | R-10, R-08 |
| AC-106 | không truyền sức chứa | admin thêm hub "hub6@inapps.net" | hub có sức chứa 30 | R-12, R-13 |
| AC-107 | hub-2 enabled có 1 alias | admin tắt hub-2 | từ chối, hub-2 vẫn enabled, alias vẫn ở hub-2 | R-13 |
| AC-108 | hub-3 enabled 20/30 | admin đặt sức chứa 15 | sức chứa 15 được lưu, hub-3 không có trong ô chọn, không alias nào bị chuyển; khi tải về 14 thì hub-3 có lại trong ô chọn | R-13, R-11 |
| AC-109 | báo cáo đối soát hub-1 có 3 chênh lệch, một của mỗi loại, tải lưu 28, Google chuyển 30 địa chỉ về hub-1 | admin xác nhận từng chênh lệch | tải lưu của hub-1 thành 30, cả 3 chênh lệch được đánh dấu đã xem, không có lệnh tạo hay gỡ nào tới Google | R-14, P-14 |
| AC-110 | giờ công ty | tới 02:00 mỗi ngày | đối soát và health check hằng ngày chạy | R-14 |
| AC-111 | cấu hình môi trường đặt hộp thư liên kết "lan.admin@inapps.net" cho một admin | backend yêu cầu token mạo danh "lan.admin@inapps.net" trong luồng gửi thông báo, rồi trong luồng thêm hub | yêu cầu trong luồng gửi thông báo được cấp; yêu cầu trong luồng thêm hub bị từ chối và ghi log | R-15 |
| AC-112 | app chỉ có một admin "an.admin@inapps.net", cấu hình môi trường đặt hộp thư liên kết "an@inapps.net" cho admin đó, app mạo danh được "an@inapps.net", 3 alias enabled | admin gửi thông báo "Nghỉ lễ" và xác nhận | 3 alias nhận thư gửi từ "an@inapps.net", thư tóm tắt tới "an@inapps.net" | R-17, R-15, F-05 |
| AC-113 | admin "an.admin@inapps.net" đang đăng nhập | admin mở màn hình login admin của chính mình và của một admin khác, rồi gọi API sửa login admin với trường hộp thư liên kết | không màn hình nào có ô sửa hộp thư liên kết; lời gọi API không đổi hộp thư liên kết, giá trị vẫn là giá trị trong cấu hình môi trường | R-17, DF-09 |
| AC-114 | tiêu đề gồm 3 dấu cách, rồi lần khác nội dung chỉ có tab và xuống dòng | admin gửi thông báo | lần đầu từ chối với lỗi tiêu đề rỗng; lần sau từ chối với lỗi nội dung rỗng | R-17 |
| AC-115 | 4 alias nhận | admin bấm xác nhận hai lần liên tiếp | nút xác nhận bị khóa sau lần bấm đầu, mỗi alias nhận đúng một thư | R-17 |
| AC-116 | đợt gửi tới 4 alias, alias thứ 2 lỗi | admin bấm "gửi lại cho các alias lỗi" | chỉ alias thứ 2 nhận thư; 3 alias kia không nhận thư thứ hai | R-17 |
| AC-117 | hub-5 có 2 alias enabled, hub-A 10/30, hub-B 25/30 | admin chạy thử retire hub-5 | preview đề xuất hub-A cho từng alias và chờ admin xác nhận; không đổi gì | R-21 |
| AC-118 | hub-5 có 3 alias, các hub khác còn tổng 2 chỗ | admin retire hub-5 | từ chối toàn bộ trước khi ghi, không alias nào bị chuyển, hub-5 vẫn enabled | R-21, X-09 |
| AC-119 | hub-5 có 1 alias enabled và 1 alias ở setup incomplete | admin retire hub-5 | từ chối, hub-5 vẫn enabled; sau khi xóa alias setup incomplete thì retire được | R-21, X-09 |
| AC-120 | app cũ có alias "em@inapps.net" disabled và "phuc@inapps.net" clean-up pending với phần còn sót là send-as | vận hành chạy công cụ chuyển dữ liệu, xem preview rồi xác nhận | preview liệt kê cả hai và không đổi gì; sau khi chuyển "em@inapps.net" ở disabled sau khi qua kiểm ready, "phuc@inapps.net" ở clean-up pending với phần còn sót là send-as | R-22, R-21, X-17, X-18 |
| AC-121 | alias "chi@inapps.net" enabled trên hub-1, Google trả lỗi ở bước thêm địa chỉ vào hub-2 suốt 10 phút, thêm lại vào hub-1 đạt | admin chuyển alias sang hub-2 | app thêm lại "chi@inapps.net" vào hub-1; hub-1 giữ địa chỉ, tài khoản vẫn trỏ hub-1, alias vẫn enabled, kết quả của alias nêu lỗi bước thêm vào hub-2 | R-19, F-06 |
| AC-122 | alias "chi@inapps.net" enabled trên hub-1, hub-2 25/30, bước thêm vào hub-2 lỗi suốt 10 phút và bước thêm lại vào hub-1 cũng lỗi | admin chuyển alias sang hub-2 | "chi@inapps.net" ở setup incomplete, tài khoản trỏ hub-1, chỗ giữ ở hub-2 được nhả (hub-2 còn 25/30 và nhận lại được 5 alias), vận hành nhận cảnh báo, kết quả của alias nêu cả hai lỗi | R-19, X-19, F-06 |
| AC-123 | alias "chi@inapps.net" trên hub-1 | admin chuyển alias sang hub-2 và mọi bước đạt | lệnh xóa địa chỉ ở hub-1 được gửi trước lệnh thêm vào hub-2; không có lệnh thêm nào tới hub-2 trước khi xóa ở hub-1 | R-19, F-06 |
| AC-124 | app cũ có alias "em@inapps.net" disabled; sau khi chuyển, thư thử đến không tới trong 10 phút | admin gửi lại "em@inapps.net" và lần này hai thư thử đạt | sau lần chuyển "em@inapps.net" ở setup incomplete (X-10); sau lần gửi lại "em@inapps.net" ở disabled, không phải enabled; sau khi admin bật lại thì ở enabled | R-22, R-04, X-17, X-04 |
| AC-125 | app cũ có alias "phuc@inapps.net" clean-up pending với phần còn sót là group | chạy chuyển dữ liệu rồi admin bấm Delete "phuc@inapps.net" và bước gỡ group đạt | sau khi chuyển "phuc@inapps.net" ở clean-up pending qua X-18, không qua kiểm ready; sau khi xóa thì ở deleted | R-22, X-18, X-07 |
| AC-126 | "a@inapps.net" và "b@inapps.net" là hai admin enabled duy nhất | "a@inapps.net" tắt "b@inapps.net" và "b@inapps.net" tắt "a@inapps.net" cùng lúc | đúng một yêu cầu thành công, yêu cầu kia bị từ chối, còn đúng một admin enabled | R-10, R-08 |
| AC-127 | ba admin enabled "a@inapps.net", "b@inapps.net", "c@inapps.net"; "c@inapps.net" đang xóa "b@inapps.net" và giữ khóa | "a@inapps.net" xóa "c@inapps.net" | từ chối với thông báo "đang xử lý", "c@inapps.net" vẫn enabled | R-08 |
| AC-128 | "a@inapps.net" và "b@inapps.net" là hai admin enabled, mọi bước dọn Google đạt | "a@inapps.net" xóa login admin "b@inapps.net" | "b@inapps.net" ở deleted, "a@inapps.net" vẫn enabled | R-08, P-04 |
| AC-129 | bước tạo group trên hub-1, đọc lại từ Google lần đầu thấy group ở đúng 10 phút 0 giây | bước cấp phát chạy | bước được tính là xong | R-06 |
| AC-130 | scope Directory được ủy quyền nhưng Admin SDK API chưa bật trong project | admin chạy health check delegation | kết quả nêu API chưa bật và cách bật, không gộp thành lỗi chung | R-16 |
| AC-131 | hộp thư hub-1 bị khóa trên Google | admin chạy health check delegation | kết quả nêu user hub-1 bị khóa, không gộp thành lỗi chung | R-16 |
| AC-132 | service identity thiếu role ký token | admin chạy health check delegation | kết quả nêu thiếu role ký token và cách sửa | R-16 |
| AC-133 | một plain alias "phuc@inapps.net" và một login admin "an.admin@inapps.net" | admin chạy thử nâng cấp rồi chạy thật | chạy thử liệt kê "phuc@inapps.net" và không đổi gì; chạy thật không đụng tới "an.admin@inapps.net" | R-20 |
| AC-134 | alias "chi@inapps.net" enabled trên hub-1, bước thêm vào hub-2 lỗi, thêm lại vào hub-1 đạt | admin chuyển alias sang hub-2, rồi "chi@inapps.net" gửi một thư và một người ngoài gửi thư tới "chi@inapps.net" | hub-1 giữ địa chỉ, tài khoản vẫn trỏ hub-1, thư gửi đi tới nơi với "chi@inapps.net" là người gửi, thư đến tới hub-1, admin thấy lỗi trong kết quả của "chi@inapps.net" | R-19 |
| AC-135 | Google chuyển "x@inapps.net" về hub-1 nhưng app gán "x@inapps.net" cho hub-2 sau một lần chuyển hub | chạy đối soát rồi admin xác nhận chênh lệch | "x@inapps.net" chỉ được liệt kê là chênh lệch; sau khi xác nhận chỉ tải lưu được cập nhật, không có lệnh tạo hay gỡ nào tới Google | R-14 |
| AC-136 | hub-1 có dấu "không truy cập được" | admin chạy tay health check delegation, mạo danh hub-1 và Gmail API đạt, scope Drive của hub-1 lỗi | dấu "không truy cập được" của hub-1 được gỡ; lỗi Drive vẫn được báo và vận hành nhận cảnh báo | R-16 |
| AC-137 | hub-1 không có dấu "không truy cập được", delegation của hộp thư hub-1 bị thu hồi, mạo danh hub-1 thất bại | admin chạy tay health check delegation | hub-1 được đặt dấu "không truy cập được" ngay ở lượt này, vận hành nhận cảnh báo | R-16 |
| AC-138 | alias "em@inapps.net" disabled trên hub-1, bước thêm vào hub-2 lỗi suốt 10 phút và bước thêm lại vào hub-1 cũng lỗi | admin chuyển alias sang hub-2 | "em@inapps.net" ở setup incomplete, tài khoản trỏ hub-1, cờ disabled_before_move được đặt, vận hành nhận cảnh báo | R-19, X-20 |
| AC-139 | tạo alias mới "hoa@inapps.net" trên hub-1, Google trả xung đột, tra bên giữ thấy hub-2 | bước thêm địa chỉ chạy | bước thất bại ngay ở lần đầu, không thử lại, thông báo nêu hub-2 | R-06 |
| AC-140 | cấu hình môi trường đặt hộp thư liên kết của admin là "hub1@inapps.net", một hub | app khởi động, rồi admin gửi thông báo | lúc khởi động app báo hộp thư liên kết không đạt; lần gửi bị từ chối với lý do và cách sửa hộp thư liên kết, không thư nào được gửi | R-17, R-15, DF-09 |
| AC-141 | cấu hình môi trường đặt hộp thư liên kết của admin lần lượt là alias "chi@inapps.net" và hộp thư kiểm tra "probe@inapps.net" | admin gửi thông báo | mỗi lần bị từ chối với lý do và cách sửa hộp thư liên kết, không thư nào được gửi | R-17, DF-09 |
| AC-142 | hộp thư liên kết "lan@inapps.net" đạt lúc khởi động, sau đó bị gỡ licence | admin gửi thông báo | bị từ chối với lý do và cách sửa hộp thư liên kết, không thư nào được gửi | R-17 |
| AC-143 | hub-1 sức chứa 30, Google chuyển 30 địa chỉ về hub-1 trong đó có group dở dang của "giang@inapps.net" đang setup incomplete | admin gửi lại "giang@inapps.net" | không bị từ chối vì hub đầy; group dở dang được dùng lại hoặc xóa, không có group thứ hai, tải hub-1 không vượt 30 | R-04, R-12 |
| AC-144 | hub-2 sức chứa 30 với tải 29 | một lần chuyển alias sang hub-2 và một lần chuyển hộp thư nhân viên vào hub-2 chạy cùng lúc | đúng một thao tác giữ được chỗ và tiếp tục, thao tác kia bị từ chối, không có thay đổi Google nào cho nó, tải hub-2 không vượt 30 | R-04, R-19, R-18 |
| AC-145 | hub-2 sức chứa 30 với tải 30 | chạy chuyển dữ liệu, retire một hub khác, hoặc chuyển alias, mỗi thao tác đưa một alias vào hub-2 | mỗi thao tác bị từ chối cho alias đó, không ghi gì, kết quả nêu hub-2 đầy | R-04, R-21, R-22 |
| AC-146 | hub-1 không có dấu, lượt kiểm trước của hub-1 đạt | admin chạy tay health check delegation, chỉ scope Drive và Calendar của hub-1 lỗi | hub-1 không bị đặt dấu "không truy cập được"; vận hành nhận cảnh báo về lỗi Drive và Calendar | R-16 |
| AC-147 | hub-1 không có dấu, lượt health check tự động lúc 02:00 có lỗi Gmail API trên hub-1 | admin chạy tay health check delegation ngay sau đó và Gmail API của hub-1 lại lỗi | sau lượt tự động hub-1 chưa có dấu; sau lượt chạy tay hub-1 được đặt dấu "không truy cập được" vì đã có 2 lượt liên tiếp lỗi Gmail API | R-16 |
| AC-148 | hub-1 không có dấu, lượt chạy tay có lỗi Gmail API trên hub-1 | lượt kế tiếp (tự động) có mạo danh hub-1 và Gmail API đạt, rồi lượt sau nữa lỗi Gmail API | hub-1 không bị đặt dấu ở lượt nào, vì không có 2 lượt lỗi liên tiếp | R-16 |
| AC-149 | hub-1 sức chứa 30 với tải 30 gồm "chi@inapps.net"; đang chuyển "chi@inapps.net" sang hub-2, địa chỉ đã được xóa ở hub-1 | admin tạo alias mới trên hub-1 trong lúc chuyển | từ chối vì hub-1 đầy, không có tài khoản mới, không lệnh nào tới Google cho alias mới; chỗ của "chi@inapps.net" trên hub-1 vẫn được giữ | R-19, R-04 |
| AC-150 | "chi@inapps.net" đã sang setup incomplete sau khi thêm vào hub-2 và thêm lại vào hub-1 cùng lỗi (AC-122) | admin gửi lại "chi@inapps.net" và mọi bước cùng hai thư thử đạt | mọi lệnh cấp phát tới hub-1, không lệnh nào tới hub-2; hub-1 giữ địa chỉ, tài khoản trỏ hub-1, alias ở enabled | R-04, R-19, X-01 |
| AC-151 | "em@inapps.net" đã sang setup incomplete với cờ disabled_before_move (AC-138) | admin gửi lại "em@inapps.net" và mọi bước cùng hai thư thử đạt | "em@inapps.net" ở disabled trên hub-1, không phải enabled; sau khi admin bật lại thì ở enabled và cờ disabled_before_move mất | R-19, R-04, X-21, X-04, DF-11 |
| AC-152 | đang chuyển "chi@inapps.net" sang hub-2 có 3 thư, 1 sự kiện và 2 file; hub-2 đã giữ địa chỉ; chép 2 file lỗi ở lần đầu và lần tự thử lại | quá trình chuyển chạy xong | "chi@inapps.net" ở lại hub-2, tài khoản trỏ hub-2, không có lệnh thêm lại nào tới hub-1; app đã tự thử lại phần chép file; kết quả của alias cho admin và cảnh báo vận hành cùng liệt kê 2 file chưa chép | R-19, F-06 |
| AC-153 | hub-5 enabled có 3 alias, các hub khác còn tổng 10 chỗ; lần chuyển alias thứ 2 lỗi và alias đó được thêm lại vào hub-5 | admin retire hub-5 | alias 1 và 3 ở hub mới; hub-5 ở enabled với cờ retiring, không có trong ô chọn hub và tạo alias mới trên hub-5 bị từ chối; admin thấy danh sách alias lỗi gồm alias 2 | R-21, R-11, DF-12 |
| AC-154 | hub-5 ở tình trạng sau AC-153 | admin chạy lại retire hub-5 và lần chuyển alias 2 đạt | alias 1 và 3 không bị chuyển lại; alias 2 ở hub mới; hub-5 ở disabled | R-21, X-09 |
| AC-170 | job chuyển đổi "nv@inapps.net" đã xong, tài khoản cũ đủ điều kiện xóa | admin gửi lời xóa tài khoản cũ không kèm xác nhận | bị từ chối vì thiếu xác nhận; số bản ghi audit không đổi (0 bản ghi mới) | R-23 |
| AC-171 | như AC-170 | admin gửi lời xóa tài khoản cũ có xác nhận và xóa thành công | đúng một bản ghi audit mới, kết quả thành công | R-23 |
| AC-172 | không có job chuyển đổi mang mã đã gửi | admin gửi lời xóa tài khoản cũ không kèm xác nhận | bị từ chối vì không tìm thấy job; đúng một bản ghi audit mới, kết quả từ chối | R-23 |
| AC-173 | job chuyển đổi "nv@inapps.net" tồn tại | admin gửi lời xóa tài khoản cũ với trường xác nhận là false, và lần khác với thân rỗng, khi tài khoản cũ chưa an toàn để xóa | cả hai lần trả chữ hộp thoại, không xóa; số bản ghi audit không đổi | R-23 |
| AC-174 | job chuyển đổi "nv@inapps.net" tồn tại; người gửi là alias, không phải admin | gửi lời xóa tài khoản cũ không kèm xác nhận | bị từ chối vì không có quyền; đúng một bản ghi audit mới, kết quả từ chối | R-23 |
| AC-155 | đang chuyển alias "hoa@inapps.net" sang hub-2, rồi riêng một lần tạo alias mới "hoa2@inapps.net" trên hub-1 mà Google trả xung đột và tra bên giữ thấy hub-3 | hai bước thêm địa chỉ chạy | không áp dụng thử lại cho lần tạo mới: bước tạo "hoa2@inapps.net" thất bại ngay, nêu hub-3; chỉ bước thêm vào hub-2 của lần chuyển được thử lại khi xung đột vì hub cũ chưa nhả | R-06 |
| AC-175 | hub-3 ở disabled, 0 tài khoản, không có job đang chạy | admin xóa hẳn hub-3 kèm xác nhận | thành công; hub-3 không còn trong danh sách và ô chọn; chỉ mục thư, con trỏ đồng bộ và chỗ giữ của hub-3 bị xóa; đúng một bản ghi audit thành công; hộp thư Google của hub-3 không bị gọi xóa | R-24, X-22, P-15 |
| AC-176 | hub-1 đang enabled, 0 tài khoản | admin xóa hẳn hub-1 kèm xác nhận | bị từ chối với yêu cầu tắt trước; hub-1 còn nguyên; đúng một bản ghi audit bị từ chối | R-24 |
| AC-177 | hub-2 ở disabled còn 2 tài khoản (một alias disabled, một setup incomplete) | admin xóa hẳn hub-2 kèm xác nhận | bị từ chối kèm số tài khoản còn lại là 2; hub-2 và dữ liệu của nó còn nguyên | R-24 |
| AC-178 | hub-3 ở disabled, 0 tài khoản | admin gửi lời xóa hẳn không kèm xác nhận | bị từ chối vì thiếu xác nhận; hub-3 còn nguyên | R-24 |
| AC-179 | hub-3 ở disabled, 0 tài khoản, có job quản trị đang chạy trên hub-3 | admin xóa hẳn hub-3 kèm xác nhận | bị từ chối vì còn job đang chạy; hub-3 còn nguyên | R-24 |
| AC-180 | hub-3 đã bị xóa hẳn (AC-175) | admin thêm lại địa chỉ hub-3 (R-13) khi app mạo danh được | thêm thành công như hub mới, không có tải hay alias cũ | R-24, R-13 |
| AC-181 | người gọi là alias, không phải admin | gọi xóa hẳn một hub đã tắt | 403; không đổi gì | R-24, P-15 |

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Sức chứa hub | số alias tối đa trên một hub | ≤ 30 alias | SRC-1#L376 |
| N-02 | Gián đoạn khi chuyển hub | thời gian một địa chỉ không nhận thư khi chuyển hub | khoảng 1 s mỗi alias | SRC-1#L357, SRC-1#L378 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |

## 11. Out of scope

- Đăng nhập, phiên, mật khẩu và vai trò: SPEC-1.
- Cách chép mail, lịch và file khi chuyển hộp thư hoặc chuyển hub: SPEC của từng module Mail, Calendar và Drive (BRIEF-1/C-20, BRIEF-1/C-44); SPEC-2 chỉ quy định việc chép phải xong trước khi chuyển hub được tính là xong (R-19).
- Tạo tài khoản Google soạn tài liệu của alias: SPEC của module Google SSO & Identity (BRIEF-1/C-67); SPEC-2 chỉ gỡ nó khi xóa alias (R-09).

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-10-27 | Claude | Outline đầu tiên từ BRIEF-1 và SRC-1 |
| 0.1.0 | 2026-10-27 | HoaNguyen | Approved as an outline (scope baseline) |
| 0.2.0 | 2026-10-27 | Claude | Detail: lưới trạng thái, bảng quyết định, acceptance criteria; thêm T-07, DF-09; đóng 8 câu hỏi theo SRC-7 (hub tắt bật lại được qua X-15, sức chứa 1 đến 30, thử lại 10 phút, chép dữ liệu khi chuyển hub); xử lý review specs/review/SPEC-2-0.2.0.md: tách tắt và retire hub, định nghĩa tải hub, bảng R-02 cho login admin, ngoại lệ gửi lại ở R-03, thử lại khi chuyển hub và quy tắc send-as ở R-06, kiểm ready sau chuyển hub và chuyển đổi, bổ sung R-20 theo SRC-1#L360, thêm P-12 tới P-15, AC-73 tới AC-96, N-02, 10 câu hỏi mở (sau đó đã đóng theo SRC-8 và SRC-9, không còn marker nào) |
| 0.2.0 | 2026-10-27 | Claude | Xử lý 5 phát hiện chặn duyệt của specs/review/SPEC-2-0.2.0.md theo SRC-10 (Q3 tới Q6): hộp thư liên kết của từng admin đặt trong cấu hình môi trường, bỏ P-15 và thao tác đặt trên giao diện, bỏ trích SRC-9#L20-21 (R-15, R-17, DF-09, AC-112, AC-113); chuyển hub thêm ở hub đích trước rồi gỡ ở hub cũ, đường lỗi của hai bước, DF-11, ngoại lệ đối soát ở R-14 (R-19, F-06); chuyển trạng thái X-18 "nhập từ app cũ" vào S-04, cờ migrated_disabled DF-10 giữ qua mọi lần gửi lại (R-22); kiểm admin enabled cuối cùng trong giao dịch có khóa, thêm hai dòng vào bảng R-08 (R-08, R-10, F-04). Phát hiện không chặn: bảng R-02 báo mọi lỗi trong một phản hồi; AC-15 chỉ còn phần Google; AC-91 có kết quả; P-04 gồm xóa login admin; thêm AC-121 tới AC-133. Một câu hỏi mở mới ở R-06 về thử lại xung đột khi chuyển hub |
| 0.2.0 | 2026-10-27 | Claude | Áp câu trả lời SRC-11 (SRC-11#L42, theo đề xuất): đóng marker R-06 theo Q3, xung đột do hub cũ còn giữ khi chuyển hub không tính là lỗi, bảng R-06 và AC-77 sửa theo; R-19 alias hoạt động bình thường trên hub cũ khi thêm vào hub đích lỗi (Q4); R-14 xác nhận ngoại lệ đối soát chỉ cho phần còn sót đã ghi ở DF-11 (Q5); R-16 health check chạy tay đặt và gỡ dấu "không truy cập được" (Q1); thêm AC-134 tới AC-137 |
| 0.2.0 | 2026-10-27 | Claude | Áp câu trả lời SRC-12 (SRC-12#L43, theo đề xuất): Q1 chuyển hub theo SRC-1#L378, xóa ở hub cũ rồi thêm ở hub đích, thêm ở hub đích lỗi thì thêm lại vào hub cũ, thêm lại lỗi thì sang setup incomplete qua X-19, X-20 và cảnh báo vận hành; bỏ DF-11 và ngoại lệ đối soát tự gỡ ở R-14; R-06 thử lại khi xung đột ở bước thêm vào hub đích, tạo mới thì thất bại ngay theo SRC-1#L380; bỏ trích SRC-10#L27, SRC-11#L26, SRC-11#L28 (R-06, R-14, R-19, F-06, AC-77, AC-121 tới AC-123, AC-134, AC-135); Q2 hộp thư liên kết phải là hộp thư nhân viên có licence, kiểm khi khởi động và khi gửi theo SRC-1#L260 (DF-09, R-15, R-17); Q3 gửi lại không tính group dở dang của chính alias (R-04, R-12); Q4 mọi thao tác đưa alias vào hub giữ chỗ trong giao dịch có khóa (R-04, R-19); thêm AC-138 tới AC-145 |
| 0.2.0 | 2026-10-27 | Claude | Áp câu trả lời SRC-13 (SRC-13#L46, theo đề xuất) cho SPEC-2: Q2 health check chạy tay đặt và gỡ dấu "không truy cập được" theo đúng điều kiện SRC-12#L31, lượt chạy tay và tự động cùng tính "2 lượt liên tiếp" (R-16, AC-136, AC-137, AC-146 tới AC-148); Q4 R-06 theo SRC-1#L380, chỉ thử lại xung đột ở bước thêm vào hub đích khi chuyển hub, tạo mới thất bại ngay và nêu bên giữ, thay phần đó của SRC-12#L23 (R-06, AC-155); Q5 giữ chỗ ở hub cũ suốt lần chuyển, khi thêm vào hub đích và thêm lại vào hub cũ cùng lỗi thì tài khoản trỏ hub cũ, nhả chỗ ở hub đích, gửi lại dùng hub cũ, alias disabled trước khi chuyển vẫn disabled sau gửi lại qua DF-11 và X-21 mới (R-04, R-19, X-01, X-21, F-06, AC-122, AC-138, AC-149 tới AC-151); Q6 chép dữ liệu lỗi sau khi hub đích giữ địa chỉ thì ở lại hub đích, tự thử lại, rồi báo admin và cảnh báo vận hành kèm phần chưa chép (R-19, F-06, AC-152); Q7 retire lỗi giữa chừng: cờ retiring DF-12, hub enabled không nhận alias mới, chạy lại retire, chỉ sang disabled khi không còn alias (R-11, bảng R-11, R-21, X-09, AC-153, AC-154) |
| 0.2.0 | 2026-10-27 | HoaNguyen | Approved revision of 0.1.0 (minor): detail: acceptance criteria and decision tables; detailed: depth full; review skipped: Các phát hiện còn lại là đường lỗi, đồng thời và biên; chuyển sang DSN hoặc revision sau, xem docs/phat-hien-chuyen-sang-dsn.md |
| 0.3.0 | 2026-11-06 | HoaNguyen | Approved revision of 0.2.0 (minor): R-18: tên tài khoản cũ, chép trước khi đổi tên, cảnh báo khi xóa (SRC-63) |
| 0.4.0 | 2026-11-07 | HoaNguyen | Approved revision of 0.3.0 (minor): R-18 thành đường duy nhất chuyển hộp thư nhân viên thành alias (SRC-67), có thư thử, trần 10 phút, chạy lại thêm 10 phút, bỏ thư hỏng khi admin xác nhận, chiều ngược theo SPEC-3/R-32 (SRC-65, SRC-66, SRC-67, SRC-68) |
| 0.5.0 | 2026-11-07 | HoaNguyen | Approved revision of 0.4.0 (minor): SRC-71: MVP convert chỉ chép mail |
| 0.6.0 | 2026-11-08 | HoaNguyen | Approved revision of 0.5.0 (minor): R-23: lời xóa tài khoản cũ chưa xác nhận (lấy chữ cảnh báo) không ghi audit (SRC-81) |
| 0.7.0 | 2026-11-08 | HoaNguyen | Approved revision of 0.6.0 (minor): R-23/AC-172 theo thứ tự kiểm của API xóa tài khoản cũ: ngoại lệ là lời chưa xác nhận của admin cho job tồn tại (SRC-81) |
| 0.8.0 | 2026-11-10 | HoaNguyen | Revision of 0.7.0 (minor): SRC-85: thêm R-24 xóa hẳn hub rỗng (chỉ hub disabled, 0 tài khoản, không job đang chạy; chỉ xóa dữ liệu trong app), S-08, X-22, P-15, AC-175 tới AC-181; R-23 thêm xóa hẳn hub |
| 0.8.0 | 2026-11-30 | HoaNguyen | Approved revision of 0.7.0 (minor): SRC-85: thêm thao tác Xóa hẳn hub rỗng (hub đã tắt, không còn alias); review skipped: SPEC-1, SPEC-4 chỉ repin BRIEF-1; SPEC-2 0.8.0 phần SRC-85 chấp nhận chưa review |
