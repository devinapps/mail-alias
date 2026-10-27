---
id: SPEC-2
title: Quản lý alias, hub và cấp phát trên Google
version: 0.2.0
status: draft
owner: HoaNguyen
flow: project
depth: full
risk: high
review: specs/review/SPEC-2-0.2.0.md
parent: [BRIEF-1@1.0.0]
supersedes:
approved_by:
approved_at:
approved_hash:
revises: 0.1.0
revision_reason: detail: acceptance criteria and decision tables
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
| DF-09 | Account.linked_mailbox | email | không | chỉ với admin; R-17 | SRC-1#L123, SRC-1#L260 |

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

| Code | From | Event | Guard | To | Rules |
| --- | --- | --- | --- | --- | --- |
| X-01 | S-01 | cấp phát | ready and not migrated_disabled | S-02 | R-04, R-07 |
| X-17 | S-01 | cấp phát | ready and migrated_disabled | S-03 | R-07, R-22 |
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
| X-09 | S-06 | admin retire hub | no_pending_alias and enough_capacity | S-07 | R-21 |
| X-16 | S-06 | admin tắt hub | no_alias | S-07 | R-13 |
| X-15 | S-07 | admin bật lại hub | impersonation_ok | S-06 | R-13 |

Lưới trạng thái × event (ô không có chuyển trạng thái là bị từ chối, không đổi gì):

| Trạng thái \ Event | cấp phát | tạo login admin | tắt | bật lại | xóa | chuyển hub | chuyển đổi về hộp thư thật |
| --- | --- | --- | --- | --- | --- | --- | --- |
| setup incomplete | X-01 / X-17 / X-10 | X-02 | từ chối; chỉ xóa hoặc chạy lại cấp phát (SRC-7#L24) | từ chối | X-11 / X-12 | từ chối | từ chối |
| enabled | từ chối (không còn bước thiếu) | từ chối | X-03 | từ chối | X-05 / X-06 | R-19, ở lại enabled | R-18 |
| disabled | từ chối | từ chối | từ chối | X-04 | X-08 / X-13 | R-19, ở lại disabled | R-18 |
| clean-up pending | từ chối | từ chối | từ chối (login đã bị chặn) | từ chối; chỉ xóa lại (SRC-7#L25) | X-07 / X-14 | từ chối | từ chối |
| deleted | not found | not found | not found | not found | not found | not found | not found |

| Trạng thái hub \ Event | tắt | retire | bật lại |
| --- | --- | --- | --- |
| enabled | X-16 khi hub không còn alias; còn alias thì từ chối (R-13) | X-09 khi không còn alias setup incomplete hay clean-up pending và đủ chỗ trống; ngược lại từ chối trước khi ghi (R-21) | từ chối |
| disabled | từ chối | từ chối | X-15 khi còn mạo danh được; ngược lại từ chối (SRC-7#L26) |

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Admin liệt kê mọi tài khoản đăng nhập với địa chỉ, tên hiển thị, hub (hoặc không có), dấu admin và trạng thái (enabled, disabled, setup incomplete hoặc clean-up pending), kèm tổng số khớp số dòng; alias được cấp vai trò admin vẫn hiện hub của nó; không mật khẩu, mã băm hay bí mật nào được gửi tới màn hình admin | SRC-1#L110, SRC-1#L111, SRC-1#L114 |
| R-02 | Khi tạo tài khoản, server kiểm mọi đầu vào trước khi ghi theo bảng quyết định của R-02: địa chỉ sai định dạng hoặc ngoài các domain cấu hình bị từ chối, địa chỉ hợp lệ lưu chữ thường, tên hiển thị rỗng hoặc dài hơn 100 ký tự bị từ chối, mật khẩu yếu bị từ chối (SPEC-1/R-04); với alias, hub không tồn tại, bị tắt hoặc đầy bị từ chối kèm tải và sức chứa; login admin không có hub; yêu cầu bị từ chối không để lại tài khoản, thay đổi tải hub hay thay đổi Google; server báo mọi lỗi đầu vào cùng lúc; tên hiển thị và địa chỉ được bỏ ký tự trắng ở hai đầu trước khi kiểm, như lúc đăng nhập; độ dài 100 ký tự đếm theo ký tự Unicode sau chuẩn hóa NFC; khi nhiều hub cùng ít tải nhất, ô chọn mặc định hub được thêm sớm nhất | SRC-1#L112, SRC-1#L120, SRC-1#L121, SRC-8#L35, SRC-8#L80 |
| R-03 | Không tạo login (alias hay admin) cho địa chỉ đã thuộc một user Workspace thật, một alias hay một group; app kiểm directory Google trước khi ghi và báo tên xung đột; ngoại lệ duy nhất là lần gửi lại một alias đang setup incomplete mà bên giữ địa chỉ là group của chính alias đó trên hub dự định; login admin cho nhân viên dùng địa chỉ riêng như name.admin@company-domain; bản ghi deleted cũ không chặn tạo lại cùng địa chỉ | SRC-1#L113, SRC-1#L117, SRC-1#L336, SRC-1#L379, SRC-1#L477 |
| R-04 | Một thao tác của admin tạo alias: tạo login, chuyển địa chỉ về hub đã chọn, đăng ký địa chỉ làm send-as trên hộp thư hub, chuẩn bị lịch riêng và thư mục file riêng, không có bước trình duyệt hay thao tác tay ở Google console; admin thấy kết quả từng bước; bước lỗi được nêu tên và tài khoản ở setup incomplete; gửi lại cùng địa chỉ chỉ làm các bước còn thiếu, không tạo trùng; lịch và thư mục có trước lần đăng nhập đầu; gửi lại một alias ở setup incomplete chỉ thử lại với hub đã chọn, muốn đổi hub thì xóa rồi tạo lại; khi một địa chỉ đang được cấp phát hoặc một hub còn đúng một chỗ, yêu cầu thứ hai (gửi lại, xóa, hay tạo alias khác trên cùng hub) bị từ chối ngay với thông báo "đang xử lý"; chỗ trống của hub tính cả các lần tạo đang chạy | SRC-1#L117, SRC-1#L383, SRC-8#L36, SRC-8#L80 |
| R-05 | Mỗi địa chỉ alias trên Google là một Google Group với hub là thành viên duy nhất, nhận mail từ mọi người, chỉ tham gia qua lời mời, không có thành viên ngoài, không kiểm duyệt và có lưu trữ thư | SRC-1#L118, SRC-1#L377 |
| R-06 | Một bước cấp phát chỉ tính là xong khi đọc lại từ Google thấy có hiệu lực trong tối đa 10 phút tính từ lần gọi đầu của bước (đúng 10 phút 0 giây vẫn tính); quá 10 phút thì bước báo lỗi và nêu tên bước; đăng ký send-as chỉ thử lại lỗi "sendAsEmail is not a valid user or group" với back-off khoảng 0; 1,5; 3; 5 giây và lỗi khác thì báo ngay; phản hồi xung đột chỉ được nhận khi đúng hub dự định đang giữ địa chỉ; trong lúc chuyển hub, xung đột do hub cũ còn giữ địa chỉ được thử lại trong cùng giới hạn 10 phút; ngoài ra nếu user thật, hub khác hay group không liên quan đang giữ thì thất bại và nêu bên đang giữ | SRC-1#L336, SRC-1#L380, SRC-1#L381, SRC-1#L384, SRC-7#L27, SRC-7#L45 |
| R-07 | Alias chỉ ready sau hai kiểm: thư thử gửi tới alias được giao tới hub cho alias đó, và thư thử từ alias tới nơi với alias, không phải hub, là người gửi, đọc ở hộp thư kiểm tra; mỗi thư thử là một bước cấp phát chịu giới hạn 10 phút của R-06, quá hạn thì alias ở setup incomplete và admin gửi lại theo R-04; alias chưa ready không đăng nhập và không gửi mail được | SRC-1#L336, SRC-1#L382, SRC-1#L385, SRC-7#L27, SRC-7#L28, SRC-7#L45 |
| R-08 | Mỗi lần bấm Delete đều có hộp thoại xác nhận nêu tên alias trước khi có gì thay đổi; xóa chính mình hoặc tài khoản không tồn tại bị từ chối; xóa gỡ cấu hình Google, login và mọi phiên; nếu một bước dọn Google lỗi thì login bị chặn và mọi phiên kết thúc ngay, tài khoản ở clean-up pending với từng phần còn sót, và bấm Delete lần nữa chỉ thử lại các bước còn lại | SRC-1#L114, SRC-1#L320 |
| R-09 | Khi xóa alias, app gỡ mọi tài nguyên Google phục vụ địa chỉ đó (group hoặc plain alias, send-as trên hub, tài khoản Google liên kết để soạn tài liệu), quyết định gỡ gì bằng cách hỏi Google cái gì đang tồn tại chứ không dựa vào vai trò hay bản ghi cấu hình; một bước chỉ xong khi Google xác nhận tài nguyên đã mất | SRC-1#L119 |
| R-10 | Admin tắt và bật lại login mà không xóa tài khoản hay cấu hình Google; tài khoản bị tắt không đăng nhập được và phiên kết thúc (SPEC-1/R-10); mail tới địa chỉ đó vẫn được nhận và giữ; bật lại khôi phục đăng nhập với cùng mật khẩu và dữ liệu; tài khoản bị tắt được đánh dấu trong danh sách và bị loại khỏi thông báo; admin không được tự tắt login của mình, không được tắt hoặc xóa admin enabled cuối cùng; các yêu cầu đó bị từ chối, không đổi gì | SRC-1#L116, SRC-8#L37, SRC-8#L80 |
| R-11 | Mỗi alias thuộc đúng một hub enabled; không gán alias vào hub bị tắt hoặc đầy; ô chọn hub chỉ có hub enabled còn chỗ, hiện tải/sức chứa và mặc định chọn hub ít tải nhất; khi mọi hub đầy thì từ chối với thông báo sức chứa và không ghi gì; login admin không chiếm slot hub | SRC-1#L120, SRC-1#L121 |
| R-12 | Quyết định sức chứa dùng tải của hub đọc từ Google ngay lúc quyết định (T-03), không dùng tải lưu trong app (DF-04); sức chứa mặc định của hub là 30 theo chính sách của công ty, sửa được từ 1 đến 30 (R-13) | SRC-1#L121, SRC-1#L337, SRC-1#L376, SRC-8#L38, SRC-8#L80 |
| R-13 | Admin xem mọi hub với tải và sức chứa, thêm hub chỉ bằng địa chỉ một user Workspace có licence (không màn hình đồng ý, không đăng nhập trình duyệt, không lưu token) sau khi app xác nhận mạo danh được hộp thư đó; địa chỉ không phải user có licence, đã là hub, hoặc là quản trị viên directory bị từ chối và không hub nào được thêm; hub bị tắt không còn trong ô chọn nhưng vẫn trong danh sách hub với ghi chú và lịch sử; admin bật lại được hub đã tắt khi app vẫn mạo danh được hộp thư đó, ngược lại bị từ chối; admin sửa được sức chứa của từng hub là số nguyên từ 1 đến 30, giá trị nhỏ hơn 1 hoặc lớn hơn 30 bị từ chối; tắt (không retire) một hub còn alias bị từ chối, muốn ngừng hub thì retire (R-21); sức chứa nhỏ hơn tải hiện có vẫn được lưu, hub chỉ ngừng nhận alias mới cho tới khi tải nhỏ hơn sức chứa, không alias nào bị chuyển đi | SRC-1#L122, SRC-1#L376, SRC-1#L386, SRC-7#L26, SRC-7#L29, SRC-7#L45, SRC-8#L39, SRC-8#L80 |
| R-14 | Báo cáo đối soát mỗi hub so alias gán trong app, địa chỉ Google chuyển về hub và tải đã lưu, liệt kê từng chênh lệch theo địa chỉ, không đếm login admin và địa chỉ không chuyển về hub; chạy theo yêu cầu và hằng ngày, cảnh báo vận hành khi có chênh lệch, và không thay đổi gì khi chưa có admin xác nhận; khi admin xác nhận một chênh lệch thuộc bất kỳ loại nào (Google có mà app không có, app có mà Google không chuyển về hub, tải lưu lệch), app chỉ cập nhật tải lưu (DF-04) và đánh dấu chênh lệch đã xem, không tự tạo hay gỡ gì trên Google; admin dùng chức năng tạo hoặc xóa để sửa; đối soát và health check hằng ngày chạy lúc 02:00 giờ công ty | SRC-1#L121, SRC-1#L337, SRC-8#L40, SRC-8#L80 |
| R-15 | Backend tới Google chỉ qua một service identity có domain-wide delegation, với token ngắn hạn lấy không cần key tải về và không thông tin đăng nhập cá nhân nào; Directory API mạo danh quản trị viên directory đặt trong cấu hình; backend mạo danh các hộp thư trong danh sách hub của chính môi trường đó, cộng quản trị viên directory, và chỉ trong đúng luồng cần chúng: hộp thư kiểm tra (R-07), hộp thư liên kết của admin (R-17), hub ứng viên khi thêm hoặc bật lại (R-13), hộp thư nhân viên đang chuyển đổi (R-18); yêu cầu mạo danh hộp thư khác bị từ chối và ghi log; danh sách hộp thư kiểm tra và hộp thư liên kết đặt trong cấu hình môi trường | SRC-1#L122, SRC-1#L123, SRC-1#L124, SRC-1#L259, SRC-1#L314, SRC-1#L356, SRC-1#L386, SRC-7#L28, SRC-8#L41, SRC-8#L80 |
| R-16 | Health check delegation lấy token cho từng scope, từng scope một, cho cả quản trị viên directory và hộp thư hub, và giải thích lỗi bằng lời dễ hiểu (thiếu scope, thiếu role ký token, delegation chưa ủy quyền, user thiếu hoặc bị khóa, API chưa bật); chạy theo yêu cầu từ khu admin, hằng ngày, và do người sửa delegation chạy theo yêu cầu ngay sau mỗi lần sửa ở Google console; bản kiểm cho mọi hub và mọi scope theo lịch giám sát là SPEC-4/R-06; cảnh báo vận hành khi lỗi | SRC-1#L355, SRC-1#L369, SRC-1#L388, SRC-1#L482 |
| R-17 | Admin gửi một thông báo tới mọi alias active: mỗi alias nhận một thư riêng gửi tới chính nó từ hộp thư liên kết của admin, gửi song song tối đa 5 thư cùng lúc (giá trị cấu hình được); trước khi gửi admin xác nhận "Gửi <tiêu đề> tới N alias?" với N là alias enabled không phải admin sau khi bỏ trùng địa chỉ không phân biệt hoa thường; lỗi ở một người nhận không dừng phần còn lại; admin thấy tổng, số đã gửi và lỗi theo alias, và nhận một thư tóm tắt ở hộp thư liên kết; tiêu đề rỗng, nội dung rỗng, tiêu đề có CR hoặc LF, không có người nhận, hay admin không có hộp thư liên kết gửi được, mỗi trường hợp bị từ chối với thông báo riêng, không bao giờ dùng địa chỉ hub thay; tab trong tiêu đề được phép; hộp thư liên kết do một admin khác đặt khi tạo hoặc sửa login admin, phải là hộp thư nhân viên có licence, không phải hub, alias hay hộp thư kiểm tra, và "gửi được" nghĩa là app mạo danh được hộp thư đó; tiêu đề hoặc nội dung chỉ có ký tự trắng tính là rỗng; mỗi lần xác nhận gửi đúng một đợt, nút xác nhận bị khóa khi đang gửi; nút "gửi lại cho các alias lỗi" chỉ gửi tới các alias lỗi | SRC-1#L123, SRC-1#L260, SRC-1#L399, SRC-8#L42, SRC-8#L80, SRC-9#L20, SRC-9#L21 |
| R-18 | Chuyển hộp thư nhân viên thành alias: chạy thử trước; kiểm hub đích còn chỗ (R-11); giải phóng địa chỉ bằng đổi tên tài khoản nhân viên, chờ địa chỉ thôi trỏ về tài khoản đó và thử gỡ địa chỉ cũ mà Google tự thêm làm alias của tài khoản đã đổi tên cho tới khi nó thật sự mất, rồi mới gắn vào hub; sau khi gắn, alias chạy lại hai kiểm ready của R-07 trước khi gửi được; xóa tài khoản cũ là bước riêng, chỉ được làm sau khi hub giữ địa chỉ và bản sao đã kiểm, kèm cảnh báo file đã chuyển chủ sẽ không trở lại; chiều ngược lại gỡ địa chỉ khỏi hub trước khi đổi tên tài khoản trở lại | SRC-1#L124, SRC-1#L356, SRC-1#L381, SRC-1#L385, SRC-1#L389 |
| R-19 | Chuyển alias giữa các hub làm từng alias một; chạy thử kiểm tổng chỗ trống của hub đích cho mọi alias trong lệnh trước khi ghi bất cứ gì; trong lúc chuyển mọi phiên của alias kết thúc (SPEC-1/R-10) và alias không gửi được; alias chỉ tính là đã chuyển khi Google xác nhận hub đích giữ địa chỉ, tài khoản trỏ tới hub đích, và hai kiểm ready của R-07 đạt trên hub đích; mail, lịch và file trước đó của alias được chép sang hub đích, và sau khi chuyển alias thấy chúng từ hub đích; thời gian địa chỉ không nhận thư được đo và báo cho từng alias (N-02) | SRC-1#L357, SRC-1#L378, SRC-1#L382, SRC-1#L385, SRC-1#L479, SRC-7#L30, SRC-7#L45 |
| R-20 | Nâng cấp plain alias có sẵn lên dạng group cùng địa chỉ: chạy thử trước; làm từng địa chỉ một; giữ send-as; danh sách thư của địa chỉ giống hệt trước và sau, và một thư thử từ người ngoài group tới nơi, trước khi sang địa chỉ kế; probe giao thư chịu giới hạn 10 phút của R-06; lệnh hàng loạt dừng ở địa chỉ đầu tiên không đạt, chạy lại thì bỏ qua địa chỉ đã nâng cấp; rollback khôi phục plain alias; báo thời gian địa chỉ không nhận thư; bỏ qua login admin | SRC-1#L358, SRC-1#L360, SRC-7#L27, SRC-7#L45 |
| R-21 | Thay đổi hàng loạt (chuyển nhiều alias, retire hub, chuyển dữ liệu) hiện preview mọi thay đổi trước khi áp dụng, preview không đổi gì, chạy lại an toàn và báo kết quả từng mục; retire hub chuyển mọi alias của nó, kết thúc phiên liên quan và giữ bản ghi hub ở trạng thái disabled; khi retire hub, preview đề xuất hub ít tải nhất cho từng alias và admin xác nhận; tổng chỗ trống không đủ thì từ chối toàn bộ trước khi ghi; hub còn alias ở setup incomplete hoặc clean-up pending thì retire bị từ chối cho tới khi các alias đó được xóa hoặc hoàn tất | SRC-1#L354, SRC-1#L357, SRC-8#L43, SRC-8#L80 |
| R-22 | Hub, alias và cấu hình hub của app đang chạy được chuyển sang app mới; alias chuyển sang ở setup incomplete và chỉ thành enabled sau khi chạy lại hai kiểm ready của R-07; mật khẩu và login admin chuyển theo SPEC-1/R-20; vận hành chạy chuyển dữ liệu bằng công cụ có preview theo R-21; alias disabled ở app cũ sang disabled sau khi qua kiểm ready; alias clean-up pending ở app cũ sang clean-up pending với phần còn sót | BRIEF-1/C-88, SRC-4#L24, SRC-7#L31, SRC-7#L45, SRC-8#L44, SRC-8#L80 |
| R-23 | Mọi thao tác quản trị của SPEC này, gồm cả lần bị từ chối, tạo đúng một bản ghi audit chỉ thêm (actor, target, thời điểm, nguồn, kết quả): tạo, gửi lại, tắt, bật lại, xóa tài khoản; thêm, tắt, bật lại, retire, sửa sức chứa hub; chuyển alias; chuyển đổi hộp thư; nâng cấp plain alias; gửi thông báo; xác nhận đối soát | SRC-1#L102, SRC-1#L327 |

<!-- decision: R-02 -->
| C: là login admin | C: địa chỉ đúng định dạng và thuộc domain cấu hình | C: tên hiển thị dài từ 1 tới 100 ký tự | C: hub enabled và còn chỗ | C: mật khẩu đạt SPEC-1/R-04 | A: kết quả |
| --- | --- | --- | --- | --- | --- |
| - | N | - | - | - | từ chối, lỗi địa chỉ, không ghi gì |
| - | Y | N | - | - | từ chối, lỗi tên hiển thị, không ghi gì |
| N | Y | Y | N | - | từ chối, lỗi hub kèm tải/sức chứa, không ghi gì |
| N | Y | Y | Y | N | từ chối, nêu từng luật mật khẩu bị vi phạm, không ghi gì |
| Y | Y | Y | - | N | từ chối, nêu từng luật mật khẩu bị vi phạm, không ghi gì |
| N | Y | Y | Y | Y | tiếp tục kiểm directory (R-03), rồi cấp phát |
| Y | Y | Y | - | Y | tiếp tục kiểm directory (R-03), rồi tạo login admin enabled không có hub |

<!-- decision: R-06 -->
| C: Google trả xung đột | C: hub dự định đang giữ địa chỉ | C: đang chuyển hub và hub cũ đang giữ | C: đọc lại thấy có hiệu lực trong ≤ 10 phút | A: kết quả bước |
| --- | --- | --- | --- | --- |
| N | - | - | Y | xong |
| N | - | - | N | lỗi, nêu tên bước |
| Y | Y | - | Y | xong |
| Y | Y | - | N | lỗi, nêu tên bước |
| Y | N | Y | Y | xong sau khi thử lại |
| Y | N | Y | N | lỗi, nêu hub cũ là bên đang giữ |
| Y | N | N | - | lỗi ngay, nêu bên đang giữ |

<!-- decision: R-08 -->
| C: tài khoản đích là chính admin | C: tài khoản đích tồn tại | C: mọi bước dọn Google xong | A: kết quả |
| --- | --- | --- | --- |
| Y | - | - | từ chối, không đổi gì |
| N | N | - | từ chối, not found |
| N | Y | Y | deleted |
| N | Y | N | clean-up pending, login bị chặn, phiên kết thúc, liệt kê phần còn sót |

<!-- decision: R-11 -->
| C: hub enabled | C: tải đọc từ Google < sức chứa | A: có trong ô chọn hub |
| --- | --- | --- |
| N | - | không |
| Y | N | không |
| Y | Y | có |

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
| P-04 | Xóa alias | N | R-08 |
| P-05 | Thêm, tắt hoặc bật lại hub | N | R-13 |
| P-06 | Chạy health check delegation | N | Y |
| P-07 | Xem báo cáo đối soát hub | N | Y |
| P-08 | Gửi thông báo tới mọi alias | N | R-17 |
| P-09 | Chuyển hộp thư nhân viên thành alias và ngược lại | N | R-18 |
| P-10 | Chuyển alias giữa các hub | N | R-19 |
| P-11 | Nâng cấp plain alias lên dạng group | N | R-20 |
| P-12 | Sửa sức chứa hub | N | R-13 |
| P-13 | Retire hub | N | R-21 |
| P-14 | Xác nhận một chênh lệch đối soát | N | R-14 |
| P-15 | Đặt hộp thư liên kết của admin | N | R-17 |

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
2. Tắt tài khoản setup incomplete, disabled hoặc clean-up pending bị từ chối, không đổi gì.
3. Admin bật lại một tài khoản disabled (X-04); đăng nhập lại bằng cùng mật khẩu (R-10).

### F-05 Gửi thông báo

1. Admin nhập tiêu đề và nội dung; kiểm theo bảng quyết định của R-17, lỗi thì từ chối với thông báo riêng và không gửi gì.
2. App đếm N alias nhận và hỏi "Gửi <tiêu đề> tới N alias?" (R-17).
3. App gửi từng thư riêng từ hộp thư liên kết của admin, tối đa 5 thư cùng lúc; lỗi ở một người nhận không dừng phần còn lại (R-17).
4. Admin thấy tổng, số đã gửi, lỗi theo alias, và nhận thư tóm tắt ở hộp thư liên kết (R-17).

### F-06 Chuyển alias giữa các hub

1. Admin chạy thử; tổng chỗ trống của hub đích không đủ cho mọi alias trong lệnh thì dừng trước khi ghi (R-19, R-21).
2. Với từng alias: kết thúc phiên, chặn gửi, gỡ địa chỉ ở hub cũ, thêm ở hub mới (xung đột do hub cũ còn giữ thì thử lại theo R-06), tạo lại send-as, trỏ tài khoản tới hub mới, chép mail, lịch và file (R-19).
3. Alias chỉ tính là đã chuyển khi đọc lại từ hub đích thấy địa chỉ và hai kiểm ready đạt (R-19, R-07); thời gian địa chỉ không nhận thư được báo (N-02); lỗi thì báo kết quả theo từng alias, chạy lại chỉ làm phần còn lại (R-21).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |
| AC-01 | 2 alias, 1 admin không có hub, 1 alias đã được cấp vai trò admin trên hub-1, và 1 tài khoản clean-up pending | admin mở danh sách tài khoản | 5 dòng, tổng số là 5; dòng admin gốc có dấu admin và không có hub; dòng alias được nâng lên admin có dấu admin và hub-1; dòng clean-up pending hiện trạng thái đó; phản hồi không có trường mật khẩu, mã băm hay bí mật nào | R-01, P-01 |
| AC-02 | một phiên alias | lần lượt gọi từng chức năng P-01 tới P-15, bỏ qua màn hình admin | mỗi lời gọi trả 403 và không có gì thay đổi | P-01, P-02, P-03, P-04, P-05, P-06, P-07, P-08, P-09, P-10, P-11, P-12, P-13, P-14, P-15 |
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
| AC-15 | alias "chi.le@inapps.net" đã cấp phát | một đồng nghiệp cùng Workspace gửi thư và lời mời họp tới alias | thư và lời mời giữ "chi.le@inapps.net" trong To, Delivered-To và danh sách khách, và chỉ hiện trong hộp thư và lịch của alias đó | R-05 |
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
| AC-77 | đang chuyển alias "chi@inapps.net" từ hub-1 sang hub-2, Google trả xung đột vì hub-1 còn giữ địa chỉ trong 3 phút | bước thêm địa chỉ trên hub-2 chạy | bước thử lại và xong ở phút thứ 3, không báo lỗi | R-06, F-06 |
| AC-78 | thư thử tới alias chưa tới hub sau 10 phút | chạy kiểm ready | alias ở setup incomplete, bước "thư thử đến" được nêu tên là lỗi | R-07, X-10 |
| AC-79 | alias "chi@inapps.net" trên hub-1 có 1 phiên đang mở | admin bắt đầu chuyển alias sang hub-2 | phiên trả 401 ở request tiếp theo; trong lúc chuyển alias không gửi được thư | R-19 |
| AC-80 | alias đã chuyển xong | đọc kết quả chuyển | kết quả nêu thời gian địa chỉ không nhận thư của alias, tính bằng giây | R-19, N-02 |
| AC-81 | "giang@inapps.net" là group alias của hub-1 | admin thêm "giang@inapps.net" làm hub | bị từ chối vì không phải user có licence, không hub nào được thêm | R-13, F-03 |
| AC-82 | "hub1@inapps.net" đã là hub | admin thêm "hub1@inapps.net" làm hub lần nữa | bị từ chối, không có hub thứ hai | R-13 |
| AC-83 | địa chỉ quản trị viên directory cấu hình là "dir-admin@inapps.net" | admin thêm "dir-admin@inapps.net" làm hub | bị từ chối | R-13 |
| AC-84 | hộp thư nhân viên "em.vo@inapps.net" vừa được đổi tên và Google tự thêm "em.vo@inapps.net" làm alias của tài khoản đã đổi tên sau 4 phút | chuyển đổi tiếp tục | app thử gỡ alias tự thêm tới khi Google không còn liệt kê nó, rồi mới gắn địa chỉ vào hub | R-18 |
| AC-85 | hộp thư nhân viên chuyển đổi xong thành alias | kiểm sau chuyển đổi | alias chạy lại hai kiểm ready và chỉ gửi được sau khi đạt | R-18, R-07 |
| AC-86 | alias "em.vo@inapps.net" chuyển về hộp thư thật | chạy chuyển đổi ngược | địa chỉ được gỡ khỏi hub trước khi tài khoản được đổi tên trở lại | R-18 |
| AC-87 | admin bấm xóa tài khoản nhân viên cũ sau khi hub đã giữ địa chỉ và bản sao đã kiểm | admin xác nhận | admin thấy cảnh báo file đã chuyển chủ sẽ không trở lại trước khi xóa | R-18 |
| AC-88 | lệnh nâng cấp 3 plain alias, địa chỉ thứ 2 không qua kiểm (thư thử không tới trong 10 phút) | admin chạy nâng cấp | địa chỉ 1 được nâng cấp, lệnh dừng ở địa chỉ 2, địa chỉ 3 chưa bị đổi | R-20 |
| AC-89 | lệnh nâng cấp ở AC-88 đã dừng | admin chạy rollback địa chỉ 2 rồi chạy lại lệnh | địa chỉ 2 về plain alias; lần chạy lại bỏ qua địa chỉ 1 | R-20 |
| AC-90 | admin tắt một alias | đọc nhật ký audit | có đúng một bản ghi cho việc tắt | R-23 |
| AC-91 | alias "dung.pham@inapps.net" vừa bị xóa và chuyển sang deleted | admin tạo lại alias "dung.pham@inapps.net" | bản ghi deleted cũ không chặn; việc tạo đi qua kiểm directory (R-03) như một địa chỉ mới | R-03 |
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
| AC-112 | admin "an.admin@inapps.net" | admin "an.admin@inapps.net" tự đặt hộp thư liên kết của mình | từ chối, không đổi gì | R-17, P-15 |
| AC-113 | admin khác sửa login admin "an.admin@inapps.net" | đặt hộp thư liên kết là một hub, một alias, hộp thư kiểm tra, rồi một hộp thư nhân viên có licence mà app mạo danh được | ba giá trị đầu bị từ chối; giá trị cuối được lưu | R-17, P-15 |
| AC-114 | tiêu đề gồm 3 dấu cách, rồi lần khác nội dung chỉ có tab và xuống dòng | admin gửi thông báo | lần đầu từ chối với lỗi tiêu đề rỗng; lần sau từ chối với lỗi nội dung rỗng | R-17 |
| AC-115 | 4 alias nhận | admin bấm xác nhận hai lần liên tiếp | nút xác nhận bị khóa sau lần bấm đầu, mỗi alias nhận đúng một thư | R-17 |
| AC-116 | đợt gửi tới 4 alias, alias thứ 2 lỗi | admin bấm "gửi lại cho các alias lỗi" | chỉ alias thứ 2 nhận thư; 3 alias kia không nhận thư thứ hai | R-17 |
| AC-117 | hub-5 có 2 alias enabled, hub-A 10/30, hub-B 25/30 | admin chạy thử retire hub-5 | preview đề xuất hub-A cho từng alias và chờ admin xác nhận; không đổi gì | R-21 |
| AC-118 | hub-5 có 3 alias, các hub khác còn tổng 2 chỗ | admin retire hub-5 | từ chối toàn bộ trước khi ghi, không alias nào bị chuyển, hub-5 vẫn enabled | R-21, X-09 |
| AC-119 | hub-5 có 1 alias enabled và 1 alias ở setup incomplete | admin retire hub-5 | từ chối, hub-5 vẫn enabled; sau khi xóa alias setup incomplete thì retire được | R-21, X-09 |
| AC-120 | app cũ có alias "em@inapps.net" disabled và "phuc@inapps.net" clean-up pending với phần còn sót là send-as | vận hành chạy công cụ chuyển dữ liệu, xem preview rồi xác nhận | preview liệt kê cả hai và không đổi gì; sau khi chuyển "em@inapps.net" ở disabled sau khi qua kiểm ready, "phuc@inapps.net" ở clean-up pending với phần còn sót là send-as | R-22, R-21, X-17 |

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
| 0.2.0 | 2026-10-27 | Claude | Detail: lưới trạng thái, bảng quyết định, acceptance criteria; thêm T-07, DF-09; đóng 8 câu hỏi theo SRC-7 (hub tắt bật lại được qua X-15, sức chứa 1 đến 30, thử lại 10 phút, chép dữ liệu khi chuyển hub); xử lý review specs/review/SPEC-2-0.2.0.md: tách tắt và retire hub, định nghĩa tải hub, bảng R-02 cho login admin, ngoại lệ gửi lại ở R-03, thử lại khi chuyển hub và quy tắc send-as ở R-06, kiểm ready sau chuyển hub và chuyển đổi, bổ sung R-20 theo SRC-1#L360, thêm P-12 tới P-15, AC-73 tới AC-96, N-02, 10 câu hỏi mở |
