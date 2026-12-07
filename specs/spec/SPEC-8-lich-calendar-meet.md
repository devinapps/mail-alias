---
id: SPEC-8
title: Lịch (Calendar & Meet)
version: 2.7.0
status: approved
owner: HoaNguyen
flow: project
depth: full
risk: high
review:
parent: [BRIEF-1@1.1.0]
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-07
approved_hash: sha256:8ac348e66d4225b105bea57b
---

# SPEC-8: Lịch (Calendar & Meet)

<!-- Skyline SPEC (project flow, outline): the trunk. Scope, glossary, key data, states and main transitions, rules with their conditions, permissions, main flows and stated NFR, every row with its Source: enough to agree scope and estimate. Acceptance criteria, decision tables, exact guards and boundaries come with skyline:detail (depth: full), required before design or planning. One row, one fact. Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). Each unknown becomes a CLARIFY marker; never guess. -->

## 1. Scope

Hiện thực BRIEF-1/C-23, BRIEF-1/C-24, BRIEF-1/C-25, BRIEF-1/C-26, BRIEF-1/C-27, BRIEF-1/C-28, BRIEF-1/C-29, BRIEF-1/C-30, BRIEF-1/C-32, BRIEF-1/C-33, và áp các ràng buộc BRIEF-1/K-09, BRIEF-1/K-11, BRIEF-1/K-12, BRIEF-1/K-13, BRIEF-1/K-14. BRIEF-1/C-31 (địa chỉ alias là Google Group) đã được SPEC-2/R-05 phủ; SPEC này chỉ dựa vào nó.

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | Lịch alias | Lịch riêng của một alias trên hub của nó; không bao giờ là lịch riêng của hộp thư hub | SRC-1#L148 |
| T-02 | Địa chỉ nội bộ của lịch | Địa chỉ Google gán cho lịch alias, khác địa chỉ hub và địa chỉ alias | SRC-1#L409, SRC-1#L411 |
| T-03 | Sự kiện | Cuộc họp trên lịch alias, do alias tổ chức hoặc nhận qua lời mời | SRC-1#L152, SRC-1#L159 |
| T-04 | Người tổ chức | Alias đã tạo sự kiện, hoặc người gửi lời mời với sự kiện nhận được | SRC-1#L43, SRC-1#L410 |
| T-05 | Lời mời | Thư mang dữ liệu lịch (iCalendar) gửi tới alias: lời mời mới, bản sửa, phản hồi của khách hay lệnh hủy | SRC-1#L159, SRC-1#L162 |
| T-06 | Đồng bộ lời mời | Một lượt tìm lời mời của alias trong hộp thư hub và áp vào lịch alias | SRC-1#L159, SRC-1#L161 |
| T-07 | RSVP | Câu trả lời Yes, Maybe hoặc No của alias cho một lời mời | SRC-1#L164 |
| T-08 | Múi giờ công ty | Một múi giờ IANA cấu hình được, dùng để lưu và hiển thị mọi thời gian | SRC-1#L165 |
| T-09 | Kết quả một phần | Thay đổi sự kiện hay RSVP đã lưu nhưng thư gửi đi bị lỗi | SRC-1#L158 |
| T-10 | Link Meet | Link https://meet.google.com dựng lại từ mã cuộc họp | SRC-1#L170, SRC-1#L275 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | AliasCalendar.alias | alias sở hữu | có | mỗi alias đúng một lịch (R-01) | SRC-1#L148 |
| DF-02 | AliasCalendar.time_zone | tên múi giờ IANA | có | múi giờ công ty (R-14) | SRC-1#L165 |
| DF-03 | Event.title | văn bản | có | R-05 | SRC-1#L152 |
| DF-04 | Event.start, Event.end | thời điểm, hoặc ngày khi cả ngày | có | end không trước start (R-05) | SRC-1#L152 |
| DF-05 | Event.all_day | boolean | có | | SRC-1#L152 |
| DF-06 | Event.location, Event.description | văn bản | không | hiển thị dạng văn bản thuần (R-16) | SRC-1#L152, SRC-1#L274 |
| DF-07 | Event.organizer | địa chỉ | có | R-03 | SRC-1#L152, SRC-1#L410 |
| DF-08 | Event.guest_list | danh sách địa chỉ đúng như nhập, app tự giữ | không | R-07 | SRC-1#L155, SRC-1#L410 |
| DF-09 | Event.uid | id duy nhất của lời mời | có | nhập lại cùng uid thì cập nhật, không nhân bản (R-10) | SRC-1#L409 |
| DF-10 | Event.recurrence | quy tắc lặp: ngày, tuần, tháng; kết thúc theo ngày hoặc số lần | không | R-13 | SRC-1#L168, SRC-1#L169 |
| DF-11 | Event.meet_code | mã cuộc họp Meet | không | R-17 | SRC-1#L170, SRC-1#L275 |
| DF-12 | Event.from_spam | boolean | có | lời mời tìm thấy trong Spam được đánh dấu cho người dùng (R-09) | SRC-1#L273 |
| DF-13 | AppliedInvitation | alias, thư lời mời, kết quả (đã áp, lỗi tạm, bỏ hẳn) | có | ghi riêng theo alias (R-10, R-11) | SRC-1#L160, SRC-1#L339 |
| DF-14 | Attendee.response | Yes, Maybe, No, chưa trả lời | có | R-12 | SRC-1#L164 |
| DF-15 | Event.attachments | danh sách tệp người tổ chức gắn vào sự kiện: tên, loại tệp, link mở của Google | không | R-27 | SRC-87#L22, SRC-88#L18, SRC-88#L21 |

## 4. States

| Code | Machine | State | Kind |
| --- | --- | --- | --- |
| S-01 | Sự kiện | active | initial |
| S-02 | Sự kiện | cancelled | terminal |
| S-03 | Lời mời theo alias | chưa áp | initial |
| S-04 | Lời mời theo alias | đã áp | terminal |
| S-05 | Lời mời theo alias | lỗi tạm | normal |
| S-06 | Lời mời theo alias | bỏ hẳn | terminal |

| Code | From | Event | Guard | To | Rules |
| --- | --- | --- | --- | --- | --- |
| X-01 | S-01 | người tổ chức hủy | R-03 | S-02 | R-06 |
| X-02 | S-01 | nhận lệnh hủy từ người tổ chức | | S-02 | R-08 |
| X-03 | S-03 | đồng bộ áp thành công | | S-04 | R-08, R-10 |
| X-04 | S-03 | đồng bộ gặp lỗi tạm | | S-05 | R-11 |
| X-05 | S-05 | đồng bộ sau áp thành công | | S-04 | R-11 |
| X-06 | S-03 | lời mời không bao giờ áp được | | S-06 | R-11 |
| X-07 | S-05 | lời mời không bao giờ áp được | | S-06 | R-11 |
| X-08 | S-01 | người tổ chức sửa | R-03 | S-01 | R-06, R-07 |
| X-09 | S-01 | nhận bản sửa từ người tổ chức | | S-01 | R-08 |

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Mỗi alias có đúng một lịch alias trên hub của nó, tạo lúc cấp phát alias (SPEC-2/R-04); lần đầu alias mở Calendar mà chưa có lịch, hoặc lịch đã bị xóa thẳng trong tài khoản hub, thì app tạo bù đúng một lịch và gắn vào alias mà không đổi thiết lập nào khác của alias; lần sau dùng lại lịch đó; app không bao giờ đọc hay ghi lịch riêng của hộp thư hub | SRC-1#L148, SRC-48#L20 |
| R-02 | Chỉ alias đã đăng nhập dùng được chức năng lịch; admin bị từ chối; server tự chọn lịch theo alias đăng nhập, không theo bất cứ gì trình duyệt gửi; đối tượng không thuộc alias trả 404 như không tồn tại | SRC-1#L271, SRC-1#L318 |
| R-03 | Chỉ alias tổ chức sự kiện được sửa, hủy hay đổi link Meet của nó; sửa chỉ đổi tiêu đề, thời gian, khách, địa điểm, mô tả, link Meet, tệp đính kèm (R-29) | SRC-1#L272, SRC-102#L19 |
| R-04 | Khách thấy alias là người tổ chức, người gửi và địa chỉ trả lời, không bao giờ thấy hộp thư hub | SRC-1#L43, SRC-1#L157 |
| R-05 | Lưu sự kiện bị từ chối kèm thông báo rõ khi thiếu tiêu đề, start hoặc end, hoặc end trước start | SRC-1#L152 |
| R-06 | App tự gửi mọi lời mời, cập nhật, phản hồi và lệnh hủy từ địa chỉ alias dạng iCalendar chuẩn (RFC 5545) mà Gmail, Outlook, Apple Mail hiện nút Accept/Decline; mọi lệnh ghi lịch yêu cầu Google không gửi thông báo; không gửi khi alias không có send-as trên hub; sửa sự kiện mời khách mới thêm và gửi hủy cho khách bị bỏ; hủy sự kiện cần xác nhận (nêu số khách sẽ được báo và địa chỉ gửi) và gửi hủy cho mọi khách trước khi xóa; tiêu đề thư bắt đầu bằng 'Invitation:', 'Updated:', 'Cancelled:', 'Accepted:', 'Declined:' hoặc 'Tentative:'; không dòng nào của phần lịch dài quá 75 byte | SRC-51#L22, SRC-1#L153, SRC-1#L154, SRC-1#L156, SRC-1#L157, SRC-1#L404, SRC-1#L405 |
| R-07 | Cập nhật và hủy gửi theo danh sách khách app tự giữ; thư lịch không bao giờ gửi tới chính alias, hộp thư hub hay địa chỉ nội bộ của lịch | SRC-1#L155, SRC-1#L409 |
| R-08 | Lời mời gửi tới alias (To hoặc Cc) được import, không tạo lại: lời mời mới hay bản sửa tạo hoặc cập nhật sự kiện, phản hồi của khách chỉ đổi câu trả lời của khách đó, lệnh hủy gỡ sự kiện; đọc được lời mời của Google Calendar, Outlook và Apple Calendar ở mọi vị trí trong thư, mỗi sự kiện tính một lần mỗi thư | SRC-1#L159, SRC-1#L162, SRC-1#L410, SRC-1#L414 |
| R-09 | Chỉ tìm lời mời của alias trong Inbox và Spam của hub, chỉ trong thư gửi tới alias đó có dữ liệu lịch; từ chối tìm khi alias rỗng hoặc không rõ; lời mời trong Spam vẫn import và được đánh dấu cho người dùng | SRC-1#L273, SRC-1#L403 |
| R-10 | Lời mời đã áp được ghi riêng theo alias: đồng bộ lặp lại không import trùng, và mọi alias có tên trong cùng một thư đều nhận sự kiện | SRC-1#L160, SRC-1#L409 |
| R-11 | Một lời mời lỗi không dừng lượt đồng bộ; lỗi tạm được thử lại ở lượt sau; lời mời không bao giờ áp được thì để riêng, không báo lại; thư không đọc được dữ liệu lịch được báo một lần trong dòng tóm tắt, sau đó để riêng và không báo lại | SRC-1#L339, SRC-1#L414 , SRC-51#L20 |
| R-12 | Alias trả lời Yes, Maybe hoặc No chỉ trên lời mời mà nó là khách; câu trả lời ghi trên lịch và được đọc lại trước khi báo thành công, kể cả khi người tổ chức là alias khác cùng hub; câu trả lời của khách khác giữ nguyên; người tổ chức nhận thư trả lời từ alias chỉ nêu alias và câu trả lời | SRC-1#L164, SRC-1#L340, SRC-1#L411 |
| R-13 | Sự kiện lặp, nhận hay tạo, hiện ở mọi ngày diễn ra; sửa hay hủy một lần lặp chỉ ảnh hưởng lần đó; alias tạo và sửa được sự kiện lặp theo ngày, tuần, tháng, kết thúc theo ngày hoặc số lần | SRC-1#L168, SRC-1#L169, SRC-1#L417 |
| R-14 | Mọi lịch và sự kiện lưu với múi giờ công ty đặt rõ, không dựa vào mặc định của hub; mọi thời gian hiển thị theo múi giờ công ty với quy tắc giờ mùa hè, bất kể thiết bị người xem | SRC-1#L165, SRC-1#L484 |
| R-15 | Thời gian lời mời nhận được: chỉ có ngày là cả ngày, giờ UTC giữ UTC, múi giờ có tên giữ múi giờ đó (tên Windows ánh xạ sang IANA), không có hoặc không biết múi giờ thì dùng múi giờ công ty | SRC-1#L166, SRC-1#L416 |
| R-16 | Mọi giá trị đến từ lời mời (tiêu đề, địa điểm, mô tả, tên và địa chỉ người tổ chức và khách, tên tệp đính kèm) hiển thị dạng văn bản thuần, không bao giờ là markup | SRC-1#L274, SRC-89#L18 |
| R-17 | Link họp và link quay số từ dữ liệu sự kiện không bao giờ dùng nguyên: chỉ nhận mã cuộc họp từ link https có host đúng meet.google.com hoặc mã trần, dựng link mới từ mã; link quay số chỉ từ chữ số | SRC-1#L275 |
| R-18 | Thay đổi sự kiện hay RSVP đã lưu mà thư gửi lỗi thì báo kết quả một phần, khác thành công, và cho người dùng gửi lại thư đó. Trong lúc đang gửi lại, nút Gửi lại bị khóa để khách chỉ nhận một thư; gửi lại vẫn lỗi thì giữ thông báo kết quả một phần và nút Gửi lại. | SRC-1#L158 , SRC-51#L24 |
| R-19 | Đồng bộ lời mời chạy khi alias mở lịch, khi bấm Refresh và khi tab lịch hiện lại, rồi hiện tóm tắt ngắn; chuyển tuần chỉ đọc lịch, không đồng bộ. Lời mời vừa tới có thể chưa tìm thấy ngay vì Gmail lập chỉ mục chậm vài phút; giao diện nói rõ điều đó. Đồng bộ nền định kỳ không thuộc pha này. | SRC-1#L161, SRC-1#L415, SRC-48#L22 |
| R-20 | Alias tổ chức thêm được link Meet khi tạo sự kiện (lấy link trước khi gửi lời mời), thêm vào sự kiện có sẵn hoặc gỡ sau khi xác nhận; kết quả được đọc lại; sự kiện đã có link thì trả lại link đó; Google từ chối tạo thì báo chờ rồi thử lại và để sự kiện nguyên; không gửi thư khi link còn đang chờ | SRC-1#L170, SRC-1#L171, SRC-1#L419, SRC-1#L420 |
| R-21 | Lời mời nhận được giữ link Meet của người tổ chức; app không tạo cuộc họp riêng cho sự kiện của người khác; sự kiện có Meet hiện nút Join, mã cuộc họp, số quay số và PIN khi có, và ghi chú khách không có tài khoản Google có thể phải được cho vào; sự kiện không có Meet từ người tổ chức thì app tìm trong địa điểm rồi trong mô tả, chỉ nhận link https có host đúng meet.google.com theo R-17 (không nhận mã trần trong văn bản), địa điểm thắng mô tả; Meet tìm được như vậy hiện như Meet thường (Join, mã, ghi chú cho vào, dấu cuộc họp trên lưới), ghi rõ lấy từ nội dung lời mời, không có nút gỡ, không có nút thêm Meet, và không hiện "Không có cuộc họp video"; sự kiện có Meet có dấu cuộc họp trên lưới lịch | SRC-1#L172, SRC-1#L173, SRC-1#L418, SRC-87#L23, SRC-88#L27, SRC-89#L21 |
| R-27 | Chi tiết sự kiện có tệp đính kèm (DF-15) hiện dòng tệp đính kèm của popup (R-28) với mỗi tệp một chip gồm biểu tượng theo loại và tên; chỉ tệp có link https với host đúng drive.google.com hoặc docs.google.com mới có chip, tệp khác bị bỏ; bấm chip mở link đó trong tab mới không có referrer, quyền xem do Google quyết định; app không tải nội dung tệp; danh sách theo lần cập nhật mới nhất của lời mời; sự kiện không còn tệp hợp lệ nào không có dòng tệp | SRC-87#L22, SRC-88#L18, SRC-88#L21, SRC-89#L18, SRC-100#L22 |
| R-28 | Popup chi tiết sự kiện xếp theo thứ tự: thanh trên có nút Sửa và Hủy sự kiện (chỉ người tổ chức, R-03) và nút Đóng (✕); tiêu đề lớn và dòng ngày giờ theo R-14; rồi các dòng, mỗi dòng có biểu tượng bên trái: Meet (nút "Tham gia Google Meet" kèm mã, số quay số và PIN khi có, R-21), địa điểm, khách (dòng đếm "N khách · a Yes · b No · c Maybe · d đang chờ", số bằng 0 thì bỏ, cập nhật ngay sau khi alias trả lời; rồi người tổ chức và danh sách khách), mô tả, tệp đính kèm dạng chip (R-27); dòng không có dữ liệu thì ẩn; chân popup có nhãn "Tham gia?" với Yes, No, Maybe chỉ khi alias là khách và không là người tổ chức (R-12). Ở chế độ tối mọi hộp thoại (chi tiết, sửa, xác nhận hủy) dùng nền nổi surface-raised #2c2822, viền 1px #3b352d (SRC-160#L18), bóng đậm và lớp phủ phía sau rgb(0 0 0 / 60%); chế độ sáng giữ màu hiện tại | SRC-100#L16, SRC-100#L17, SRC-100#L19, SRC-100#L22, SRC-100#L25, SRC-101#L18 |
| R-29 | Form tạo và sửa sự kiện có nút "Thêm tệp" mở hộp có hai cách: chọn tệp (không phải thư mục) trong Drive của alias (SPEC-9/R-03) hoặc tải tệp từ máy lên Drive của alias theo giới hạn kích thước và dung lượng của SPEC-9; mỗi tệp đã gắn hiện thành chip có nút gỡ; mỗi sự kiện gắn tối đa 5 tệp, đủ 5 thì nút "Thêm tệp" bị khóa và server từ chối tệp thứ 6; chỉ gắn được tệp thuộc Drive của chính alias, tệp khác bị từ chối như không tồn tại; khi lưu, sự kiện mang link Drive của từng tệp (DF-15) và thư mời, cập nhật gửi khách mang các tệp đó; vì Google Calendar của khách bỏ tệp đính kèm khi dựng sự kiện từ thư, phần mô tả trong thư mời, thư cập nhật và thư gửi lại của chúng còn có thêm một khối "Tệp đính kèm:" liệt kê mỗi tệp một dòng "<tên>: <link Drive>" (sau mô tả và link Meet, cách nhau một dòng trống; mô tả rỗng và không Meet thì thư chỉ có khối này; không có tệp thì không có khối; thư hủy không có khối; tên tệp gộp xuống dòng và khoảng trắng thành một dấu cách, tên rỗng thì chỉ ghi link; chỉ tệp có link https của drive.google.com hoặc docs.google.com như R-27), khối này chỉ nằm trong thư, không ghi vào mô tả sự kiện đã lưu; app cấp quyền xem (reader) từng tệp cho từng khách, kể cả khách thêm về sau, không gửi thư thông báo của Google và không mở link công khai; khách là hub hay alias cùng hub thì bỏ qua không báo (SPEC-9/R-14); quyền đã cấp được đọc lại xác nhận như SPEC-9/R-06, không thấy thì tính là lỗi; cấp quyền cho một khách lỗi thì sự kiện và thư vẫn lưu, form báo "Đã lưu, nhưng chưa chia sẻ được tệp cho: <danh sách địa chỉ>" kèm nút "Thử lại chia sẻ" (như R-18), nút khóa khi đang gửi và chỉ cấp cho khách hiện tại; gỡ tệp hay gỡ khách không thu hồi quyền đã cấp; hộp chọn không hiện tệp người khác chia sẻ cho alias; chọn cùng một tệp hai lần chỉ tính một; tải lên lỗi (quá cỡ, hết dung lượng) thì hộp hiện câu lỗi của Drive và form giữ nguyên; sự kiện lặp chỉ đổi tệp khi sửa "Mọi lần", sửa "Lần này" không đổi tệp; thư gửi lỗi (R-18) và chia sẻ lỗi cùng lúc thì form hiện cả hai dòng, mỗi dòng có nút thử lại riêng; giới hạn 5 tệp chỉ áp cho form tạo, sửa của alias, không áp cho lời mời nhận được; Drive của alias chưa có tệp nào thì hộp chọn hiện "Drive chưa có tệp nào" và vẫn tải lên được; tệp đã tải lên vẫn giữ trong Drive nếu lưu bị từ chối hay bấm Hủy | SRC-102#L16, SRC-102#L19, SRC-102#L22, SRC-102#L25, SRC-103#L18, SRC-103#L21, SRC-103#L24, SRC-104#L18, SRC-105#L18, SRC-107#L19, SRC-107#L20 |
| R-22 | Sự kiện đã hủy coi như không tồn tại ở mọi nơi: không hiện, không sửa, không gửi thư cho khách lần nữa; hủy một sự kiện đã hủy trả thành công và không gửi thư nào | SRC-1#L154, SRC-1#L412 |
| R-23 | Lịch xem theo tuần (thứ Hai tới Chủ nhật, lưới giờ, dòng cả ngày, đánh dấu hôm nay với vạch giờ hiện tại, trước/sau/hôm nay, bấm ô trống để tạo), ngày và tháng (giữ ngày đang chọn, "+N more" khi không vừa); sự kiện chồng nhau đặt cạnh nhau, sự kiện rất ngắn vẫn bấm được, sự kiện nhiều ngày hay qua đêm vẽ ở mọi ngày | SRC-1#L149, SRC-1#L150, SRC-1#L151 |
| R-24 | Khi truy cập mở chưa được bật, tùy chọn họp Meet truy cập mở được ẩn và app hiện hướng dẫn các bước admin cần làm; pha này không bật truy cập mở | SRC-1#L174, SRC-48#L26 |
| R-26 | Lịch đang tải hiện lưới trống với skeleton ở vị trí sự kiện; tuần không có sự kiện giữ lưới trống, không thêm câu nào, vẫn bấm ô để tạo sự kiện | SRC-49#L20 |
| R-25 | Thư lời mời trong màn hình mail có thẻ lời mời ở đầu thư; nội dung thư gốc nằm dưới thẻ và thu gọn mặc định sau nút "Hiện nội dung gốc", bấm thì hiện và nút đổi thành "Ẩn nội dung gốc"; mỗi thư thu gọn riêng, mở lại hội thoại thì thu gọn lại; thư lời mời có nội dung gốc rỗng thì không có nút; thư không có thẻ lời mời giữ nội dung như cũ. Thẻ hai cột: cột trái có ngày giờ theo R-14, tiêu đề, địa điểm, người tổ chức, và ba nút theo thứ tự Yes, No, Maybe khi alias là khách và không là người tổ chức (bảng quyết định của R-12; sự kiện chưa có trên lịch thì xét người tổ chức ghi trong lời mời); cột phải có nút "Tham gia Google Meet" màu accent kèm mã cuộc họp khi sự kiện có Meet (R-17, R-21), các tệp đính kèm của lời mời dạng chip (R-27, SPEC-5/R-20), và link "Mở trên lịch". Bề rộng dưới 640px thì cột phải xuống dưới cột trái. Trong lúc đọc sự kiện, thẻ hiện khung xám; đọc lịch lỗi thì thẻ dùng dữ liệu của lời mời như sự kiện chưa có trên lịch. Mọi giá trị trên thẻ hiện dạng văn bản thuần (R-16). Sự kiện chưa có trên lịch thì thẻ dùng ngày giờ và tiêu đề đọc từ lời mời; bấm Yes, Maybe hay No thì app đồng bộ trước rồi trả lời như R-12, vẫn không thấy sự kiện thì hiện lỗi. Trả lời lỗi, kể cả khi đồng bộ xong vẫn không thấy sự kiện, hiện "Không thực hiện được. Hãy thử lại." dưới hàng nút. Trong lúc gửi, ba nút bị khóa; bấm lại câu trả lời đang chọn không gửi gì. Trả lời xong mà có đồng bộ thì thẻ tải lại để hiện Meet. Gửi thư trả lời lỗi thì hiện kết quả một phần và nút gửi lại như R-18. Thư hủy (lệnh hủy của T-05) hoặc sự kiện đã bị người tổ chức hủy: thẻ giữ ngày giờ, tiêu đề, địa điểm, người tổ chức, thêm nhãn "Sự kiện đã bị hủy", không có nút trả lời, nút Meet hay chip. Bấm "Mở trên lịch": app đồng bộ trước rồi mở đúng sự kiện; vẫn không thấy thì mở lịch đúng ngày đó kèm câu "Lời mời chưa có trên lịch". | SRC-48#L28, SRC-51#L26, SRC-94#L20, SRC-94#L21, SRC-94#L22, SRC-94#L25, SRC-94#L28, SRC-95#L20, SRC-95#L32, SRC-95#L36, SRC-95#L47, SRC-95#L48, SRC-95#L49, SRC-95#L50, SRC-96#L18, SRC-96#L21, SRC-97#L18, SRC-97#L21, SRC-97#L24, SRC-98#L22, SRC-99#L18, SRC-1#L158, SRC-1#L274, code:apps/api/src/mail/thread-detail.service.ts |

<!-- decision: R-12 -->
| C: Alias là khách của sự kiện | C: Alias là người tổ chức | A: Kết quả RSVP |
| --- | --- | --- |
| Y | N | ghi câu trả lời, đọc lại, gửi thư trả lời từ alias tới người tổ chức |
| N | Y | không có nút trả lời; yêu cầu trả lời bị từ chối, không gửi thư |
| N | N | không có nút trả lời; yêu cầu trả lời bị từ chối, không gửi thư |
| Y | Y | không có nút trả lời; không gửi thư trả lời |

<!-- decision: R-15 -->
| C: Giá trị chỉ có ngày | C: Giá trị là UTC | C: Có tên múi giờ nhận ra được (IANA, hoặc Windows ánh xạ được) | A: Cách hiểu |
| --- | --- | --- | --- |
| Y | - | - | sự kiện cả ngày, ngày kết thúc không tính |
| N | Y | - | giờ UTC |
| N | N | Y | giờ theo múi giờ đó |
| N | N | N | giờ theo múi giờ công ty |

<!-- decision: R-17 -->
| C: Là mã trần hợp lệ | C: Link https có host đúng meet.google.com | A: Kết quả |
| --- | --- | --- |
| Y | - | dựng link https://meet.google.com/ từ mã |
| N | Y | lấy mã, dựng link mới, bỏ mọi tham số thêm |
| N | N | từ chối link; sự kiện nhập không có link |

<!-- decision: R-06 -->
| C: Alias có send-as trên hub | C: Có khách nhận thư | A: Gửi thư lịch |
| --- | --- | --- |
| N | - | chặn gửi, báo lỗi, không thư nào đi từ địa chỉ hub; sự kiện không được lưu, người dùng thấy \"Alias chưa sẵn sàng gửi thư, liên hệ admin\" (SRC-51#L22) |
| Y | Y | gửi từ alias tới từng khách |
| Y | N | không gửi thư |

## 6. Permissions

| Code | Action | BRIEF-1/A-01 | BRIEF-1/A-02 | BRIEF-1/A-04 |
| --- | --- | --- | --- | --- |
| P-01 | Xem lịch alias của mình | R-02 | N | N |
| P-02 | Tạo sự kiện | R-02 | N | N |
| P-03 | Sửa, hủy, đổi link Meet của sự kiện | R-03 | N | N |
| P-04 | Trả lời lời mời (RSVP) | R-12 | N | N |
| P-05 | Đồng bộ lời mời | R-02 | N | N |

## 7. Flows

### F-01 Tạo sự kiện và mời khách

1. Alias user bấm ô trống trên lưới tuần hoặc nút tạo; form mở với giờ bắt đầu là giờ của ô, có lựa chọn cả ngày và câu ghi lời mời gửi từ địa chỉ alias (R-23, R-06).
2. Alias nhập tiêu đề, thời gian, khách, địa điểm, mô tả, tùy chọn lặp và Meet (R-13, R-20).
3. App kiểm dữ liệu; thiếu hoặc sai thì báo rõ ngay trên form và không lưu (R-05).
4. Nếu chọn Meet, app lấy link trước; không có link thì không gửi lời mời và báo người dùng kèm nút thử lại (R-20).
5. App lưu sự kiện với múi giờ công ty, không để Google gửi thông báo (R-14, R-06).
6. App gửi lời mời từ alias tới từng khách; người dùng thấy sự kiện trên lưới (R-06, R-04, R-07).
7. Đường lỗi: alias không có send-as thì chặn gửi và báo lỗi (R-06).
8. Đường lỗi: thư gửi lỗi thì người dùng thấy "Đã lưu, nhưng gửi lời mời lỗi" và nút gửi lại (R-18).

### F-02 Sửa hoặc hủy sự kiện

1. Người tổ chức mở sự kiện và sửa; alias khác không thấy nút sửa và server từ chối, không gửi thư (R-03).
2. App lưu, gửi bản sửa tới khách, mời khách mới, gửi hủy cho khách bị bỏ, giữ link Meet (X-08, R-06, R-07).
3. Với sự kiện lặp, người dùng chọn "lần này" hay "mọi lần"; thư gửi khớp lựa chọn (R-13).
4. Hủy: người dùng xác nhận, thấy số khách sẽ được báo và địa chỉ gửi; app gửi hủy rồi gỡ sự kiện khỏi mọi view (X-01, R-06, R-22).
5. Đường lỗi: thư lỗi thì kết quả một phần và nút gửi lại (R-18).

### F-03 Nhận lời mời

1. Alias mở lịch, bấm Refresh hoặc quay lại tab; app đồng bộ một lượt dù nhiều kích hoạt cùng lúc (R-19).
2. App tìm thư gửi tới alias trong Inbox và Spam của hub; alias rỗng thì từ chối trước khi đọc hộp thư (R-09).
3. App áp lời mời mới, bản sửa, phản hồi của khách, lệnh hủy, kể cả một lần lặp (R-08, R-13, X-03, X-09, X-02).
4. Người dùng thấy dòng "Đã đồng bộ HH:mm" với số mới, câu trả lời cập nhật, đã hủy, lỗi và từ Spam; có từ Spam thì nhắc xem thư mục Spam (R-19, R-09).
5. Đường lỗi: một lời mời lỗi không dừng lượt; lỗi tạm thử lại lượt sau; lời mời hỏng hoặc cũ hơn bản đang có để riêng, không báo lại (R-11, X-04, X-05, X-06, X-07).

### F-04 Trả lời lời mời

1. Alias mở sự kiện mà nó là khách, hoặc mở thư lời mời của sự kiện đó, và chọn Yes, Maybe hoặc No (R-12, R-25).
2. App ghi câu trả lời, đọc lại, rồi gửi thư trả lời từ alias tới người tổ chức (R-12, R-06).
3. Đường lỗi: không ghi được câu trả lời thì báo lỗi thay vì thành công (R-12).
4. Đường lỗi: thư lỗi thì kết quả một phần và nút gửi lại (R-18).

### F-05 Link Meet

1. Người tổ chức thêm Meet vào sự kiện có sẵn, hoặc gỡ sau khi xác nhận cảnh báo người có link không vào được nữa (R-20).
2. App đọc lại sự kiện rồi nhắc gửi cập nhật cho khách (R-20).
3. Sự kiện có Meet hiện Join, mã, số quay số và PIN khi có, ghi chú khách không có tài khoản Google có thể phải chờ cho vào; không có Meet ở người tổ chức, địa điểm hay mô tả hiện "Không có cuộc họp video" và nút thêm chỉ cho người tổ chức (R-21, R-24). Sự kiện có tệp đính kèm hiện mục "Đính kèm (N)" (R-27).
4. Đường lỗi: Google từ chối vì giới hạn tần suất thì người dùng thấy lời nhắc chờ một phút rồi thử lại, sự kiện giữ nguyên (R-20).

### F-06 Xem lịch

1. Alias mở Calendar; nếu chưa có lịch thì app tạo bù (R-01).
2. Lịch hiện tuần hiện tại theo múi giờ công ty; người dùng chuyển ngày, tuần, tháng, giữ ngày đang chọn (R-23, R-14).
3. Đường lỗi: đọc lịch lỗi thì banner trên lịch có nút Thử lại, giữ dữ liệu đã tải (SRC-158#L69).
4. Đang tải hiện lưới trống có skeleton; tuần rỗng giữ lưới trống bấm được (R-26).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |
| AC-01 | Alias A mới cấp phát, đã có lịch | A mở Calendar hai lần | Không lịch mới nào được tạo; cả hai lần dùng cùng một lịch | R-01, F-06 |
| AC-02 | Lịch của A đã bị xóa thẳng trong tài khoản hub | A mở Calendar | Đúng một lịch mới được tạo và gắn cho A; vai trò và hub của A không đổi | R-01, F-06 |
| AC-03 | Hub có sự kiện trên lịch riêng của hộp thư hub | A mở tuần chứa sự kiện đó | Sự kiện của hub không hiện | R-01 |
| AC-04 | Không có phiên | Gọi xem lịch, tạo, sửa, RSVP, đồng bộ | Mọi yêu cầu bị từ chối, không chạm Google | R-02, P-01, P-02, P-03, P-04, P-05 |
| AC-05 | Admin đã đăng nhập | Gọi xem lịch, tạo, sửa, RSVP, đồng bộ | Mọi yêu cầu bị từ chối, không chạm Google | R-02, P-01, P-02, P-03, P-04, P-05 |
| AC-06 | Sự kiện E trên lịch alias B | Alias A gửi id của E để đọc | Trả "not found" giống id không tồn tại | R-02 |
| AC-07 | Sự kiện E do người ngoài tổ chức, A là khách | A gửi yêu cầu sửa hoặc hủy E thẳng tới backend | Bị từ chối, không thư nào được gửi | R-03, P-03, F-02 |
| AC-08 | Sự kiện E do A tổ chức | A gửi yêu cầu đổi người tổ chức và câu trả lời của khách khác | Người tổ chức và các câu trả lời giữ nguyên | R-03 |
| AC-09 | A tạo sự kiện với 1 khách ngoài | Khách mở thư | Đúng 1 thư; From, người tổ chức và Reply-To là địa chỉ A, không có địa chỉ hub | R-04, R-06, F-01 |
| AC-10 | Form tạo sự kiện | Lưu khi tiêu đề trống | Form báo thiếu tiêu đề; không lưu | R-05, F-01 |
| AC-11 | Form tạo sự kiện, start 10:00, end 09:59 | Lưu | Form báo end trước start; không lưu | R-05, F-01 |
| AC-12 | Form tạo sự kiện, start 10:00, end 10:00 | Lưu | Sự kiện được lưu | R-05, F-01 |
| AC-13 | Alias A không có send-as trên hub | A lưu sự kiện "Họp nhóm" có 1 khách | Form hiện "Alias chưa sẵn sàng gửi thư, liên hệ admin"; sự kiện không có trên lịch; không thư nào đi từ địa chỉ hub | R-06, F-01 |
| AC-14 | A tạo sự kiện có khách | Kiểm phía Google | Google được yêu cầu không gửi thông báo; không khách nào nhận thư từ địa chỉ hub | R-06 |
| AC-15 | Sự kiện có tiêu đề tiếng Việt 200 ký tự | App gửi lời mời | Tiêu đề tới nguyên vẹn; tiêu đề thư bắt đầu bằng "Invitation:"; không dòng nào của phần lịch quá 75 byte; Gmail và Outlook hiện nút Accept/Decline | R-06 |
| AC-16 | Sự kiện của A có khách K1, K2 | A bỏ K2, thêm K3, đổi giờ | K1 nhận bản sửa "Updated:" giờ mới; K3 nhận lời mời; K2 nhận "Cancelled:" và không nhận gì sau đó | R-06, R-07, X-08, F-02 |
| AC-17 | A mời alias B cùng hub rồi sửa sự kiện | Kiểm hộp thư | B nhận bản sửa; hộp thư hub, địa chỉ nội bộ của lịch và chính A không nhận thư lịch nào | R-07 |
| AC-18 | Sự kiện có 3 khách | A bấm hủy | Hộp xác nhận nêu 3 khách và địa chỉ A; sau xác nhận 3 khách nhận "Cancelled:" và sự kiện biến khỏi mọi view | R-06, R-22, X-01, F-02 |
| AC-19 | Sự kiện đã hủy | A gửi hủy lần nữa | Trả thành công, không thư nào được gửi | R-22 |
| AC-20 | Lời mời từ tài khoản ngoài gửi tới A | A đồng bộ | Sự kiện hiện trên lịch A, không trên lịch hub, giữ người tổ chức ngoài | R-08, X-03, F-03 |
| AC-21 | Sự kiện đã nhập; khách K gửi phản hồi Accepted | A đồng bộ | Chỉ câu trả lời của K đổi | R-08, F-03 |
| AC-22 | Phản hồi nêu 2 người tham dự, hoặc nêu người không phải khách | A đồng bộ | Phản hồi bị bỏ qua; sự kiện không đổi | R-08 |
| AC-76 | Sự kiện nhập 10:00 ngày 12/11; người tổ chức gửi bản sửa cùng uid dời sang 15:00 | A đồng bộ | Sự kiện còn một bản, hiện 15:00 ngày 12/11 | R-08, X-09, F-03 |
| AC-23 | Sự kiện đã nhập; người tổ chức gửi lệnh hủy cùng uid | A đồng bộ | Sự kiện biến khỏi lịch | R-08, X-02, F-03 |
| AC-24 | Lời mời mẫu thật từ Google Calendar, Outlook, Apple Calendar | A đồng bộ | Cả ba nhập đúng tiêu đề, giờ, người tổ chức, khách; tên có dấu phẩy trong ngoặc và ký tự escape không làm hỏng trường | R-08 |
| AC-25 | Lời mời Google có cùng sự kiện ở phần inline và tệp .ics | A đồng bộ | Tóm tắt ghi 1 mới, không phải 2 | R-08 |
| AC-26 | Lời mời gửi tới A nằm trong Sent, Drafts, Trash, hoặc chỉ gửi tới alias B cùng hub | A đồng bộ | Không lời mời nào được nhập | R-09 |
| AC-27 | Địa chỉ alias rỗng | Đồng bộ chạy | Bị từ chối trước khi đọc hộp thư | R-09 |
| AC-28 | 1 lời mời tới A bị xếp vào Spam | A đồng bộ | Sự kiện được nhập, đánh dấu từ Spam; tóm tắt ghi "1 từ Spam" kèm nhắc xem thư mục Spam | R-09, F-03 |
| AC-29 | 1 lời mời mới | A đồng bộ hai lần | Đúng 1 sự kiện | R-10, X-03 |
| AC-30 | Alias A và B cùng hub được mời trong một thư | A đồng bộ rồi B đồng bộ | Cả hai lịch có sự kiện | R-10 |
| AC-31 | 3 lời mời, lời mời thứ 2 hỏng | A đồng bộ | 2 sự kiện nhập; tóm tắt ghi 1 lỗi; lần đồng bộ sau không báo lại lời mời hỏng | R-11, X-06, F-03 |
| AC-32 | 1 lời mời lỗi tạm ở lượt trước | Lượt sau Google trả kết quả thành công; A đồng bộ lại | Sự kiện được nhập | R-11, X-04, X-05 |
| AC-33 | 1 lời mời đã lỗi tạm, lượt sau phát hiện không bao giờ áp được | A đồng bộ | Lời mời để riêng, không báo lại ở lượt sau nữa | R-11, X-07 |
| AC-35 | A là khách của sự kiện do người ngoài tổ chức | A chọn Yes | Câu trả lời đọc lại là accepted; người tổ chức nhận "Accepted:" từ A chỉ nêu A; câu trả lời của khách khác giữ nguyên | R-12, F-04 |
| AC-36 | Alias B cùng hub với A, B là khách sự kiện A tổ chức | B chọn Yes, chạy 5 lần liên tiếp | Mỗi lần câu trả lời đọc lại là accepted | R-12 |
| AC-37 | A là người tổ chức | A mở sự kiện của mình | Không có nút Yes/Maybe/No; không thư trả lời nào được gửi | R-12, P-04 |
| AC-38 | A không phải khách sự kiện | A gửi RSVP thẳng tới backend | Bị từ chối, không thư nào được gửi | R-12, P-04 |
| AC-39 | Google ghi câu trả lời không thành | A chọn No | Người dùng thấy lỗi thay vì thành công | R-12, F-04 |
| AC-40 | Lời mời lặp hằng tuần từ Google trong 6 tuần | A đồng bộ | Sự kiện hiện ở cả 6 tuần | R-13 |
| AC-41 | Chuỗi đã nhập; người tổ chức dời lần thứ 3 | A đồng bộ | Chỉ lần thứ 3 dời; các lần khác giữ nguyên | R-13 |
| AC-42 | Chuỗi đã nhập; người tổ chức hủy lần thứ 2 | A đồng bộ | Chỉ ngày đó biến mất | R-13 |
| AC-43 | A tạo sự kiện hằng tuần 4 lần có 1 khách | Lưu | Lịch có 4 lần; khách nhận 1 lời mời cho cả chuỗi | R-13, F-01 |
| AC-44 | Chuỗi của A có 1 khách | A hủy riêng lần thứ 2 | Khách nhận thư hủy chỉ cho ngày đó | R-13, F-02 |
| AC-45 | Múi giờ công ty Asia/Ho_Chi_Minh; thiết bị người xem đặt UTC | A tạo sự kiện 09:00 và mở lịch | Sự kiện lưu 09:00 theo múi giờ công ty và hiện 09:00 | R-14 |
| AC-46 | Lời mời Outlook với múi giờ "SE Asia Standard Time" 09:00 | A đồng bộ | Sự kiện hiện 09:00 | R-15 |
| AC-47 | Lời mời có tên múi giờ không biết, 09:00 | A đồng bộ | Sự kiện vẫn nhập, 09:00 theo múi giờ công ty | R-15 |
| AC-48 | Lời mời cả ngày 12/8 tới 14/8 (ngày kết thúc không tính) | A xem tuần | Sự kiện hiện ở 12/8 và 13/8, không ở 14/8 | R-15, R-23 |
| AC-49 | Lời mời giờ UTC 02:00 | A đồng bộ | Sự kiện hiện 09:00 theo múi giờ công ty Asia/Ho_Chi_Minh | R-15 |
| AC-50 | Lời mời có thẻ img với onerror trong địa chỉ người tổ chức (phần local có ngoặc), trong tiêu đề, địa điểm, mô tả và tên một khách | A mở sự kiện ở view tuần, ngày, tháng và chi tiết | Mọi trường hiện đúng văn bản đó; không mã nào chạy | R-16 |
| AC-51 | Lời mời có link javascript:, data:, http:, host giả meet.google.com.evil.com, link Meet nằm trong địa chỉ trang khác, và host có user-info | A đồng bộ | Mọi link bị từ chối, sự kiện nhập không có link Meet | R-17 |
| AC-52 | Lời mời có link https://meet.google.com/abc-defg-hij?authuser=1 | A đồng bộ | Link Join là https://meet.google.com/abc-defg-hij, không tham số thêm | R-17 |
| AC-53 | Gửi thư đang lỗi | A tạo sự kiện có khách | Người dùng thấy "Đã lưu, nhưng gửi lời mời lỗi" thay vì thành công; sự kiện được giữ | R-18, F-01 |
| AC-54 | Sự kiện ở kết quả một phần; gửi thư đã hoạt động lại | A bấm Gửi lại | Khách nhận lời mời một lần | R-18 |
| AC-55 | A đang ở tuần hiện tại | A chuyển sang tuần sau | Không lượt đồng bộ nào chạy | R-19 |
| AC-56 | A mở lịch, đồng thời tab hiện lại | Hai kích hoạt cùng lúc | Chỉ một lượt đồng bộ chạy; dòng tóm tắt "Đã đồng bộ HH:mm" | R-19, F-03 |
| AC-57 | A tạo sự kiện có chọn Meet và 1 khách | Lưu | Sự kiện có link meet.google.com; lời mời có nút Join và link đúng một lần trong mô tả | R-20, F-01 |
| AC-58 | Google không trả link Meet | A tạo sự kiện có Meet | Không lời mời nào được gửi; người dùng được báo kèm nút thử lại | R-20, F-01 |
| AC-59 | Sự kiện của A đã có link Meet | A bấm thêm Meet | Trả lại link đang có, không tạo cuộc họp mới | R-20, F-05 |
| AC-60 | Google từ chối tạo Meet vì giới hạn tần suất | A thêm Meet vào sự kiện | Người dùng thấy lời nhắc chờ một phút rồi thử lại; sự kiện không đổi | R-20, F-05 |
| AC-61 | Sự kiện của A có Meet | A gỡ Meet | Hộp xác nhận cảnh báo người có link không vào được nữa; sau gỡ, đọc lại không còn cuộc họp; app nhắc gửi cập nhật | R-20, F-05 |
| AC-62 | Lời mời có link Meet của người tổ chức | A đồng bộ và mở sự kiện | Cùng link đó và cùng người tổ chức; không có nút thêm Meet | R-21 |
| AC-63 | Sự kiện có Meet kèm số quay số và PIN | A mở sự kiện | Hiện Join, mã cuộc họp, số quay số, PIN và ghi chú khách không có tài khoản Google có thể phải được cho vào; Join mở tab mới không có referrer và không với lại trang app | R-21, F-05 |
| AC-64 | Sự kiện không có Meet | A là người tổ chức mở, rồi B là khách mở | Cả hai thấy "Không có cuộc họp video"; chỉ A thấy nút thêm | R-21, F-05 |
| AC-65 | Truy cập mở chưa được bật; A mở form tạo sự kiện và chọn Meet | A xem phần tùy chọn Meet | Không có ô chọn "truy cập mở"; có dòng hướng dẫn các bước admin cần làm để bật | R-24 |
| AC-66 | Thư lời mời "Họp kế hoạch" 10:00 ngày 12/11 trong Inbox của A, A là khách, sự kiện đã có trên lịch A | A mở thư rồi bấm "Mở trên lịch" | Thẻ lời mời nằm trên nội dung thư, có Yes, No, Maybe; bấm "Mở trên lịch" mở lịch tại sự kiện "Họp kế hoạch" | R-25 |
| AC-67 | Chủ nhật 8/11/2026 | A mở tuần chứa ngày đó | Tuần hiện từ thứ Hai 2/11/2026 tới Chủ nhật 8/11/2026 | R-23, F-06 |
| AC-68 | A đang ở tuần khác | A bấm Hôm nay | Tuần hiện tại hiện, vạch giờ ở giờ hiện tại theo múi giờ công ty | R-23, F-06 |
| AC-69 | Lưới tuần | A bấm ô trống 14:00 | Form tạo mở với start 14:00 | R-23, F-01 |
| AC-70 | Hai sự kiện chồng nhau 10:00–11:00 và 10:30–11:30, một sự kiện 14:00–15:00 cùng ngày | A xem tuần | Hai sự kiện đầu mỗi cái nửa cột; sự kiện 14:00 rộng cả cột | R-23 |
| AC-71 | Sự kiện 15 phút | A bấm vào nó | Chi tiết sự kiện mở | R-23 |
| AC-72 | Sự kiện 22:00 tới 01:00 hôm sau | A xem tuần | Sự kiện hiện ở cả hai ngày | R-23 |
| AC-73 | Ngày có 6 sự kiện, ô tháng chỉ vừa 3 | A xem tháng | Ô hiện 3 sự kiện và "+3 more"; bấm ngày mở view ngày đó | R-23, F-06 |
| AC-74 | A đang chọn 12/11 ở view tuần | A chuyển sang view ngày rồi tháng | Ngày 12/11 được giữ ở cả hai view | R-23 |
| AC-75 | Đọc lịch trả lỗi khi A đang xem tuần đã tải | A chuyển tuần | Banner lỗi trên lịch có nút Thử lại; tuần đã tải vẫn hiện | F-06 |
| AC-77 | Alias A từ app cũ chưa có lịch | A mở Calendar lần đầu | Đúng một lịch được tạo bù và gắn cho A | R-01, F-06 |
| AC-78 | Lời mời có số quay số "+84 28 1234 abc" và PIN "12#3" | A mở sự kiện | Link quay số chỉ chứa chữ số của số và PIN; ký tự khác bị bỏ | R-17 |
| AC-79 | Lời mời có mô tả "Tham gia: https://meet.google.com/xyz-wxyz-xyz.", không có conferenceData, địa điểm trống | A mở sự kiện | Join tới https://meet.google.com/xyz-wxyz-xyz, mã xyz-wxyz-xyz, ghi chú cho vào và ghi chú lấy từ nội dung lời mời; không có nút gỡ; không có "Không có cuộc họp video" | R-21 |
| AC-80 | Sự kiện có Meet trên tuần đang xem | A xem lưới tuần | Sự kiện có dấu cuộc họp | R-21 |
| AC-81 | Google trả Meet ở trạng thái chờ, chưa có link | A tạo sự kiện có Meet và 1 khách | Không lời mời nào được gửi khi link còn chờ; không báo thành công trước khi đọc lại được link | R-20 |
| AC-82 | Chuỗi hằng tuần 4 lần của A có 1 khách | A sửa giờ, chọn "lần này" cho lần 2 | Chỉ lần 2 đổi giờ; khách nhận cập nhật cho lần 2 | R-13, F-02 |
| AC-83 | Chuỗi hằng tuần 4 lần của A có 1 khách | A sửa giờ, chọn "mọi lần" | Cả 4 lần đổi giờ; khách nhận một cập nhật cho chuỗi | R-13, F-02 |
| AC-84 | Múi giờ công ty Europe/Berlin | A tạo sự kiện 09:00 ngày 23/10/2026 và 09:00 ngày 26/10/2026 (sau đổi giờ mùa hè) | Cả hai hiện 09:00 | R-14 |
| AC-85 | Alias mới | Lịch alias được tạo | Lịch có múi giờ là múi giờ công ty, không phải múi giờ mặc định của hub | R-14 |
| AC-86 | Sự kiện E đã hủy | A gửi yêu cầu sửa hoặc RSVP cho E | Trả "not found"; không thư nào được gửi | R-22 |
| AC-87 | Địa chỉ alias chứa ký tự "/"; alias khác cùng hub cùng được mời | Alias B đồng bộ trước, rồi alias A đồng bộ | Mỗi alias có bản ghi áp riêng và cả hai lịch có sự kiện | R-10 |
| AC-88 | A mở lịch | Lượt đồng bộ chạy xong | Dòng tóm tắt kèm câu cho biết lời mời vừa tới có thể vài phút sau mới hiện | R-19 |
| AC-89 | A mở Calendar, lịch đang tải | Trước khi dữ liệu về | Lưới tuần hiện với skeleton ở vị trí sự kiện | R-26, F-06 |
| AC-90 | Tuần 16/11 tới 22/11 không có sự kiện | A mở tuần đó rồi bấm ô 10:00 thứ Ba | Lưới trống, không có câu báo rỗng; form tạo mở với start 10:00 ngày 17/11 | R-26, F-06 |
| AC-34 | Thư có dữ liệu lịch không đọc được | A đồng bộ hai lần | Lượt đầu tóm tắt ghi 1 lỗi; lượt sau không báo lại thư đó | R-11 |
| AC-91 | Sự kiện ở kết quả một phần | A bấm Gửi lại hai lần liên tiếp | Nút khóa trong lúc gửi; khách nhận đúng một thư | R-18 |
| AC-92 | Sự kiện ở kết quả một phần; gửi thư vẫn lỗi | A bấm Gửi lại | Vẫn hiện "Đã lưu, nhưng gửi lời mời lỗi" và nút Gửi lại | R-18 |
| AC-93 | Thư lời mời "Họp kế hoạch" ngày 12/11 chưa được đồng bộ vào lịch A | A bấm link trên thẻ | App đồng bộ rồi mở sự kiện "Họp kế hoạch" | R-25 |
| AC-94 | Thư lời mời ngày 12/11 có dữ liệu lịch không đọc được | A bấm link trên thẻ | Lịch mở ngày 12/11 kèm câu "Lời mời chưa có trên lịch" | R-25 |
| AC-95 | Lời mời có địa điểm "https://meet.google.com/abc-defg-hij", không có conferenceData, mô tả trống | A đồng bộ và mở sự kiện | Hiện nút Join tới https://meet.google.com/abc-defg-hij, mã abc-defg-hij, ghi chú lấy từ nội dung lời mời và ghi chú khách không có tài khoản Google có thể phải được cho vào; không có "Không có cuộc họp video", không có nút gỡ | R-21 |
| AC-96 | Lời mời có địa điểm "https://meet.google.com.evil.example/abc-defg-hij" | A mở sự kiện | Không có nút Join; hiện "Không có cuộc họp video" | R-21, R-17 |
| AC-97 | Sự kiện có hai tệp đính kèm "Agenda.pdf" (application/pdf) và "Ke hoach" (Google Docs) | A mở sự kiện | Dòng tệp có hai chip với biểu tượng PDF và tài liệu; bấm chip "Agenda.pdf" rồi chip "Ke hoach", mỗi lần mở link drive.google.com hoặc docs.google.com của tệp đó trong tab mới không có referrer | R-27 |
| AC-98 | Sự kiện không có tệp đính kèm | A mở sự kiện | Không có dòng tệp | R-27 |
| AC-99 | Lời mời có hai tệp: "Agenda.pdf" link https://drive.google.com/file/d/1 và "Hoa don.pdf" link https://evil.example/login | A mở sự kiện | Mục "Đính kèm (1)" chỉ có "Agenda.pdf" | R-27 |
| AC-100 | Lời mời có mô tả "Mã đơn: abc-defg-hij", không có conferenceData, địa điểm trống | A mở sự kiện | Không có nút Join; hiện "Không có cuộc họp video" | R-21 |
| AC-103 | Lời mời có địa điểm "Ho Chi Minh City, Ho Chi Minh, Vietnam; https://meet.google.com/iik-cozj-jmf" và tệp "InApps_Leadership_Operating_Sheet_Q3.xlsx" link https://drive.google.com/open?id=1jcLptxUs86AlXykaIMtP1CCyeIVjBHrr (SRC-90#L45, SRC-90#L46) | A đồng bộ và mở sự kiện | Join tới https://meet.google.com/iik-cozj-jmf; địa điểm vẫn hiện nguyên văn; mục "Đính kèm (1)" có thẻ "InApps_Leadership_Operating_Sheet_Q3.xlsx" với nút "Mở" | R-21, R-27 |
| AC-101 | Địa điểm "https://meet.google.com/abc-defg-hij", mô tả "https://meet.google.com/xyz-wxyz-xyz"; A là người tổ chức | A xem lưới tuần rồi mở sự kiện | Lưới có dấu cuộc họp; Join tới https://meet.google.com/abc-defg-hij; không có nút thêm Meet, không có nút gỡ | R-21 |
| AC-102 | Lời mời có tệp tên "<img src=x onerror=alert(1)>.pdf" link drive.google.com | A mở sự kiện | Chip hiện đúng văn bản đó; không mã nào chạy | R-16, R-27 |
| AC-104 | Thư lời mời "Test attach file" 14:30–15:30 ngày 19/11, địa điểm "Ho Chi Minh City, Ho Chi Minh, Vietnam; https://meet.google.com/iik-cozj-jmf", tệp "InApps_Leadership_Operating_Sheet_Q3.xlsx"; sự kiện đã có trên lịch A; A là khách; màn hình rộng 1280 | A mở thư | Thẻ ở đầu thư: cột trái "Thứ Năm 19/11/2026 · 14:30 – 15:30", tiêu đề "Test attach file", địa điểm, người tổ chức, nút Yes, No, Maybe theo thứ tự đó; cột phải nút "Tham gia Google Meet" tới https://meet.google.com/iik-cozj-jmf kèm mã iik-cozj-jmf, chip "InApps_Leadership_Operating_Sheet_Q3.xlsx", link "Mở trên lịch"; nội dung thư gốc nằm dưới thẻ | R-25 |
| AC-105 | Thư như AC-104, màn hình rộng 375 | A mở thư | Cột phải nằm dưới cột trái; không phần nào vượt khung nhìn | R-25 |
| AC-106 | Thư như AC-104, sự kiện đã có trên lịch A, A chưa trả lời | A bấm Yes trên thẻ | Câu trả lời ghi trên lịch là Yes và được đọc lại; nút Yes ở trạng thái đã chọn; người tổ chức nhận thư trả lời từ A | R-25, R-12 |
| AC-107 | Thư lời mời chưa được đồng bộ vào lịch A | A bấm Maybe trên thẻ | App đồng bộ rồi ghi Maybe cho sự kiện vừa nhập; nút Maybe ở trạng thái đã chọn | R-25 |
| AC-108 | Thư lời mời của sự kiện mà A là người tổ chức | A mở thư | Thẻ không có nút Yes, Maybe, No | R-25, R-12 |
| AC-109 | Thư như AC-104; API trả lời trả lỗi | A bấm No | Dưới hàng nút hiện "Không thực hiện được. Hãy thử lại."; nút No không ở trạng thái đã chọn | R-25 |
| AC-110 | Thư lời mời của sự kiện không có Meet và không có tệp | A mở thư | Cột phải không có nút "Tham gia Google Meet" và không có chip; vẫn có "Mở trên lịch" | R-25 |
| AC-111 | Thư lời mời mà người tổ chức trong lời mời là A, sự kiện chưa đồng bộ vào lịch A | A mở thư | Thẻ không có nút Yes, No, Maybe | R-25 |
| AC-112 | Thư lời mời của sự kiện đã bị người tổ chức hủy | A mở thư | Thẻ có nhãn "Sự kiện đã bị hủy", giữ ngày giờ và tiêu đề; không có nút Yes, No, Maybe, nút "Tham gia Google Meet" hay chip | R-25 |
| AC-113 | Thư như AC-104, A đã trả lời Yes | A bấm Yes lần nữa; rồi bấm No hai lần liên tiếp thật nhanh | Lần bấm Yes không gửi gì; sau hai lần bấm No, người tổ chức nhận đúng một thư trả lời No và nút No ở trạng thái đã chọn | R-25, R-12 |
| AC-114 | Thư lời mời chưa được đồng bộ, sự kiện có Meet | A bấm Yes | Sau khi trả lời xong, thẻ có nút "Tham gia Google Meet" mà không cần mở lại hội thoại | R-25 |
| AC-115 | Thư như AC-104, màn hình rộng 639 rồi 640 | A mở thư | Ở 639 cột phải nằm dưới cột trái; ở 640 hai cột nằm cạnh nhau | R-25 |
| AC-116 | Thư lời mời chưa được đồng bộ; lời mời không còn tìm thấy khi đồng bộ | A bấm Maybe | Dưới hàng nút hiện "Không thực hiện được. Hãy thử lại." | R-25 |
| AC-117 | Thư lời mời có tiêu đề, địa điểm và tên người tổ chức chứa thẻ img với onerror | A mở thư | Thẻ hiện đúng văn bản đó; không mã nào chạy | R-25, R-16 |
| AC-118 | Thư như AC-104; ghi câu trả lời đạt nhưng gửi thư trả lời lỗi | A bấm Yes | Dưới hàng nút hiện "Đã lưu, nhưng gửi lời mời lỗi" và nút "Gửi lại"; nút Yes ở trạng thái đã chọn | R-25, R-18 |
| AC-119 | Thư hủy (METHOD:CANCEL) của "Test attach file" | A mở thư | Thẻ có nhãn "Sự kiện đã bị hủy"; không có nút Yes, No, Maybe | R-25 |
| AC-120 | Thư như AC-104; Google Calendar trả lỗi khi đọc sự kiện | A mở thư | Thẻ vẫn hiện ngày giờ, tiêu đề từ lời mời, nút Yes, No, Maybe và chip tệp từ thư; không có nút Meet; thư vẫn mở được | R-25 |
| AC-121 | Thư lời mời "Test attach file" có nội dung gốc dài của Google | A mở thư | Dưới thẻ chỉ có nút "Hiện nội dung gốc", không thấy chữ "Join by phone"; bấm nút thì nội dung gốc hiện và nút thành "Ẩn nội dung gốc"; bấm lại thì ẩn | R-25 |
| AC-122 | Thư thường không phải lời mời | A mở thư | Nội dung thư hiện ngay, không có nút "Hiện nội dung gốc" | R-25 |
| AC-123 | Hội thoại có hai thư lời mời của cùng sự kiện; một thư lời mời khác có nội dung gốc rỗng | A bấm "Hiện nội dung gốc" ở thư thứ nhất; rồi rời hội thoại và mở lại | Chỉ thư thứ nhất hiện nội dung gốc, thư thứ hai vẫn thu gọn; mở lại thì cả hai thu gọn; thư có nội dung rỗng không có nút | R-25 |
| AC-124 | Sự kiện "Test attach file" A là khách, có Meet iik-cozj-jmf kèm số quay số và PIN, địa điểm, hai khách (A chưa trả lời, người tổ chức Yes), mô tả "tét attach file in drive", một tệp Drive | A mở chi tiết | Từ trên xuống: thanh trên có nút Đóng (✕) và không có Sửa, Hủy; tiêu đề; ngày giờ; dòng Meet có nút "Tham gia Google Meet" và mã; dòng địa điểm; dòng khách ghi "2 khách · 1 Yes · 1 đang chờ" rồi người tổ chức và khách; dòng mô tả; chip tệp; chân popup "Tham gia?" với Yes, No, Maybe theo thứ tự | R-28 |
| AC-125 | Sự kiện A là người tổ chức, không có Meet, không có địa điểm, mô tả hay tệp | A mở chi tiết | Thanh trên có Sửa, Hủy sự kiện và Đóng; không có dòng địa điểm, mô tả, tệp; không có chân "Tham gia?" | R-28 |
| AC-126 | Chế độ tối; lần lượt mở popup chi tiết, form sửa và hộp xác nhận hủy | Xem từng hộp thoại | Mỗi hộp thoại có nền #2c2822, viền 1px #3b352d, có bóng; lớp phủ phía sau rgb(0 0 0 / 60%); ở chế độ sáng nền hộp thoại vẫn #ffffff | R-28 |
| AC-127 | Popup như AC-124, A bấm Yes ở chân | Bấm Yes | Câu trả lời ghi như R-12; nút Yes ở trạng thái đã chọn | R-28, R-12 |
| AC-128 | Sự kiện có 4 khách: người tổ chức Yes, một khách No, một khách Maybe, A chưa trả lời | A mở chi tiết rồi bấm Yes | Trước khi bấm dòng đếm là "4 khách · 1 Yes · 1 No · 1 Maybe · 1 đang chờ"; sau khi bấm là "4 khách · 2 Yes · 1 No · 1 Maybe" | R-28 |
| AC-129 | Sự kiện có Meet nhưng không có số quay số và PIN | A mở chi tiết | Dòng Meet có nút "Tham gia Google Meet" và mã, không có dòng số quay số hay PIN | R-28 |
| AC-130 | A tạo sự kiện ở form | Bấm "Thêm tệp", chọn tệp "Agenda.pdf" trong Drive của A | Form có chip "Agenda.pdf" với nút gỡ; bấm gỡ thì chip mất | R-29 |
| AC-131 | A tạo sự kiện | Bấm "Thêm tệp", tải "bao-cao.xlsx" 2 MB từ máy | Tệp nằm trong Drive của A và form có chip "bao-cao.xlsx" | R-29 |
| AC-132 | A tạo sự kiện, khách k@example.com, gắn "Agenda.pdf" | Lưu | Sự kiện trên lịch có tệp "Agenda.pdf" với link Drive; thư mời gửi k@example.com mang tệp đó; k@example.com có quyền xem (reader) tệp, đọc lại thấy quyền đó, Google không gửi thư thông báo | R-29 |
| AC-133 | Form đã có 5 tệp | Xem nút "Thêm tệp"; lưu với 5 tệp; gửi trực tiếp yêu cầu lưu với 6 tệp | Nút bị khóa; lưu 5 tệp thành công; yêu cầu 6 tệp bị từ chối và không lưu | R-29 |
| AC-144 | Drive của A chưa có tệp nào | A bấm "Thêm tệp" | Hộp chọn hiện "Drive chưa có tệp nào" và vẫn có nút tải lên | R-29 |
| AC-146 | A tạo sự kiện có mô tả "Họp quý", khách k@example.com, gắn "Agenda.pdf" | Lưu | Mô tả trong thư mời gửi k@example.com có "Họp quý" rồi khối "Tệp đính kèm:" với dòng "Agenda.pdf: <link Drive>"; mô tả sự kiện lưu trên Google vẫn chỉ "Họp quý" | R-29 |
| AC-147 | Sự kiện đã gửi k@example.com, có "Agenda.pdf" | A thêm khách m@example.com và đổi tiêu đề rồi lưu | Thư cập nhật gửi k@example.com và thư mời gửi m@example.com đều có khối "Tệp đính kèm:" với "Agenda.pdf: <link Drive>" | R-29 |
| AC-148 | Sự kiện không có tệp | A tạo rồi sửa tiêu đề | Thư mời và thư cập nhật không có khối "Tệp đính kèm:" | R-29 |
| AC-149 | Sự kiện có "Agenda.pdf" đã gửi khách | A hủy sự kiện; riêng một lần khác thư mời gửi lỗi rồi A bấm "Gửi lại" | Thư hủy không có khối "Tệp đính kèm:"; thư gửi lại có khối đó | R-29, R-18 |
| AC-150 | Mô tả rỗng, không Meet, gắn "Agenda.pdf"; rồi mô tả "Họp quý" có Meet và "Agenda.pdf" | A lưu từng sự kiện | Ca đầu: mô tả thư chỉ có khối "Tệp đính kèm:"; ca sau: "Họp quý", dòng trống, link Meet, dòng trống, khối "Tệp đính kèm:" theo thứ tự đó; link Meet chỉ một lần | R-29, R-20 |
| AC-151 | Tên tệp "a<xuống dòng>b: https://x" hoặc tên rỗng, hoặc tên có dấu phẩy, chấm phẩy, gạch chéo ngược và dài hơn 75 byte; một tệp cũ có link ngoài Drive | A lưu sự kiện gắn các tệp đó | Mỗi tệp đúng một dòng (xuống dòng thành dấu cách; tên rỗng chỉ có link); đọc lại DESCRIPTION của iCalendar ra đúng khối; tệp link ngoài Drive không có trong khối; mô tả sự kiện lưu trên Google không có khối kể cả khi A sửa mô tả | R-29 |
| AC-145 | Thư gửi lỗi và Google từ chối cấp quyền cho k@example.com cùng lúc | A lưu sự kiện gắn "Agenda.pdf" | Form hiện "Đã lưu, nhưng gửi lời mời lỗi" với nút "Gửi lại" và "Đã lưu, nhưng chưa chia sẻ được tệp cho: k@example.com" với nút "Thử lại chia sẻ" | R-29, R-18 |
| AC-140 | Form đã có chip "Agenda.pdf" | Chọn lại "Agenda.pdf"; gửi trực tiếp yêu cầu lưu với cùng fileId hai lần | Form vẫn một chip; sự kiện lưu một tệp | R-29 |
| AC-141 | Sự kiện lặp hằng tuần có "Agenda.pdf" | A sửa "Lần này"; rồi gửi trực tiếp yêu cầu sửa scope=this có attachments | Form "Lần này" không có phần tệp; yêu cầu bị trả 422 | R-29 |
| AC-142 | Tệp lớn hơn giới hạn tải lên của Drive (SPEC-9) | A tải tệp đó trong hộp "Thêm tệp" | Hộp hiện câu lỗi quá cỡ của Drive; form không có chip mới, các trường khác giữ nguyên | R-29 |
| AC-143 | Kết quả một phần với k@example.com; trước khi thử lại, A gỡ k@example.com và thêm m@example.com | Bấm "Thử lại chia sẻ" hai lần liên tiếp | Chỉ một yêu cầu được gửi; m@example.com được cấp quyền, k@example.com không được cấp | R-29 |
| AC-134 | Tệp thuộc Drive của alias B | A gửi yêu cầu lưu sự kiện gắn tệp đó | Server từ chối như tệp không tồn tại; không có sự kiện nào được tạo | R-29 |
| AC-135 | Khách gồm k@example.com và alias C cùng hub với A | A lưu sự kiện gắn "Agenda.pdf" | k@example.com có quyền xem; C không được cấp quyền và form không báo lỗi | R-29 |
| AC-136 | Google từ chối cấp quyền cho k@example.com | A lưu sự kiện gắn "Agenda.pdf" | Sự kiện có trên lịch, thư mời đã gửi; form báo "Đã lưu, nhưng chưa chia sẻ được tệp cho: k@example.com" và nút "Thử lại chia sẻ"; bấm lại khi Google đã nhận thì báo xong | R-29 |
| AC-137 | Sự kiện có "Agenda.pdf", khách k@example.com | A sửa: thêm khách m@example.com | m@example.com được cấp quyền xem "Agenda.pdf" | R-29 |
| AC-138 | Sự kiện có "Agenda.pdf", khách k@example.com đã có quyền xem | A sửa: gỡ tệp "Agenda.pdf" | Sự kiện không còn tệp; quyền xem của k@example.com với tệp vẫn còn | R-29 |
| AC-139 | B là khách của sự kiện do A tổ chức | B mở chi tiết | B không thấy form sửa và không gắn được tệp (R-03) | R-29, R-03 |

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Hiệu năng | p95 thời gian phản hồi xem lịch tuần, tới gấp ba số người dùng ra mắt | ≤ 2 giây | SRC-1#L333 |
| N-02 | Sẵn sàng | phần trăm thời gian lịch dùng được mỗi tháng | ≥ 99,5% | SRC-1#L352 |
| N-03 | Kiểm tra định kỳ | thời gian giữa hai lần health check liệt kê lịch của mỗi hub | ≤ 15 phút | SRC-1#L370 |
| N-04 | Hiệu năng | p95 thời gian phản hồi mở thư có thẻ lời mời lịch (tới khi thư và thẻ hiện) | ≤ 2 giây | SRC-135#L26, SRC-135#L32 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |
| AS-01 | Mọi alias của pha này đã là Google Group theo SPEC-2/R-05, nên lời mời nội bộ giữ đúng địa chỉ alias (SRC-1#L406) | đối chiếu danh sách alias với Directory trước khi phát hành |
| AS-02 | Hộp thư hub đã được tắt tự thêm lời mời, vì app bỏ qua lịch riêng của hub (SRC-1#L407) | checklist cài đặt hub của Workspace admin |

## 11. Out of scope

- Tạo địa chỉ alias dạng group và chuyển plain alias sang group: SPEC-2/R-05 và module chuyển đổi (SRC-1#L167, SRC-1#L360).
- Đồng bộ lời mời nền định kỳ (SRC-1#L163): pha sau (SRC-48#L22).
- Họp Meet truy cập mở (SRC-1#L174): pha sau; pha này ẩn tùy chọn và hiện hướng dẫn cho admin (R-24, SRC-48#L26).

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-11-05 | Claude | Outline từ BRIEF-1 và SRC-1; áp câu trả lời SRC-48 (sự kiện lặp và Meet thuộc pha này, SRC-48#L24) |
| 0.1.0 | 2026-11-05 | HoaNguyen | Approved as an outline (scope baseline) |
| 0.2.0 | 2026-11-05 | Claude | Detail: lưới trạng thái, bảng quyết định R-06, R-12, R-15, R-17, luồng lỗi, F-06, 75 AC |
| 0.2.0 | 2026-11-05 | Claude | Gộp review specs/review/SPEC-8-0.2.0.md và SRC-49 (R-26) |
| 0.2.0 | 2026-11-05 | HoaNguyen | Approved revision of 0.1.0 (minor): detail: acceptance criteria and decision tables; detailed: depth full |
| 0.2.1 | 2026-11-06 | HoaNguyen | Approved revision of 0.2.0 (patch): trích SRC-62 thay SRC-39 đã bị thay thế (SRC-61#L26); review skipped: chỉ đổi mã màu và trích dẫn sang SRC-62 (SRC-61), hành vi không đổi |
| 0.2.2 | 2026-11-07 | HoaNguyen | Approved revision of 0.2.1 (patch): đổi trích dẫn SRC-62 sang SRC-78 (SRC-62 superseded), nghĩa không đổi; review skipped: chỉ đổi trích dẫn SRC-62 sang SRC-78; màu accent theo SRC-78#L40 |
| 0.3.0 | 2026-11-18 | HoaNguyen | Approved revision of 0.2.2 (minor): Đính kèm sự kiện, Meet trong địa điểm (SRC-87#L22, SRC-87#L23, SRC-88) |
| 1.0.0 | 2026-11-18 | HoaNguyen | Approved revision of 0.3.0 (major): Thẻ lời mời đầu thư hai cột có Yes/Maybe/No trong thư (SRC-94, SRC-95, SRC-96) |
| 2.0.0 | 2026-11-18 | HoaNguyen | Approved revision of 1.0.0 (major): Thư có thẻ lời mời thu gọn nội dung gốc (SRC-98) |
| 2.1.0 | 2026-11-18 | HoaNguyen | Approved revision of 2.0.0 (minor): Bố cục popup chi tiết sự kiện như Google Calendar, popup nổi rõ ở chế độ tối (SRC-100) |
| 2.2.0 | 2026-11-19 | HoaNguyen | Approved revision of 2.1.0 (minor): Gắn tệp Drive khi tạo, sửa sự kiện, tự chia sẻ cho khách (SRC-102, SRC-103) |
| 2.3.0 | 2026-11-20 | HoaNguyen | Approved revision of 2.2.0 (minor): link tệp Drive trong mô tả thư mời (SRC-107) |
| 2.4.0 | 2026-11-30 | HoaNguyen | Approved revision of 2.3.0 (minor): thêm N-04: p95 mở thư lời mời lịch ≤ 2 giây (SRC-135); review skipped: chỉ thêm NFR N-04, không đổi rule hay quyền |
| 2.4.1 | 2026-11-30 | HoaNguyen | Approved revision of 2.4.0 (patch): repin BRIEF-1 1.1.0 (K-31 thêm chữ ký, SRC-144); nội dung không đổi; review skipped: patch chỉ repin BRIEF-1 1.1.0, nội dung không đổi |
| 2.5.0 | 2026-12-01 | Claude | Design system 1.4 hướng A: đổi trích dẫn SRC-78 sang SRC-149 (banner lỗi lịch, SRC-149#L66); không hàng nào mô tả khung ba cột nên không đổi hành vi (SRC-149#L68) |
| 2.5.0 | 2026-12-01 | HoaNguyen | Approved revision of 2.4.1 (minor): Giao diện theo design system 1.4 hướng A (SRC-149, SRC-148); review skipped: chỉ đổi trích dẫn SRC-78 sang SRC-149 |
| 2.6.0 | 2026-12-07 | Claude | Đổi trích SRC-149 sang SRC-158 (design 1.5, SRC-157#L18); giá trị đổi: không có, banner lỗi lịch vẫn nền danger-soft, giữ dữ liệu, nút Thử lại (SRC-158#L69); không hàng nào nêu bán kính, chiều cao hàng, màu hay bóng nên chỉ đổi trích |
| 2.6.0 | 2026-12-07 | HoaNguyen | Approved revision of 2.5.0 (minor): design 1.5 hướng B: thay SRC-149 bằng SRC-158 (SRC-157#L18); đổi trích dẫn; review skipped: SPEC-8/9, DSN-2/4 chỉ đổi theo design system 1.5, nội dung hành vi không đổi |
| 2.7.0 | 2026-12-07 | Claude | R-28 và AC-126: hộp thoại tối nền surface-raised #2c2822, viền #3b352d, thay #2a2b2b và #3a3b3b còn sót từ 1.4; khớp mã và SPEC-5/AC-69 (SRC-160#L18) |
| 2.7.0 | 2026-12-07 | HoaNguyen | Approved revision of 2.6.0 (minor): R-28, AC-126: hộp thoại tối nền #2c2822 viền #3b352d theo mã và SPEC-5/AC-69 (SRC-160); review skipped: sửa R-28 và AC-126 hộp thoại tối cho khớp mã và SPEC-5/AC-69, theo SRC-160 |
