---
id: SPEC-1
title: Đăng nhập, phiên, mật khẩu và vai trò
version: 1.0.1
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
approved_hash: sha256:35db89473da6d42ce5ff819c
---

# SPEC-1: Đăng nhập, phiên, mật khẩu và vai trò

<!-- Skyline SPEC (project flow, full): acceptance criteria, decision tables, exact guards and boundaries. One row, one fact. Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). Each unknown becomes a CLARIFY marker; never guess. -->

## 1. Scope

Hiện thực BRIEF-1/C-01, BRIEF-1/C-02, BRIEF-1/C-03 và BRIEF-1/C-87, cùng phần tài khoản đăng nhập và mật khẩu của BRIEF-1/C-88. Quản lý alias, hub và cấp phát trên Google thuộc SPEC-2.

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | Tài khoản đăng nhập | Bản ghi đăng nhập trong app của một alias hoặc một admin: địa chỉ, tên hiển thị, hub, vai trò và trạng thái | SRC-1#L111 |
| T-02 | Vai trò | Alias hoặc admin; cố định lúc đăng nhập; admin không có hộp thư; app không có vai trò Operator và không có màn hình vận hành: operator hạ tầng dùng tài khoản cá nhân có xác thực nhiều lớp và bật tắt công tắc bằng một lệnh vận hành một bước, không qua đăng nhập của app | SRC-1#L258, SRC-1#L317, SRC-1#L325, SRC-1#L362, SRC-13#L21, SRC-13#L46 |
| T-03 | Phiên | Token ngẫu nhiên dài, không mang dữ liệu đọc được, giữ ở server, hết hạn theo tuổi tính từ lúc tạo | SRC-1#L252, SRC-1#L320 |
| T-04 | Mật khẩu tạm | Mật khẩu admin đặt cho tài khoản khác, người dùng phải thay ở lần đăng nhập sau | SRC-1#L115 |
| T-05 | Khóa tạm | Khoảng thời gian từ chối mọi lần đăng nhập sau nhiều lần sai liên tiếp | SRC-1#L256, SRC-1#L322 |
| T-06 | Bản ghi đăng nhập khác | Ticket, authorization code hoặc browser-session ID dùng cho SSO; không phải phiên | SRC-1#L319 |
| T-07 | Hub dùng được | Hub đã gán cho alias, đang enabled, chưa bị gỡ và không mang dấu không truy cập được; dấu chỉ do lỗi làm hub không đọc hoặc gửi được mail đặt (mạo danh thất bại, hub không tồn tại, lỗi Gmail API ở 2 lượt kiểm liên tiếp) và lượt kiểm đạt kế tiếp gỡ (R-08) | SRC-1#L334, SRC-10#L21, SRC-10#L53, SRC-11#L21, SRC-11#L42, SRC-12#L31, SRC-12#L43 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | Account.address | text | có | lưu chữ thường; so khớp theo R-01 | SRC-1#L107, SRC-1#L112 |
| DF-02 | Account.display_name | text | có | không rỗng, tối đa 100 ký tự | SRC-1#L112 |
| DF-03 | Account.role | alias \| admin | có | R-16; không có giá trị operator | SRC-1#L258, SRC-1#L317, SRC-13#L21, SRC-13#L46 |
| DF-04 | Account.state | enabled \| disabled \| setup incomplete \| clean-up pending | có | chỉ enabled đăng nhập được (R-01) | SRC-1#L111, SRC-1#L114, SRC-1#L116 |
| DF-05 | Account.password_hash | text | có | R-03 | SRC-1#L251, SRC-1#L321 |
| DF-06 | Account.must_change_password | boolean | có | R-14 | SRC-1#L115 |
| DF-07 | Account.hub | tham chiếu hub | với alias | R-08; login chỉ admin không chiếm slot hub, còn alias được nâng lên admin vẫn giữ slot (R-17) | SRC-1#L110, SRC-1#L120, SRC-1#L334 |
| DF-08 | Session.token | text ngẫu nhiên | có | R-05 | SRC-1#L252, SRC-1#L320 |
| DF-09 | Session.account | tham chiếu tài khoản | có | | SRC-1#L320 |
| DF-10 | Session.expires_at | thời điểm | có | mặc định 24 giờ sau khi tạo, cấu hình được | SRC-1#L252, SRC-1#L320 |
| DF-11 | FailedAttempts | bộ đếm theo tài khoản và theo nguồn | có | R-12 | SRC-1#L256, SRC-1#L322 |
| DF-12 | AuditEntry | actor, target, thời điểm, địa chỉ nguồn của request, kết quả | có | chỉ thêm, R-19 | SRC-1#L327 |
| DF-13 | PasswordResetNotice | admin đã đặt lại, thời điểm | có | R-15 | SRC-6#L17, SRC-6#L18 |
| DF-14 | SecurityHistoryEntry | tài khoản, loại (đặt lại mật khẩu hoặc đăng nhập), actor, thời điểm, địa chỉ nguồn | có | không ai sửa hay xóa được (R-15) | SRC-7#L23, SRC-7#L45 |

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
| X-03 | S-01 | đổi mật khẩu, vai trò, hub hoặc trạng thái tài khoản, xóa alias, retire hub | | S-02 | R-10 |
| X-04 | S-03 | lần thất bại được đếm | failures >= 5 | S-04 | R-12 |
| X-05 | S-04 | hết thời gian chờ | | S-03 | R-12 |
| X-06 | S-03 | lần thất bại được đếm | failures < 5 | S-03 | R-12 |
| X-07 | S-03 | đăng nhập thành công | | S-03 | R-12 |
| X-08 | S-04 | admin đặt mật khẩu tạm | | S-03 | R-12, R-14 |

Ô bị từ chối:

- S-02 × mọi request dùng token đó, trừ đăng xuất: từ chối 401, phiên không mở lại (R-05, AC-08, AC-15).
- S-02 × đăng xuất lần nữa: không có phiên để thu hồi; vẫn trả thành công để client về trang đăng nhập (R-06, R-09, SRC-7#L21, SRC-7#L45, AC-51).
- S-04 × đăng nhập đúng mật khẩu: từ chối 429, vẫn locked (R-12, AC-22, AC-46).
- S-04 × sai mật khẩu: từ chối 429, vẫn locked (R-12, AC-56).

`failures` là số lần thất bại được đếm trong cửa sổ của R-12 (sai mật khẩu, hoặc đúng mật khẩu nhưng bị từ chối); ngưỡng 5 là giá trị mặc định cấu hình được (SRC-1#L322).

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Người dùng đăng nhập bằng địa chỉ và mật khẩu của mình; địa chỉ được bỏ khoảng trắng hai đầu và so khớp không phân biệt hoa thường; kết quả theo bảng quyết định của R-01, trong đó tài khoản không enabled nhập đúng mật khẩu nhận cùng thất bại chung như sai mật khẩu; alias vào hộp thư riêng, admin vào khu admin, và trang hiện tên hiển thị của người dùng | SRC-1#L107, SRC-1#L116, SRC-7#L22, SRC-7#L45 |
| R-02 | Địa chỉ không tồn tại và mật khẩu sai cho cùng mã phản hồi, cùng thông báo, với thời gian tương tự: qua 100 lần đo mỗi phía, trung vị thời gian xử lý chênh nhau dưới 50 ms | SRC-1#L107, SRC-1#L321, SRC-8#L22, SRC-8#L80 |
| R-03 | Mật khẩu chỉ lưu dạng băm một chiều, có salt, bằng thuật toán băm mật khẩu chậm có chủ ý (ví dụ Argon2id, hoặc bcrypt cost từ 12); không lưu mật khẩu dạng chữ hay mã hóa đảo ngược được; không màn hình, phản hồi, log hay export nào chứa mật khẩu hay mã băm; phiên chỉ mở khi xác minh mật khẩu thành công rõ ràng | SRC-1#L251, SRC-1#L321 |
| R-04 | Mọi đường đặt mật khẩu (tự đổi, admin đặt lại, tạo tài khoản, công cụ hàng loạt) dùng một chính sách kiểm ở server: từ 8 tới 128 ký tự, có chữ thường, chữ hoa, chữ số và ký tự đặc biệt; phản hồi nêu từng luật bị vi phạm; màn hình đổi mật khẩu hiện các luật và kiểm khi gõ; ký tự đặc biệt là mọi ký tự không phải chữ cái hay chữ số; dấu cách được dùng, ký tự điều khiển bị cấm; chữ có dấu như "đ", "Ê" tính là chữ cái cho luật chữ thường và chữ hoa | SRC-1#L257, SRC-1#L321, SRC-7#L20, SRC-7#L45, SRC-8#L21, SRC-8#L80 |
| R-05 | Phiên hết hạn khi tuổi tính từ lúc tạo ≥ thời gian cấu hình được (mặc định 24 giờ; tuổi đúng 24 giờ là hết hạn), được kiểm ở mọi request; phiên hết hạn bị xóa khỏi kho dữ liệu trong tối đa 24 giờ sau lúc hết hạn; sau khi bị từ chối, client bỏ phiên đã lưu và về trang đăng nhập | SRC-1#L252, SRC-1#L320, SRC-8#L22, SRC-8#L80 |
| R-06 | Mọi endpoint backend cần phiên hợp lệ, trừ đăng nhập, đăng xuất và một danh sách endpoint công khai được review, gồm các endpoint SSO, endpoint sức khỏe chỉ trả trạng thái và version, không dữ liệu nào khác, và endpoint nhận thông báo Gmail push chỉ nhận request mang token OIDC hợp lệ của Pub/Sub, token sai hoặc thiếu trả 401; đăng xuất không cần phiên hợp lệ để trình duyệt luôn về được trang đăng nhập (R-09); endpoint mới được bảo vệ mặc định; gọi endpoint cần phiên mà không có phiên trả 401; path lạ trả 404 | SRC-1#L253, SRC-1#L316, SRC-7#L21, SRC-7#L45, SRC-18#L19, SRC-18#L27 |
| R-07 | Chỉ token do chính đăng nhập của app cấp mới được nhận là phiên; ticket, authorization code và browser-session ID bị từ chối 401 trên mọi route | SRC-1#L319 |
| R-08 | Alias không có hub dùng được bị từ chối đăng nhập, không có hub mặc định thay thế, không phiên nào được tạo; thông báo và cảnh báo tùy trường hợp: (a) alias không có hub (chưa gán, hoặc hub bị tắt hay bị gỡ) thấy "chưa thiết lập đúng, liên hệ admin", và một cảnh báo nêu tên alias tới hộp thư vận hành riêng trong 5 phút, tối đa một email mỗi giờ cho mỗi alias; (b) alias có hub đã gán nhưng hub mang dấu không truy cập được thấy thông báo của SPEC-4/R-11 "Hộp thư tạm thời không truy cập được, đội vận hành đã được báo. Mã tham chiếu: <ID>", và cảnh báo gửi theo sự cố của hub như SPEC-4/R-11 (khi sự cố bắt đầu, nhắc mỗi giờ, khi sự cố hết), không gửi theo từng alias; cảnh báo đi qua kênh không phụ thuộc hộp thư hub nào hay tài khoản của nhân viên nào; gửi cảnh báo lỗi thì người dùng vẫn nhận cùng thông báo và lỗi được ghi log; vì hub còn alias không tắt được, alias đang có phiên rơi vào tình trạng không có hub dùng được khi health check đánh dấu hub của alias không truy cập được; chỉ lỗi làm hub không đọc hoặc gửi được mail mới đặt dấu: mạo danh hub thất bại, hub không tồn tại (ví dụ bị xóa trực tiếp trên Google), hoặc lỗi Gmail API lặp lại ở 2 lượt kiểm liên tiếp; lỗi Calendar hay Drive và lỗi Gmail API chỉ ở một lượt không đặt dấu; health check tự động của SPEC-4/R-12 kiểm mọi hub ít nhất mỗi 15 phút, lượt kiểm kế tiếp đạt thì gỡ dấu, trong đó một lượt kiểm là đạt khi mạo danh hub và Gmail API cùng đạt, lỗi Calendar hay Drive không ảnh hưởng dấu; health check admin chạy tay ở SPEC-2/R-16 đặt và gỡ dấu theo đúng các điều kiện đó; lượt chạy tay và lượt tự động cùng tính vào "2 lượt kiểm liên tiếp"; trước khi điều kiện đặt dấu xảy ra hub chưa mang dấu nên vẫn là hub dùng được; phiên alias đang có mà hub không còn dùng được trả 401: phiên của alias không có hub (a) trả 401 kèm cảnh báo toàn vẹn dữ liệu nêu tên alias, gộp tối đa một email mỗi giờ cho mỗi alias, còn phiên của alias có hub mang dấu (b) trả 401 với cảnh báo theo sự cố của hub | SRC-1#L319, SRC-1#L334, SRC-1#L353, SRC-6#L20, SRC-6#L21, SRC-8#L23, SRC-8#L80, SRC-9#L23, SRC-9#L24, SRC-10#L21, SRC-10#L53, SRC-11#L21, SRC-11#L42, SRC-12#L30, SRC-12#L31, SRC-12#L43, SRC-13#L22, SRC-13#L26, SRC-13#L46 |
| R-09 | Đăng xuất thu hồi phiên ở server trước khi xác nhận; client xóa token, địa chỉ, tên hiển thị và vai trò đã lưu rồi về trang đăng nhập | SRC-1#L254, SRC-1#L320 |
| R-10 | Đổi hoặc đặt lại mật khẩu, đổi vai trò, đổi hub, tắt tài khoản, xóa alias hay retire hub kết thúc mọi phiên hiện có của tài khoản đó, kể cả phiên vừa đổi mật khẩu; trình duyệt vừa đổi mật khẩu về trang đăng nhập với thông báo là bản dịch tiếng Việt của "Password updated"; đổi tên hiển thị không kết thúc phiên; giao diện người dùng dùng tiếng Việt cho mọi chuỗi, và các chuỗi tiếng Anh của SRC-1 ("Password updated", "Forgot password? Contact your admin", "not set up correctly, contact your admin") được dịch sang tiếng Việt | SRC-1#L255, SRC-1#L320, SRC-8#L24, SRC-8#L80 |
| R-11 | Người dùng tự đổi mật khẩu bằng mật khẩu hiện tại, mật khẩu mới và xác nhận; xác nhận không khớp bị bắt trước khi gửi form; mật khẩu hiện tại sai thì bị từ chối và phiên vẫn còn; mật khẩu mới trùng mật khẩu hiện tại bị từ chối | SRC-1#L108 |
| R-12 | Lần thất bại bị đếm theo tài khoản và theo nguồn, ở cả đăng nhập và bước kiểm mật khẩu hiện tại khi đổi mật khẩu; lần thất bại gồm sai mật khẩu và đúng mật khẩu nhưng bị từ chối (tài khoản bị tắt, setup incomplete, clean-up pending), cả hai nhận thất bại chung; địa chỉ hoặc mật khẩu rỗng nhận thất bại chung và chỉ được đếm theo IP; khi lần thất bại thứ 5 nằm trong cửa sổ trượt 15 phút tính ngược từ lần thử hiện tại, chính lần thứ 5 nhận thất bại chung và tài khoản bị khóa, từ lần thử thứ 6 mọi lần thử cho tài khoản đó bị từ chối 429 tới khi đã khóa ≥ 15 phút, kể cả mật khẩu đúng; lần thất bại cách lần thử hiện tại đúng 15 phút không còn trong cửa sổ; lần thử trong lúc khóa không được đếm và không gia hạn khóa; nguồn là địa chỉ IP client lấy từ proxy tin cậy đầu tiên của hạ tầng, IPv6 được đếm theo dải /64, và một nguồn có 20 lần thất bại trong 15 phút trên bất kỳ tài khoản nào thì chính lần thứ 20 nhận thất bại chung và nguồn bị khóa 15 phút; IP văn phòng khai trong cấu hình dùng ngưỡng 100 thay cho 20; bốn tham số (ngưỡng tài khoản 5, ngưỡng IP 20, độ dài cửa sổ 15 phút, thời gian khóa 15 phút) là giá trị mặc định cấu hình được, và thông báo khóa hiện thời gian khóa đang cấu hình; bộ đếm theo địa chỉ áp dụng cả với địa chỉ không tồn tại, để R-02 không lộ tài khoản nào có thật; khi bị khóa, phản hồi là mã 429 với thông báo "Quá nhiều lần thử, thử lại sau N phút", trong đó N là thời gian khóa đang cấu hình (mặc định 15); khóa phát sinh ở bước đổi mật khẩu không kết thúc phiên đang mở nhưng bước đổi mật khẩu trả 429; đăng nhập thành công đặt lại bộ đếm của tài khoản nhưng không xóa bộ đếm IP; admin đặt mật khẩu tạm (R-14) gỡ khóa của tài khoản; mỗi lần khóa được ghi log; lần thất bại thứ 5 tạo hai bản ghi audit (thất bại và khóa), lần thử bị 429 tạo một bản ghi, và target của địa chỉ không tồn tại là chính chuỗi địa chỉ đã chuẩn hóa | SRC-1#L256, SRC-1#L322, SRC-7#L17, SRC-7#L18, SRC-7#L19, SRC-7#L45, SRC-8#L22, SRC-8#L25, SRC-8#L26, SRC-8#L80 |
| R-13 | Trang đăng nhập hiện gợi ý là bản dịch tiếng Việt (R-10) của "Forgot password? Contact your admin" có link email tới địa chỉ liên hệ đặt trong cấu hình; đổi địa chỉ không cần sửa code; không có đường đặt lại mật khẩu qua email mà không cần đăng nhập | SRC-1#L109, SRC-8#L24, SRC-8#L80 |
| R-14 | Admin đặt mật khẩu tạm cho tài khoản khác theo R-04, kể cả tài khoản bị tắt hay setup incomplete; mật khẩu cũ hết hiệu lực ngay và mọi phiên kết thúc; ở lần đăng nhập sau người dùng tới thẳng màn hình đổi mật khẩu, và tới khi đổi xong chỉ đổi mật khẩu, đăng xuất (R-16) và xem lịch sử bảo mật của mình (R-15) dùng được, mọi chức năng khác bị từ chối 403; admin không đặt lại mật khẩu của chính mình theo cách này; tài khoản không tồn tại bị từ chối; thông báo đặt lại hiện theo R-15 (hiện ở mọi lần đăng nhập bằng mật khẩu tạm, kể cả của admin, và báo 1 lần ở lần đăng nhập đầu tiên bằng mật khẩu do chính alias đặt), và không tắt được; mọi lần đặt lại được ghi đều tính và đều có trong thông báo 30 ngày, kể cả khi hai admin đặt lại cùng lúc; khi đó mật khẩu có hiệu lực là của lần ghi sau | SRC-1#L115, SRC-1#L258, SRC-8#L27, SRC-8#L30, SRC-8#L80, SRC-10#L22, SRC-10#L53, SRC-11#L22, SRC-11#L42 |
| R-15 | Vai trò admin không mở được nội dung email của alias (R-16); đường đặt mật khẩu tạm (R-14) vẫn cho admin đăng nhập thay alias, nhưng không làm lén được, theo BRIEF-1/G-06 mọi lần admin truy cập hộp thư alias đều để lại dấu vết alias thấy được: alias thấy thông báo liệt kê các lần đặt lại mật khẩu trong 30 ngày gần nhất mà alias chưa được báo, mỗi lần nêu admin nào đặt lại và ngày giờ theo múi giờ công ty; mỗi lần đặt lại chỉ được báo 1 lần: thông báo của nó hiện ở mọi lần đăng nhập bằng mật khẩu tạm và ở lần đăng nhập đầu tiên bằng mật khẩu do chính alias đặt sau lần đặt lại đó, rồi không hiện ở các lần đăng nhập sau (lần đăng nhập bằng mật khẩu tạm không tính, vì admin cũng giữ mật khẩu đó); thông báo không tắt được bằng thao tác nào; mọi lần đặt lại ghi audit (R-19); mật khẩu cũ của alias ngừng hoạt động; mỗi người dùng luôn xem được lịch sử bảo mật của chính mình gồm mọi lần mật khẩu bị đặt lại và mọi lần đăng nhập, kèm thời điểm và địa chỉ nguồn, mà không ai sửa hay xóa được, vì vậy lần đặt lại cũ hơn 30 ngày không còn trong thông báo nhưng vẫn còn trong lịch sử bảo mật; lịch sử bảo mật được giữ suốt đời tài khoản, tách khỏi audit vốn bị xóa khi tròn 1 năm (R-19), và bị xóa cùng tài khoản | BRIEF-1/G-06, BRIEF-1/C-83, BRIEF-1/C-87, SRC-59#L22, SRC-59#L26, SRC-59#L30, SRC-6#L17, SRC-6#L18, SRC-7#L23, SRC-7#L45, SRC-8#L28, SRC-8#L29, SRC-8#L80, SRC-10#L22, SRC-10#L53 |
| R-16 | Vai trò được kiểm ở server: alias gọi chức năng admin bị từ chối 403 (cùng mã 403 với từ chối do phải đổi mật khẩu, R-14); admin gọi chức năng hộp thư (mail, lịch, file, tài liệu, SSO) bị từ chối với thông báo login admin không có hộp thư; chỉ admin dùng chức năng admin và chỉ alias dùng chức năng hộp thư; mọi vai trò đăng xuất và đổi mật khẩu của mình được | SRC-1#L258, SRC-1#L317, SRC-8#L30, SRC-8#L80 |
| R-17 | Admin cấp hoặc thu hồi vai trò admin cho tài khoản khác; "alias đang dùng" là alias có hub; cấp cho alias đang dùng cần admin xác nhận alias mất quyền hộp thư trong lúc là admin nhưng giữ địa chỉ và slot hub, và xác nhận được kiểm ở server; admin không tự thu hồi vai trò của mình; admin cuối cùng không bị hạ; thu hồi vai trò của login chỉ admin (không có hub) bị từ chối; tài khoản đích không tồn tại bị từ chối; cấp cho người đã là admin hoặc thu hồi của người không phải admin là thao tác không đổi gì, trả thành công và không kết thúc phiên nào; admin không xem được lịch sử bảo mật của người khác ngoài nhật ký audit (R-19), yêu cầu xem bị từ chối với mã 403; thay đổi thật sự áp dụng từ request tiếp theo của tài khoản đó vì mọi phiên cũ kết thúc (R-10) | SRC-1#L110, SRC-1#L255, SRC-8#L30, SRC-8#L80, SRC-9#L26, SRC-9#L27, SRC-9#L29, SRC-9#L30 |
| R-18 | Cập nhật một thuộc tính tài khoản (mật khẩu, trạng thái, vai trò) chỉ đổi thuộc tính đó; hub, vai trò, lịch, thư mục file và tài khoản Google liên kết giữ nguyên; có test tự động cho mỗi kiểu cập nhật | SRC-1#L335 |
| R-19 | Đăng nhập thành công và thất bại, khóa tạm, đăng xuất, đổi và đặt lại mật khẩu, đổi vai trò mỗi việc tạo đúng một bản ghi audit chỉ thêm (actor, target, thời điểm, địa chỉ nguồn, kết quả); bản ghi bị xóa khi tròn 1 năm theo một nghĩa duy nhất của SPEC-4/T-10: khi tới đúng cùng ngày và cùng giờ năm sau theo múi giờ công ty (bản ghi lúc 10:00 ngày 29/2 bị xóa lúc 10:00 ngày 28/2 năm sau); admin xem và lọc theo tài khoản và ngày (theo múi giờ công ty) nhưng không sửa hay xóa được | SRC-1#L327, BRIEF-1/C-83, SRC-7#L43, SRC-7#L45, SRC-8#L22, SRC-8#L80, SRC-21#L21, SRC-21#L24 |
| R-20 | Tài khoản đăng nhập (alias và admin) của app đang chạy được chuyển sang app mới cùng mã băm mật khẩu, vì vậy người dùng đăng nhập bằng mật khẩu đang dùng (ASM-01); trạng thái tài khoản và cờ phải đổi mật khẩu giữ nguyên; mọi phiên cũ bị bỏ, mọi người đăng nhập lại; địa chỉ được chuẩn hóa về chữ thường, và bản ghi trùng sau chuẩn hóa hoặc có tên hiển thị rỗng hay dài hơn 100 ký tự được liệt kê để admin xử lý trước khi chuyển; lịch sử bảo mật (R-15) bắt đầu từ ngày chuyển; mã băm không thỏa R-03 được băm lại bằng thuật toán hiện tại ở lần đăng nhập thành công đầu tiên | BRIEF-1/C-88, BRIEF-1/ASM-01, SRC-4#L24, SRC-8#L31, SRC-8#L80 |
| R-21 | Phiên chỉ được tạo khi mật khẩu vừa xác minh vẫn là mật khẩu hiện tại của tài khoản tại lúc tạo phiên, vì vậy một lần đăng nhập bằng mật khẩu cũ chạy song song với đổi hoặc đặt lại mật khẩu không để lại phiên sống | SRC-1#L115, SRC-1#L255 |

<!-- decision: R-01 -->
| C: tài khoản hoặc nguồn đang bị khóa | C: địa chỉ hoặc mật khẩu rỗng | C: địa chỉ tồn tại | C: mật khẩu đúng | C: trạng thái enabled | C: là alias không có hub dùng được | C: hub đã gán mang dấu không truy cập được | A: kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Y | - | - | - | - | - | - | từ chối 429 do khóa tạm (R-12) |
| N | Y | - | - | - | - | - | thất bại chung, chỉ đếm theo IP (R-12) |
| N | N | N | - | - | - | - | thất bại chung (R-02) |
| N | N | Y | N | - | - | - | thất bại chung (R-02) |
| N | N | Y | Y | N | - | - | thất bại chung như sai mật khẩu, không mở phiên (R-02) |
| N | N | Y | Y | Y | Y | Y | từ chối với thông báo của SPEC-4/R-11 có mã tham chiếu, cảnh báo theo sự cố của hub (R-08) |
| N | N | Y | Y | Y | Y | N | từ chối "chưa thiết lập đúng, liên hệ admin" và cảnh báo nêu tên alias (R-08) |
| N | N | Y | Y | Y | N | - | mở phiên (R-05) |

<!-- decision: R-17 -->
| C: tài khoản đích tồn tại | C: tài khoản đích là chính mình | C: thu hồi và đích là admin cuối cùng | C: thu hồi và đích là login chỉ admin | C: thao tác không đổi gì | C: cấp cho alias đang dùng | C: admin đã xác nhận | A: kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- |
| N | - | - | - | - | - | - | từ chối |
| Y | Y | - | - | - | - | - | từ chối |
| Y | N | Y | - | - | - | - | từ chối |
| Y | N | N | Y | - | - | - | từ chối |
| Y | N | N | N | Y | - | - | trả thành công, không đổi gì |
| Y | N | N | N | N | Y | N | yêu cầu xác nhận, chưa đổi gì |
| Y | N | N | N | N | Y | Y | đổi vai trò, mọi phiên của đích kết thúc |
| Y | N | N | N | N | N | - | đổi vai trò, mọi phiên của đích kết thúc |

## 6. Permissions

<!-- Columns after Action are actors: BRIEF-n/A-nn. Cells: Y, N, or a rule code (R-nn) meaning "allowed when that rule holds". -->

| Code | Action | BRIEF-1/A-01 Alias user | BRIEF-1/A-02 Admin |
| --- | --- | --- | --- |
| P-01 | Đăng nhập | R-01 | R-01 |
| P-02 | Đăng xuất | Y | Y |
| P-03 | Đổi mật khẩu của mình | Y | Y |
| P-04 | Đặt mật khẩu tạm cho tài khoản khác | N | R-14 |
| P-05 | Cấp hoặc thu hồi vai trò admin | N | R-17 |
| P-06 | Dùng chức năng hộp thư | Y | N |
| P-07 | Xem nhật ký audit | N | Y |
| P-08 | Xem lịch sử bảo mật của chính mình | Y | Y |
| P-09 | Sửa hoặc xóa lịch sử bảo mật | N | N |
| P-10 | Xem lịch sử bảo mật của người khác | N | N |

## 7. Flows

### F-01 Đăng nhập

1. Người dùng nhập địa chỉ và mật khẩu; địa chỉ được chuẩn hóa (R-01).
2. Tài khoản hoặc nguồn đang bị khóa tạm thì từ chối (R-12, S-04).
3. Xác minh mật khẩu (R-03); sai hoặc địa chỉ không tồn tại thì trả thông báo chung và tăng bộ đếm (R-02, R-12, X-06), tới ngưỡng thì khóa (X-04).
4. Tài khoản không enabled thì từ chối (R-01).
5. Alias không có hub dùng được thì từ chối: hub mang dấu không truy cập được thì hiện thông báo của SPEC-4/R-11 và cảnh báo theo sự cố của hub, không có hub thì hiện "chưa thiết lập đúng, liên hệ admin" và cảnh báo nêu tên alias (R-08).
6. Mở phiên nếu mật khẩu vừa xác minh vẫn là mật khẩu hiện tại (R-21, R-05, S-01); bộ đếm lần sai được đặt lại (R-12, X-07).
7. Có lần đặt lại mật khẩu trong 30 ngày gần nhất mà alias chưa được báo thì hiện thông báo đặt lại, không tắt được; lần đăng nhập bằng mật khẩu do chính alias đặt đánh dấu các lần đó là đã báo (R-14, R-15); phải đổi mật khẩu thì tới màn hình đổi mật khẩu (R-14).
8. Alias vào hộp thư, admin vào khu admin (R-01, R-16); ghi audit (R-19).

### F-02 Tự đổi mật khẩu

1. Người dùng nhập mật khẩu hiện tại, mật khẩu mới và xác nhận; xác nhận không khớp bị bắt trước khi gửi (R-11).
2. Mật khẩu hiện tại sai thì từ chối, phiên còn, bộ đếm tăng (R-11, R-12).
3. Mật khẩu mới vi phạm chính sách hoặc trùng mật khẩu hiện tại thì từ chối và nêu từng luật (R-04, R-11).
4. Lưu mật khẩu mới (R-03, R-18); mọi phiên kết thúc, kể cả phiên hiện tại (R-10, X-03).
5. Trình duyệt về trang đăng nhập với bản dịch tiếng Việt của "Password updated" (R-10); ghi audit (R-19).

### F-03 Admin đặt mật khẩu tạm

1. Admin chọn tài khoản khác và nhập mật khẩu tạm (R-14, R-04).
2. Đặt lại cho chính mình hoặc cho tài khoản không tồn tại bị từ chối (R-14).
3. Mật khẩu cũ hết hiệu lực, mọi phiên của tài khoản kết thúc (R-10, X-03), khóa tạm của tài khoản được gỡ (R-12, X-08); ghi audit và tạo thông báo đặt lại (R-19, R-15).
4. Ở lần đăng nhập sau, người dùng phải đổi mật khẩu trước mọi việc khác (R-14, F-01).

### F-04 Đăng xuất

1. Server thu hồi phiên rồi mới xác nhận (R-09, X-01); token đã hết hạn, đã bị thu hồi hoặc thiếu vẫn nhận thành công (R-06).
2. Client xóa dữ liệu phiên đã lưu và về trang đăng nhập (R-09); ghi audit (R-19).

### F-05 Đổi vai trò

1. Admin chọn tài khoản khác và cấp hoặc thu hồi vai trò admin (R-17).
2. Theo bảng quyết định của R-17: từ chối, yêu cầu xác nhận, hoặc đổi vai trò.
3. Đổi xong thì mọi phiên của tài khoản đích kết thúc (R-10, X-03), các thuộc tính khác giữ nguyên (R-18); ghi audit (R-19).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |
| AC-01 | Alias enabled lưu là "first.last@company-domain" với mật khẩu "Aa1!aaaa", hub enabled | Đăng nhập với " First.Last@company-domain " và "Aa1!aaaa" | Phiên được mở, trang hiện tên hiển thị, người dùng vào Inbox | R-01, P-01, F-01 |
| AC-02 | Admin enabled "admin@inapps.net" | Đăng nhập đúng mật khẩu | Phiên được mở và người dùng vào khu admin, không vào Inbox | R-01, P-01, F-01 |
| AC-03 | Không có tài khoản "nobody@company-domain"; alias "a@company-domain" tồn tại | Đăng nhập "nobody@company-domain" với bất kỳ mật khẩu nào, rồi "a@company-domain" với mật khẩu sai | Hai phản hồi có cùng mã và cùng thông báo; qua 100 lần đo mỗi phía, trung vị thời gian xử lý chênh nhau dưới 50 ms | R-02, F-01 |
| AC-04 | Kho dữ liệu sau khi tạo 3 tài khoản với mật khẩu "Aa1!aaaa", "Bb2@bbbb", "Cc3#cccc" và đổi mật khẩu một lần | Đọc mọi bản ghi tài khoản trong kho | Mỗi bản ghi có một mã băm một chiều có salt, hai tài khoản cùng mật khẩu có mã băm khác nhau, và không chuỗi mật khẩu nào xuất hiện dạng chữ hay giải mã được | R-03 |
| AC-05 | Alias tồn tại | Đăng nhập với mật khẩu sai | Không phiên nào được mở; test này chạy ở mỗi lần phát hành | R-03, F-01 |
| AC-06 | Màn hình đổi mật khẩu | Nhập mật khẩu mới "abc123" | Server từ chối và phản hồi nêu từng luật vi phạm: thiếu độ dài 8, thiếu chữ hoa, thiếu ký tự đặc biệt | R-04, F-02 |
| AC-07 | Mật khẩu mới "Abcdefg1!" (9 ký tự, đủ 4 loại) và "Abcdef1!" (8 ký tự) | Lần lượt đặt làm mật khẩu mới | Cả hai được chấp nhận | R-04 |
| AC-08 | Phiên tạo lúc 08:00:00 với thời gian sống 24 giờ | Request lúc 07:59:59, 08:00:00 và 08:00:01 ngày hôm sau, mỗi lần một phiên mới tạo cùng giờ | Request lúc 07:59:59 thành công; request lúc 08:00:00 và 08:00:01 trả 401 và client về trang đăng nhập | R-05, X-02 |
| AC-10 | Danh sách mọi endpoint backend | Gọi từng endpoint ngoài đăng nhập, đăng xuất và danh sách công khai được review (SSO, sức khỏe, Gmail push) mà không có phiên | Mỗi endpoint trả 401; gọi path "/khong-ton-tai" trả 404 | R-06 |
| AC-11 | Một ticket SSO, một authorization code và một browser-session ID còn hạn, mỗi cái gắn với alias có hub | Dùng từng cái làm phiên khi gọi Inbox | Cả ba nhận 401 | R-07 |
| AC-12 | Alias enabled có đúng mật khẩu; lượt health check tự động (SPEC-4/R-12) lỗi đã đánh dấu hub của alias không truy cập được vì quyền delegation bị thu hồi | Đăng nhập | Đăng nhập bị từ chối, không phiên nào được mở; người dùng thấy "Hộp thư tạm thời không truy cập được, đội vận hành đã được báo. Mã tham chiếu: <ID>", không thấy "chưa thiết lập đúng, liên hệ admin"; hộp thư vận hành nhận cảnh báo sự cố nêu tên hub theo SPEC-4/R-11, không nhận cảnh báo nêu tên alias | R-08, P-01, F-01 |
| AC-13 | Như AC-12 nhưng việc gửi cảnh báo bị làm cho lỗi | Đăng nhập | Người dùng vẫn thấy cùng thông báo; lỗi gửi cảnh báo có trong log | R-08 |
| AC-14 | Alias đang có phiên, sau đó hub của alias bị xóa trực tiếp trên Google và lượt health check tự động kế tiếp lỗi, đánh dấu hub không truy cập được (không retire, vì vậy phiên không bị R-10 kết thúc) | Request tiếp theo tới Inbox, rồi đăng nhập lại | Request trả 401; đăng nhập lại bị từ chối với thông báo của SPEC-4/R-11 có mã tham chiếu; hộp thư vận hành nhận cảnh báo sự cố của hub theo SPEC-4/R-11, không có cảnh báo theo alias; không có hub nào khác được dùng | R-08 |
| AC-15 | Người dùng đang đăng nhập | Đăng xuất, rồi dùng lại token cũ gọi Inbox | Đăng xuất chỉ xác nhận sau khi phiên bị thu hồi; token cũ nhận 401; trình duyệt không còn token, địa chỉ, tên hiển thị hay vai trò | R-09, X-01, P-02, F-04 |
| AC-16 | Alias đăng nhập trên hai trình duyệt A và B | Đổi mật khẩu trên A | Request tiếp theo trên B trả 401; A về trang đăng nhập với bản dịch tiếng Việt của "Password updated"; mật khẩu cũ không còn đăng nhập được | R-10, X-03, F-02 |
| AC-17 | Tài khoản có phiên đang mở | Admin đổi vai trò, đổi hub, rồi tắt tài khoản (mỗi lần với một phiên mới) | Sau mỗi thay đổi, phiên có trước đó trả 401 | R-10, X-03 |
| AC-18 | Người dùng đã đăng nhập | Đổi mật khẩu với mật khẩu hiện tại sai | Bị từ chối, phiên vẫn dùng được | R-11, P-03, F-02 |
| AC-19 | Người dùng đã đăng nhập | Đổi mật khẩu với mật khẩu mới trùng mật khẩu hiện tại | Bị từ chối | R-11, F-02 |
| AC-20 | Form đổi mật khẩu | Nhập xác nhận khác mật khẩu mới | Form báo lỗi và không gửi request nào | R-11 |
| AC-21 | Tài khoản không có lần sai nào | Sai mật khẩu 4 lần trong 15 phút, đăng nhập đúng, rồi sai thêm 4 lần và đăng nhập đúng lần nữa | Cả hai lần đăng nhập đúng đều thành công, chứng tỏ lần đúng thứ nhất đã đặt lại bộ đếm | R-12, X-06, X-07 |
| AC-22 | Tài khoản không có lần sai nào | Sai 5 lần trong 15 phút, rồi đăng nhập đúng mật khẩu ngay | Lần đúng bị từ chối do khóa; một dòng log ghi lần khóa | R-12, X-04 |
| AC-23 | Tài khoản bị khóa lúc 10:00:00 | Đăng nhập đúng lúc 10:14:59, rồi lúc 10:15:00 | Lần thứ nhất bị từ chối 429; lần thứ hai thành công | R-12, X-05 |
| AC-24 | Người dùng đã đăng nhập, không có lần sai nào | Nhập sai mật khẩu hiện tại 5 lần ở màn hình đổi mật khẩu | Lần đăng nhập đúng tiếp theo bị từ chối do khóa | R-12 |
| AC-25 | Cấu hình liên hệ là "it@company-domain" | Mở trang đăng nhập; đổi cấu hình thành "help@company-domain", khởi động lại và mở lại; gọi mọi endpoint không cần phiên | Lần đầu link là "mailto:it@company-domain", lần sau là "mailto:help@company-domain"; không endpoint công khai nào nhận địa chỉ email để đặt lại mật khẩu | R-13 |
| AC-26 | Admin, alias "a@company-domain" có 2 phiên | Admin đặt mật khẩu tạm "Temp1234!" cho alias | Mật khẩu cũ không còn đăng nhập được; cả 2 phiên trả 401 | R-14, R-10, P-04, F-03 |
| AC-27 | Alias có mật khẩu tạm | Đăng nhập bằng mật khẩu tạm rồi gọi Inbox trước khi đổi mật khẩu | Đăng nhập dẫn thẳng tới màn hình đổi mật khẩu; gọi Inbox bị từ chối | R-14, F-01 |
| AC-28 | Admin | Đặt mật khẩu tạm cho chính mình, rồi cho "nobody@company-domain" | Cả hai bị từ chối | R-14, F-03 |
| AC-29 | Alias đăng nhập | Gọi chức năng đặt mật khẩu tạm cho tài khoản khác | Bị từ chối 403 | R-16, P-04 |
| AC-30 | Admin "admin@inapps.net" đặt mật khẩu tạm cho alias lúc 23:50 ngày 31/10/2026 giờ Việt Nam (16:50 UTC) | Alias đăng nhập bằng mật khẩu tạm ngày 03/11/2026 | Alias thấy thông báo "admin@inapps.net đặt lại mật khẩu lúc 23:50 ngày 31/10/2026"; có bản ghi audit của việc đặt lại | R-15, R-19 |
| AC-31 | Admin đăng nhập | Gọi Inbox, mở một thư, liệt kê lịch, liệt kê Drive và mở SSO | Mỗi lần bị từ chối với thông báo login admin không có hộp thư; không nội dung nào được trả | R-16, P-06 |
| AC-32 | Alias đăng nhập | Gọi chức năng liệt kê tài khoản của khu admin, bỏ qua giao diện | Bị từ chối 403 | R-16 |
| AC-33 | Admin A, admin B, alias C đang dùng | A thu hồi vai trò admin của chính A | Bị từ chối | R-17, P-05, F-05 |
| AC-34 | Đúng hai admin A và B | A thu hồi vai trò của B và B thu hồi vai trò của A cùng lúc | Đúng một lần thu hồi thành công, lần kia bị từ chối; còn đúng một admin | R-17, F-05 |
| AC-35 | Admin A, alias C đang dùng có hub H | A cấp vai trò admin cho C, chưa xác nhận | Hiện yêu cầu xác nhận, vai trò của C chưa đổi | R-17, F-05 |
| AC-36 | Như AC-35 | A xác nhận | C thành admin, phiên cũ của C trả 401, C giữ địa chỉ và slot trên hub H | R-17, R-10, R-18, F-05 |
| AC-37 | Alias đăng nhập | Gọi chức năng cấp vai trò admin | Bị từ chối 403 | R-16, P-05 |
| AC-38 | Alias có hub H, vai trò alias, lịch, thư mục file và tài khoản Google liên kết | Lần lượt: đổi mật khẩu, admin đặt lại, tắt rồi bật lại, cấp vai trò admin | Sau mỗi lần, mọi thuộc tính ngoài thuộc tính được đổi giữ nguyên, kể cả hub, lịch, thư mục file và tài khoản Google liên kết | R-18 |
| AC-39 | Hệ thống đang chạy | Đăng nhập đúng, đăng nhập sai, bị khóa, đăng xuất, đổi mật khẩu, admin đặt lại, đổi vai trò | Mỗi việc tạo đúng một bản ghi audit có actor, target, thời điểm, địa chỉ nguồn và kết quả; lần thất bại thứ 5 gây khóa có hai bản ghi, một cho thất bại và một cho khóa (AC-68) | R-19 |
| AC-40 | Bản ghi audit của alias A lúc 23:30 ngày 26/10/2026 và 01:00 ngày 27/10/2026 giờ Việt Nam, và một bản ghi của alias B lúc 10:00 ngày 26/10/2026 | Admin lọc theo alias A và ngày 26/10/2026, rồi gọi sửa và xóa bản ghi 23:30 | Lọc trả đúng một bản ghi (23:30 của A); sửa và xóa bị từ chối | R-19, P-07 |
| AC-41 | Alias đăng nhập | Gọi xem nhật ký audit | Bị từ chối 403 | R-16, P-07 |
| AC-42 | Bản ghi audit tạo lúc 10:00:00 ngày 27/10/2025 và lúc 10:00:00 ngày 28/10/2025 giờ Việt Nam | Xét điều kiện xóa của R-19 lúc 09:59:59 ngày 27/10/2026, rồi lúc 10:00:00 ngày 27/10/2026 | Lúc 09:59:59 cả hai bản ghi còn; lúc 10:00:00 bản ghi 27/10/2025 bị xóa, bản ghi 28/10/2025 còn | R-19, N-02 |
| AC-43 | Alias trong app đang chạy có mật khẩu "Old1234!" với mã băm lấy nguyên từ kho của app đang chạy | Chuyển dữ liệu sang app mới rồi đăng nhập bằng "Old1234!" | Đăng nhập thành công; vai trò, hub và tên hiển thị khớp app đang chạy | R-20 |
| AC-44 | Admin trong app đang chạy | Chuyển dữ liệu sang app mới rồi đăng nhập | Đăng nhập thành công và vào khu admin | R-20 |
| AC-45 | Staging có 180 tài khoản (3 × 60 alias lúc ra mắt) | 180 người dùng đăng nhập đồng thời, lặp trong 10 phút | p95 thời gian phản hồi của đăng nhập ≤ 2 s | N-01 |
| AC-46 | Tài khoản bị khóa, thời gian khóa cấu hình mặc định 15 phút; tài khoản khác bị khóa khi cấu hình là 30 phút | Đăng nhập với từng tài khoản | Phản hồi mã 429 với thông báo "Quá nhiều lần thử, thử lại sau 15 phút", rồi "Quá nhiều lần thử, thử lại sau 30 phút" | R-12, X-04 |
| AC-47 | Tài khoản có lần sai lúc 10:00, 10:05, 10:10 và 10:14 | Sai lần nữa lúc 10:16, rồi đăng nhập đúng lúc 10:16:30 | Không bị khóa vì cửa sổ 10:01–10:16 chỉ có 4 lần sai; đăng nhập đúng thành công | R-12, X-06 |
| AC-48 | Một IP chưa có lần sai nào | Sai mật khẩu 19 lần trên 19 tài khoản khác nhau trong 15 phút, rồi lần thứ 20, rồi thử tài khoản thứ 21 với mật khẩu đúng | 19 lần đầu nhận thất bại chung; sau lần thứ 20 IP bị khóa và lần thử thứ 21 nhận 429 | R-12 |
| AC-49 | Không có tài khoản "ghost@company-domain" | Sai 5 lần trong 15 phút với "ghost@company-domain", rồi thử lần nữa | Lần thử sau nhận 429 giống hệt một tài khoản có thật bị khóa | R-12, R-02 |
| AC-50 | Màn hình đổi mật khẩu | Đặt "Abcdefg1_" rồi "Abcdefg1é" | "Abcdefg1_" được chấp nhận; "Abcdefg1é" bị từ chối vì thiếu ký tự đặc biệt ("é" là chữ cái) | R-04 |
| AC-51 | Một token đã hết hạn, một token đã bị thu hồi, và không có token | Gọi đăng xuất với từng trường hợp | Cả ba trả thành công; client về trang đăng nhập | R-09, R-06 |
| AC-52 | Alias bị tắt, mật khẩu đúng "Aa1!aaaa" | Đăng nhập với "Aa1!aaaa", rồi với mật khẩu sai | Hai phản hồi có cùng mã và cùng thông báo; không phiên nào được mở | R-01, R-02 |
| AC-53 | Admin đặt mật khẩu tạm cho alias lúc 09:30, dùng nó đăng nhập lúc 09:31 và đổi mật khẩu | Alias lấy lại quyền truy cập rồi mở lịch sử bảo mật | Lịch sử hiện lần đặt lại lúc 09:30 và lần đăng nhập lúc 09:31 kèm địa chỉ nguồn | R-15, P-08 |
| AC-54 | Lịch sử bảo mật của một alias | Alias và admin lần lượt gọi sửa và xóa một mục trong lịch sử | Cả hai bị từ chối; mục vẫn còn | R-15, P-09 |
| AC-55 | 3 tài khoản đã tạo và một lần đổi mật khẩu | Đọc mọi phản hồi API, màn hình khu admin, file export tài khoản và toàn bộ log | Không chỗ nào chứa mật khẩu dạng chữ hay mã băm mật khẩu | R-03 |
| AC-56 | Tài khoản bị khóa lúc 10:00:00 | Đăng nhập với mật khẩu sai lúc 10:05 | Nhận 429; khóa vẫn mở lại lúc 10:15:00 | R-12 |
| AC-57 | Màn hình đổi mật khẩu | Đặt "Abcde1!" (7 ký tự, đủ 4 loại) | Bị từ chối vì thiếu độ dài 8 | R-04 |
| AC-58 | Admin | Đặt mật khẩu tạm "temp1234" cho một alias | Bị từ chối, phản hồi nêu thiếu chữ hoa và thiếu ký tự đặc biệt; mật khẩu cũ của alias vẫn dùng được | R-04, R-14, F-03 |
| AC-59 | Alias "a@company-domain" với mật khẩu cũ "Old1234!" | Một lần đăng nhập bằng "Old1234!" đã xác minh xong thì admin đặt mật khẩu tạm, trước khi phiên được tạo | Không có phiên nào được tạo cho lần đăng nhập đó | R-21, R-10 |
| AC-60 | Alias có mật khẩu tạm, vừa đăng nhập bằng nó | Xem lịch sử bảo mật, rồi đăng xuất | Cả hai thành công dù chưa đổi mật khẩu | R-14, R-15, R-16 |
| AC-61 | Mọi hub ở staging bị làm cho không mạo danh được | Alias chưa được gán hub đăng nhập | Hộp thư vận hành vẫn nhận cảnh báo trong 5 phút | R-08 |
| AC-62 | Alias có phiên đang mở trên hub H | Admin xóa alias (SPEC-2/R-08), và với alias khác, retire hub H (SPEC-2/R-21) | Phiên của mỗi alias trả 401 ở request tiếp theo | R-10, X-03 |
| AC-63 | Màn hình đổi mật khẩu | Đặt "Abc def1" (8 ký tự, có dấu cách), rồi "Abcdef1!" nối thêm một ký tự tab | "Abc def1" được chấp nhận; chuỗi có tab bị từ chối vì chứa ký tự điều khiển | R-04 |
| AC-64 | Màn hình đổi mật khẩu | Đặt "Êbcdef1!" (chữ hoa duy nhất là "Ê"), rồi "ĐÊFGHI1!" và "đABCDE1!" (chữ thường duy nhất là "đ") | "Êbcdef1!" và "đABCDE1!" được chấp nhận; "ĐÊFGHI1!" bị từ chối vì thiếu chữ thường | R-04 |
| AC-65 | Màn hình đổi mật khẩu | Đặt "Aa1!" nối 124 chữ "a" (128 ký tự), rồi "Aa1!" nối 125 chữ "a" (129 ký tự) | Chuỗi 128 ký tự được chấp nhận; chuỗi 129 ký tự bị từ chối vì vượt độ dài 128 | R-04 |
| AC-66 | Phiên hết hạn lúc 08:00:00 | Kiểm kho dữ liệu lúc 08:00:00 ngày hôm sau | Bản ghi phiên không còn trong kho | R-05 |
| AC-67 | Tài khoản không có lần thất bại nào | Sai mật khẩu lúc 10:00:00, 10:01, 10:02, 10:03, rồi sai lúc 10:15:00 và đăng nhập đúng lúc 10:15:01 | Lần sai lúc 10:15:00 nhận thất bại chung, không khóa vì lần 10:00:00 cách đúng 15 phút đã ra khỏi cửa sổ; đăng nhập đúng thành công | R-12, X-06 |
| AC-68 | Tài khoản không có lần thất bại nào | Sai mật khẩu 5 lần trong 15 phút, rồi thử lần thứ 6 | Lần thứ 5 nhận thất bại chung, không phải 429, và tạo hai bản ghi audit (thất bại và khóa); lần thứ 6 nhận 429 và tạo một bản ghi audit | R-12, R-19, X-04 |
| AC-69 | Alias bị tắt, mật khẩu đúng "Aa1!aaaa" | Đăng nhập với "Aa1!aaaa" 5 lần trong 15 phút, rồi lần thứ 6 | 5 lần đầu nhận thất bại chung; lần thứ 6 nhận 429 | R-12, R-01, X-04 |
| AC-70 | Alias "a@company-domain" và một IP chưa có lần thất bại nào | Từ IP đó gửi 20 lần với địa chỉ "a@company-domain" và mật khẩu rỗng trong 15 phút, rồi lần thứ 21 từ IP đó, rồi đăng nhập đúng cho "a@company-domain" từ IP khác | 20 lần đầu nhận thất bại chung; lần thứ 21 nhận 429; lần đăng nhập từ IP khác thành công vì bộ đếm tài khoản không tăng | R-12 |
| AC-71 | Một IP chưa có lần thất bại nào | Từ IP đó sai mật khẩu trên 19 tài khoản khác nhau, đăng nhập đúng tài khoản thứ 20, sai thêm một lần trên tài khoản thứ 21, rồi thử lần nữa, tất cả trong 15 phút | Đăng nhập đúng thành công; lần sai sau đó (lần thứ 20 của IP) nhận thất bại chung; lần thử cuối nhận 429 vì đăng nhập thành công không xóa bộ đếm IP | R-12 |
| AC-72 | Tài khoản bị khóa lúc 10:00:00 | Admin đặt mật khẩu tạm lúc 10:05, rồi người dùng đăng nhập bằng mật khẩu tạm lúc 10:06 | Đăng nhập thành công và dẫn tới màn hình đổi mật khẩu | R-12, R-14, X-08 |
| AC-73 | Người dùng đã đăng nhập, không có lần thất bại nào | Nhập sai mật khẩu hiện tại 5 lần ở màn hình đổi mật khẩu, rồi đổi mật khẩu lần thứ 6, rồi gọi Inbox | Lần đổi thứ 6 nhận 429; gọi Inbox thành công vì phiên vẫn mở | R-12 |
| AC-74 | Không có tài khoản "ghost@company-domain" | Đăng nhập với " Ghost@Company-Domain " và mật khẩu bất kỳ | Bản ghi audit có target là "ghost@company-domain" | R-12, R-19 |
| AC-75 | IP 203.0.113.10 khai trong cấu hình là IP văn phòng | Từ IP đó sai mật khẩu trên 100 tài khoản khác nhau trong 15 phút, mỗi lần kiểm phản hồi, rồi thử lần thứ 101 | Lần thứ 21 tới lần thứ 100 nhận thất bại chung, không phải 429; lần thứ 101 nhận 429 | R-12 |
| AC-76 | Client 198.51.100.7 và 198.51.100.8 đi qua cùng proxy tin cậy của hạ tầng | Từ 198.51.100.7 sai mật khẩu trên 20 tài khoản trong 15 phút, rồi mỗi client thử thêm một lần | Lần thử của 198.51.100.7 nhận 429; lần thử của 198.51.100.8 không nhận 429 | R-12 |
| AC-77 | Các client IPv6 2001:db8:1:1::1, 2001:db8:1:1::2 và 2001:db8:1:2::1 | Mỗi client trong hai client đầu sai mật khẩu 10 lần trên các tài khoản khác nhau trong 15 phút, rồi 2001:db8:1:1::3 và 2001:db8:1:2::1 mỗi client thử một lần | 2001:db8:1:1::3 nhận 429 vì cùng dải /64; 2001:db8:1:2::1 không nhận 429 | R-12 |
| AC-78 | Alias enabled chưa được gán hub | Alias đăng nhập đúng mật khẩu 3 lần lúc 10:00, 10:20 và 10:40 | Cả 3 lần người dùng thấy "chưa thiết lập đúng, liên hệ admin"; hộp thư vận hành nhận đúng một email cảnh báo nêu tên alias đó | R-08 |
| AC-79 | Trang đăng nhập, màn hình đổi mật khẩu và thông báo từ chối của R-08 | Mở từng màn hình và đổi mật khẩu thành công | Không màn hình nào hiện "Password updated", "Forgot password? Contact your admin" hay "not set up correctly, contact your admin"; mỗi chuỗi hiện bằng tiếng Việt | R-10, R-13 |
| AC-80 | Một alias bị tắt và một alias setup incomplete | Admin đặt mật khẩu tạm "Temp1234!" cho từng alias | Cả hai lần được chấp nhận | R-14, P-04 |
| AC-81 | Admin A đặt mật khẩu tạm cho alias lúc 09:00, admin B đặt lại lúc 09:10 | Alias đăng nhập bằng mật khẩu của B lúc 09:20 | Thông báo liệt kê cả lần của A lúc 09:00 và lần của B lúc 09:10; mật khẩu của A không đăng nhập được | R-14, R-15 |
| AC-82 | Admin A và admin B | A và B cùng lúc đặt mật khẩu tạm khác nhau cho một alias | Chỉ mật khẩu của lần ghi sau đăng nhập được; thông báo và lịch sử bảo mật liệt kê cả lần đặt lại của A và của B | R-14, R-15 |
| AC-83 | Alias có mật khẩu tạm, vừa đăng nhập bằng nó | Gọi Inbox, và với một alias khác đã đổi mật khẩu, gọi liệt kê tài khoản của khu admin | Cả hai bị từ chối với mã 403 | R-14, R-16 |
| AC-84 | Alias có mục lịch sử bảo mật và bản ghi audit tạo ngày 27/10/2025 giờ Việt Nam | Kiểm lúc 28/10/2026, rồi xóa tài khoản và kiểm lại | Lúc 28/10/2026 bản ghi audit đã bị xóa còn mục lịch sử bảo mật còn; sau khi xóa tài khoản, lịch sử bảo mật của tài khoản đó không còn | R-15, R-19 |
| AC-85 | Admin A, admin B và một admin C khác | A cấp vai trò admin cho B, rồi thu hồi vai trò admin của alias D không phải admin | Cả hai trả thành công; vai trò của B và D không đổi; phiên đang mở của B và D vẫn dùng được | R-17, F-05 |
| AC-86 | Admin A, admin B là login chỉ admin không có hub, và admin C | A thu hồi vai trò của B, rồi cấp vai trò cho "nobody@company-domain" | Cả hai bị từ chối; B vẫn là admin | R-17, F-05 |
| AC-87 | Admin A, alias C có hub H | A gọi chức năng cấp vai trò admin cho C mà không gửi xác nhận, bỏ qua giao diện | Server trả yêu cầu xác nhận; vai trò của C chưa đổi | R-17 |
| AC-88 | Admin A, alias C có lịch sử bảo mật | A gọi xem lịch sử bảo mật của C | Bị từ chối với mã 403; A chỉ thấy các việc của C trong nhật ký audit | R-17, P-10 |
| AC-89 | App đang chạy có alias bị tắt, một alias có cờ phải đổi mật khẩu, một phiên đang mở, và mã băm bcrypt cost 10 của alias E | Chuyển dữ liệu sang app mới, gọi Inbox bằng phiên cũ, rồi E đăng nhập đúng | Alias bị tắt vẫn bị tắt; alias có cờ vẫn phải đổi mật khẩu; phiên cũ trả 401; mã băm của E trước lần đăng nhập vẫn là bcrypt cost 10, sau lần đăng nhập thành công là mã băm bằng thuật toán hiện tại | R-20, R-03 |
| AC-90 | App đang chạy có "A@company-domain" và "a@company-domain", một tài khoản tên hiển thị rỗng và một tài khoản tên hiển thị 101 ký tự | Chạy bước chuẩn bị chuyển dữ liệu | Danh sách cho admin xử lý liệt kê đúng 4 bản ghi đó trước khi chuyển; các địa chỉ khác được lưu chữ thường | R-20 |
| AC-91 | Alias trong app đang chạy có lần đăng nhập trước ngày chuyển | Chuyển dữ liệu, rồi alias mở lịch sử bảo mật | Lịch sử không có mục nào trước ngày chuyển | R-20, R-15 |
| AC-92 | Bản ghi audit tạo lúc 10:00:00 ngày 29/02/2028 giờ Việt Nam | Xét điều kiện xóa của R-19 lúc 10:00:00 ngày 27/02/2029, lúc 09:59:59 ngày 28/02/2029, rồi lúc 10:00:00 ngày 28/02/2029 | Hai lần đầu bản ghi còn; lúc 10:00:00 ngày 28/02/2029 bản ghi bị xóa (cùng giờ, SPEC-4/T-10) | R-19 |
| AC-94 | Alias X và Y cùng hub H, mỗi alias đang có phiên; lượt health check tự động lúc 09:55 đánh dấu H không truy cập được vì mạo danh H thất bại | X và Y mỗi alias gửi 3 request lúc 10:00, 10:20 và 10:40 | Cả 6 request trả 401; tới 10:40 hộp thư vận hành nhận đúng một cảnh báo bắt đầu sự cố nêu tên hub H (SPEC-4/R-11) và không email cảnh báo nào nêu tên X hay Y | R-08 |
| AC-95 | Admin A đặt mật khẩu tạm cho alias lúc 09:00 ngày 02/11/2026, A đăng nhập vào alias bằng mật khẩu đó lúc 09:01; admin B đặt mật khẩu tạm lúc 10:00 | Alias đăng nhập bằng mật khẩu của B lúc 10:30 | Thông báo liệt kê cả lần của A lúc 09:00 và lần của B lúc 10:00; lịch sử bảo mật có hai lần đặt lại và lần đăng nhập lúc 09:01 | R-14, R-15, F-01 |
| AC-96 | Admin A đặt mật khẩu tạm cho alias lúc 09:00 ngày 01/10/2026 và alias đã đổi mật khẩu, chưa đăng nhập bằng mật khẩu tự đặt lần nào sau đó | Alias đăng nhập bằng mật khẩu tự đặt lúc 08:59 ngày 31/10/2026 (30 ngày trừ 1 phút sau lần đặt lại); ở một lần chạy khác với cùng dữ liệu, alias đăng nhập lần đầu lúc 09:01 ngày 31/10/2026 (30 ngày cộng 1 phút) | Lúc 08:59 hiện thông báo nêu lần đặt lại lúc 09:00 ngày 01/10/2026; lúc 09:01 không hiện thông báo; lịch sử bảo mật vẫn có lần đặt lại đó | R-14, R-15 |
| AC-97 | Admin đặt mật khẩu tạm cho alias lúc 09:00, alias đăng nhập lúc 09:05 và đổi mật khẩu | Alias tìm cách đóng thông báo (giao diện, và gọi API bỏ qua giao diện), rồi đăng xuất và đăng nhập lại lúc 11:00 | Giao diện không có thao tác đóng; gọi đóng thông báo qua API trả 404 vì không có endpoint đó (R-06); lần đăng nhập lúc 11:00 là lần đầu bằng mật khẩu alias tự đặt nên vẫn hiện thông báo nêu lần đặt lại lúc 09:00 | R-14, R-15, R-06 |
| AC-113 | Admin đặt mật khẩu tạm cho alias lúc 09:00 ngày 06/11/2026, alias đăng nhập bằng mật khẩu tạm lúc 09:05 và đổi mật khẩu | Alias đăng xuất, đăng nhập bằng mật khẩu mới lúc 10:00, rồi đăng xuất và đăng nhập lại lúc 11:00 | Lúc 09:05 và lúc 10:00 hiện thông báo nêu lần đặt lại lúc 09:00; lúc 11:00 không hiện thông báo; lịch sử bảo mật vẫn có lần đặt lại đó | R-14, R-15 |
| AC-114 | Admin A đặt mật khẩu tạm cho alias lúc 09:00 và A đăng nhập bằng mật khẩu tạm lúc 09:01, rồi đăng nhập lại lúc 09:30 | Alias đăng nhập bằng mật khẩu tạm đó lúc 10:00 và đổi mật khẩu, rồi đăng xuất và đăng nhập bằng mật khẩu mới lúc 10:30 | Các lần 09:01, 09:30, 10:00 và 10:30 đều hiện thông báo nêu lần đặt lại lúc 09:00 (đăng nhập bằng mật khẩu tạm không làm thông báo thành đã báo; lần 10:30 là lần đầu bằng mật khẩu alias tự đặt) | R-14, R-15 |
| AC-115 | Admin đặt mật khẩu tạm lúc 09:00 ngày 06/11/2026; alias đăng nhập bằng mật khẩu tạm, đổi mật khẩu và đã đăng nhập bằng mật khẩu mới lúc 10:00 (lần 09:00 đã báo); admin đặt mật khẩu tạm lần nữa lúc 12:00, alias đổi mật khẩu | Alias đăng nhập bằng mật khẩu tự đặt lúc 13:00, rồi lúc 14:00 | Lúc 13:00 thông báo chỉ nêu lần đặt lại lúc 12:00, không nêu lần 09:00; lúc 14:00 không hiện thông báo; lịch sử bảo mật có cả hai lần đặt lại | R-14, R-15 |
| AC-98 | Hub H của alias mang dấu không truy cập được do lượt health check tự động lỗi; quyền delegation đã được sửa | Lượt health check tự động kế tiếp đạt với H, rồi alias đăng nhập đúng mật khẩu | Dấu của H được gỡ; đăng nhập mở phiên | R-08, T-07 |
| AC-99 | Hub H mang dấu không truy cập được; delegation đã được sửa | Admin chạy health check delegation (SPEC-2/R-16) đạt với H trước lượt kiểm tự động kế tiếp, rồi alias đăng nhập; với hub K chưa mang dấu nhưng delegation hỏng, admin chạy tay lỗi với K rồi alias của K đăng nhập | Dấu của H được gỡ, alias của H được mở phiên; K mang dấu, alias của K bị từ chối với thông báo của SPEC-4/R-11 có mã tham chiếu | R-08, T-07 |
| AC-100 | Alias có hub H; lượt health check tự động đạt với H lúc 10:00; H bị xóa trực tiếp trên Google lúc 10:01 | Alias đăng nhập lúc 10:02; lượt kiểm tự động kế tiếp chạy không muộn hơn 10:15 và lỗi với H; alias gửi request sau lượt kiểm đó | Đăng nhập lúc 10:02 mở phiên vì H chưa mang dấu; lượt kiểm lỗi vì H không tồn tại đặt dấu ngay ở lượt đó; request sau lượt kiểm lỗi trả 401 và hộp thư vận hành nhận cảnh báo sự cố của hub H theo SPEC-4/R-11 | R-08, T-07 |
| AC-101 | Hub H chưa mang dấu; mạo danh H và đọc Gmail đạt | Lượt health check tự động gặp lỗi liệt kê lịch và lỗi liệt kê Drive với H, rồi alias của H đăng nhập đúng mật khẩu | H không mang dấu; đăng nhập mở phiên | R-08, T-07 |
| AC-102 | Hub H chưa mang dấu; mạo danh H đạt | Lượt kiểm tự động lúc 10:00 gặp lỗi Gmail API với H, alias đăng nhập lúc 10:05, lượt 10:15 đạt, alias đăng nhập lúc 10:20 | H không mang dấu ở lúc nào; cả hai lần đăng nhập mở phiên | R-08, T-07 |
| AC-103 | Hub H chưa mang dấu; mạo danh H đạt | Lượt kiểm tự động lúc 10:00 và lượt kế tiếp lúc 10:15 đều gặp lỗi Gmail API với H; alias đăng nhập lúc 10:05 và lúc 10:16 | Đăng nhập lúc 10:05 mở phiên; sau lượt 10:15 H mang dấu và đăng nhập lúc 10:16 bị từ chối với thông báo của SPEC-4/R-11 có mã tham chiếu | R-08, T-07 |
| AC-106 | Hub H mang dấu không truy cập được; mạo danh H và Gmail API đã đạt trở lại nhưng liệt kê lịch và Drive của H vẫn lỗi | Lượt health check tự động kế tiếp chạy, rồi alias của H đăng nhập đúng mật khẩu | Lượt kiểm tính là đạt; dấu của H được gỡ; đăng nhập mở phiên | R-08, T-07 |
| AC-107 | Hub H chưa mang dấu; mạo danh H đạt | Lượt health check tự động lúc 10:00 gặp lỗi Gmail API với H, admin chạy tay health check delegation (SPEC-2/R-16) lúc 10:05 cũng gặp lỗi Gmail API, rồi alias của H đăng nhập lúc 10:06 | Sau lượt chạy tay lúc 10:05 H mang dấu vì hai lượt liên tiếp lỗi Gmail API; đăng nhập lúc 10:06 bị từ chối với thông báo của SPEC-4/R-11 có mã tham chiếu | R-08, T-07 |
| AC-108 | Hub H mang dấu không truy cập được; mạo danh H và Gmail API đã đạt trở lại nhưng liệt kê Drive của H vẫn lỗi | Admin chạy tay health check delegation (SPEC-2/R-16) với H, rồi alias của H đăng nhập | Lượt chạy tay tính là đạt; dấu của H được gỡ; đăng nhập mở phiên | R-08, T-07 |
| AC-110 | Không có phiên nào | Gọi endpoint sức khỏe không kèm phiên | Trả 200 với thân chỉ gồm đúng hai trường, trạng thái (ví dụ "ok") và version; không trường nào khác, không tên alias, hub, địa chỉ email hay cấu hình | R-06 |
| AC-111 | Endpoint nhận thông báo Gmail push; không có phiên | Gọi lần lượt với token OIDC hợp lệ của Pub/Sub, với token OIDC sai (chữ ký hoặc audience không khớp), và không kèm token | Request mang token hợp lệ được nhận; request mang token sai và request không kèm token đều trả 401 và không xử lý nội dung | R-06 |
| AC-112 | Danh sách công khai được review có đúng các endpoint SSO, sức khỏe và Gmail push; thêm một endpoint mới chưa đưa vào danh sách | Gọi endpoint mới không có phiên | Trả 401 vì được bảo vệ mặc định; chỉ endpoint nằm trong danh sách mới không cần phiên | R-06 |
| AC-109 | Alias A đang có phiên; sau đó liên kết hub của A bị mất trong kho dữ liệu (alias không có hub) | A gửi request lúc 10:00, 10:20 và 10:40, rồi lúc 11:05 | Mọi request trả 401, không hub nào khác được dùng; hộp thư vận hành nhận đúng một cảnh báo toàn vẹn dữ liệu nêu tên A cho các request từ 10:00 tới 10:40 và một cảnh báo nữa cho request lúc 11:05, tức tối đa một email mỗi giờ cho A | R-08 |

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Thời gian phản hồi | p95 của đăng nhập | ≤ 2 s | SRC-1#L333 |
| N-02 | Lưu giữ audit | thời gian giữ bản ghi audit | ≥ 1 năm | SRC-1#L327 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |
| ASM-01 | Mọi mã băm mật khẩu trong kho của app đang chạy đều xác minh được trong app mới; mã hiện tại của repo cũ băm bằng bcrypt cost 12 (lambda/auth.js:3), nhưng điều đó chưa chứng minh mọi bản ghi đã lưu đều như vậy | Dev, trong spike, trước khi viết DSN |

## 11. Out of scope

- Tạo, tắt, xóa alias, quản lý hub và cấp phát trên Google: SPEC-2 (BRIEF-1/C-04 tới BRIEF-1/C-11).
- Khôi phục mật khẩu qua email (BRIEF-1/NG-04).
- Đăng nhập SSO vào Google cho danh tính alias: SPEC của module Google SSO & Identity (BRIEF-1/C-69).

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-10-27 | Claude | Outline đầu tiên từ BRIEF-1 và SRC-1 |
| 0.2.0 | 2026-10-27 | Claude | Detail: máy trạng thái đầy đủ, bảng quyết định R-01 và R-17, 62 acceptance criteria; câu trả lời của owner trong SRC-7; thêm lịch sử bảo mật (R-15, DF-14, P-08, P-09); xử lý review specs/review/SPEC-1-0.2.0.md: thêm R-21, ASM-01, sửa R-03, R-06, R-08, R-12, R-14, R-15, R-19, R-20; câu trả lời của owner trong SRC-8: sửa R-02, R-04, R-05, R-08, R-10, R-12 tới R-17, R-19, R-20, thêm X-08, P-10, AC-63 tới AC-93 |
| 0.2.1 | 2026-10-27 | Claude | Câu trả lời của owner trong SRC-10 (Q1, Q2): R-08 và T-07 nêu tình huống mất hub dùng được do health check, viết lại tiền đề AC-12, AC-14; thông báo đặt lại 30 ngày không tắt được trong R-14, R-15, F-01, thêm AC-95 tới AC-97, sửa AC-53; phát hiện không chặn của review 0.2.0: thêm khóa nguồn và input rỗng vào bảng R-01, thông báo khóa theo thời gian cấu hình (R-12, AC-46), làm rõ AC-39, bỏ AC-09 (trùng AC-66) và AC-93 (trùng AC-08) |
| 0.2.1 | 2026-10-27 | Claude | Câu trả lời của owner trong SRC-11 (Q1, Q2): định nghĩa dấu health check trong T-07, R-08 (lượt kiểm tự động SPEC-4/R-12 ít nhất mỗi 15 phút hoặc lượt chạy tay SPEC-2/R-16 lỗi thì đặt dấu, lượt kế tiếp đạt thì gỡ), sửa AC-12, AC-14, thêm AC-98 tới AC-100; R-14 và AC-82: mọi lần đặt lại được ghi đều có trong thông báo, mật khẩu có hiệu lực là của lần ghi sau; phát hiện không chặn của review 0.2.1: tiền đề AC-94 theo dấu health check, AC-97 nêu mã 404 theo R-06 |
| 0.2.1 | 2026-10-27 | Claude | Câu trả lời của owner trong SRC-12 (Q5, Q6, Q10, SRC-12#L43): R-08 và bảng R-01 tách hub mang dấu (thông báo của SPEC-4/R-11, cảnh báo theo sự cố hub) khỏi alias không có hub ("chưa thiết lập đúng", cảnh báo theo alias), bỏ cảnh báo toàn vẹn dữ liệu theo alias; T-07, R-08 chỉ đặt dấu khi mạo danh thất bại, hub không tồn tại hoặc lỗi Gmail API ở 2 lượt liên tiếp; thêm vai trò Operator (T-02, DF-03, R-16, R-22, cột BRIEF-1/A-05, P-11) với CLARIFY về ai cấp vai trò; sửa AC-12, AC-14, AC-61, AC-78, AC-94, AC-99, AC-100, thêm AC-101 tới AC-105 |
| 0.2.1 | 2026-10-27 | Claude | Câu trả lời của owner trong SRC-13 (Q1, Q2, Q3, SRC-13#L46): bỏ vai trò Operator thêm ở vòng SRC-12 (T-02, DF-03, R-16, R-22, cột BRIEF-1/A-05, P-11, AC-104, AC-105) cùng hai CLARIFY liên quan; operator là người vận hành hạ tầng dùng lệnh một bước bằng tài khoản cá nhân có xác thực nhiều lớp (SRC-1#L325, SRC-1#L362); R-08: lượt kiểm đạt khi mạo danh và Gmail API cùng đạt, lỗi Calendar hay Drive không ảnh hưởng dấu, lượt chạy tay theo cùng điều kiện và cùng tính vào 2 lượt liên tiếp, thêm AC-106 tới AC-108; khôi phục theo SRC-1#L319 cảnh báo toàn vẹn dữ liệu nêu tên alias cho phiên alias không có hub, gộp tối đa một email mỗi giờ mỗi alias, thêm AC-109 |
| 0.2.2 | 2026-10-27 | Claude | Câu trả lời của owner trong SRC-18 (Q1, SRC-18#L19, SRC-18#L27): R-06 thêm vào danh sách công khai được review endpoint sức khỏe (chỉ trạng thái và version) và endpoint Gmail push (chỉ token OIDC hợp lệ của Pub/Sub, sai token 401), theo SRC-1#L316; sửa AC-10, thêm AC-110 tới AC-112 |
| 0.2.2 | 2026-10-27 | Claude | Áp SRC-21 Q3 (SRC-21#L21, SRC-21#L24): R-19 bỏ chữ "tròn 1 năm, tức cùng ngày năm sau", chỉ còn một nghĩa của SPEC-4/T-10: xóa khi tới đúng cùng ngày và cùng giờ năm sau theo múi giờ công ty, 29/2 thành 28/2 cùng giờ (SRC-8#L22); AC-42 và AC-92 thêm giờ và biên 09:59:59 so với 10:00:00 |
| 0.2.0 | 2026-10-27 | HoaNguyen | Approved revision of 0.1.0 (minor): detail: acceptance criteria and decision tables; detailed: depth full |
| 0.2.1 | 2026-10-27 | HoaNguyen | Approved revision of 0.2.0 (patch): Phát hiện chặn của review 0.2.0 và 0.2.1: tình huống mất hub và dấu health check của R-08, dấu vết đặt lại mật khẩu R-14/R-15 (SRC-10, SRC-11); review skipped: Các phát hiện còn lại là đường lỗi, đồng thời và biên; chuyển sang DSN hoặc revision sau, xem docs/phat-hien-chuyen-sang-dsn.md |
| 0.2.2 | 2026-10-28 | HoaNguyen | Approved revision of 0.2.1 (patch): R-06: thêm endpoint sức khỏe và endpoint Gmail push vào danh sách công khai được review (SRC-18 Q1); R-19: một nghĩa duy nhất của một năm theo SPEC-4/T-10, cùng ngày và cùng giờ (SRC-21 Q3); review skipped: Các thay đổi cuối theo câu trả lời owner (SRC-18..SRC-21), đã qua review độc lập ở các vòng trước; phát hiện còn lại ghi ở docs/phat-hien-chuyen-sang-dsn.md |
| 1.0.0 | 2026-11-06 | HoaNguyen | Approved revision of 0.2.2 (major): R-15: thông báo đặt lại chỉ hiện 1 lần mỗi lần đặt lại (SRC-59) |
| 1.0.1 | 2026-11-30 | HoaNguyen | Approved revision of 1.0.0 (patch): repin BRIEF-1 1.1.0 (K-31 thêm chữ ký, SRC-144); nội dung không đổi; review skipped: SPEC-1, SPEC-4 chỉ repin BRIEF-1; SPEC-2 0.8.0 phần SRC-85 chấp nhận chưa review |
