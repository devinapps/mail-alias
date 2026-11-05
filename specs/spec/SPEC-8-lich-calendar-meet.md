---
id: SPEC-8
title: Lịch (Calendar & Meet)
version: 0.1.0
status: approved
owner: HoaNguyen
flow: project
depth: outline
risk: high
review:
parent: [BRIEF-1@1.0.0]
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-05
approved_hash: sha256:3f651f27acbc15d3f49af30e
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

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Mỗi alias có đúng một lịch alias trên hub của nó, tạo lúc cấp phát alias (SPEC-2/R-04); lần đầu alias mở Calendar mà chưa có lịch thì app tạo bù; app không bao giờ đọc hay ghi lịch riêng của hộp thư hub | SRC-1#L148, SRC-48#L20 |
| R-02 | Chỉ alias đã đăng nhập dùng được chức năng lịch; admin bị từ chối; server tự chọn lịch theo alias đăng nhập, không theo bất cứ gì trình duyệt gửi; đối tượng không thuộc alias trả 404 như không tồn tại | SRC-1#L271, SRC-1#L318 |
| R-03 | Chỉ alias tổ chức sự kiện được sửa, hủy hay đổi link Meet của nó; sửa chỉ đổi tiêu đề, thời gian, khách, địa điểm, mô tả, link Meet | SRC-1#L272 |
| R-04 | Khách thấy alias là người tổ chức, người gửi và địa chỉ trả lời, không bao giờ thấy hộp thư hub | SRC-1#L43, SRC-1#L157 |
| R-05 | Lưu sự kiện bị từ chối kèm thông báo rõ khi thiếu tiêu đề, start hoặc end, hoặc end trước start | SRC-1#L152 |
| R-06 | App tự gửi mọi lời mời, cập nhật, phản hồi và lệnh hủy từ địa chỉ alias dạng iCalendar chuẩn (RFC 5545) mà Gmail, Outlook, Apple Mail hiện nút Accept/Decline; mọi lệnh ghi lịch yêu cầu Google không gửi thông báo; không gửi khi alias không có send-as trên hub; sửa sự kiện mời khách mới thêm và gửi hủy cho khách bị bỏ; hủy sự kiện cần xác nhận và gửi hủy cho mọi khách trước khi xóa | SRC-1#L153, SRC-1#L154, SRC-1#L156, SRC-1#L157, SRC-1#L404, SRC-1#L405 |
| R-07 | Cập nhật và hủy gửi theo danh sách khách app tự giữ; thư lịch không bao giờ gửi tới chính alias, hộp thư hub hay địa chỉ nội bộ của lịch | SRC-1#L155, SRC-1#L409 |
| R-08 | Lời mời gửi tới alias (To hoặc Cc) được import, không tạo lại: lời mời mới hay bản sửa tạo hoặc cập nhật sự kiện, phản hồi của khách chỉ đổi câu trả lời của khách đó, lệnh hủy gỡ sự kiện; đọc được lời mời của Google Calendar, Outlook và Apple Calendar ở mọi vị trí trong thư, mỗi sự kiện tính một lần mỗi thư | SRC-1#L159, SRC-1#L162, SRC-1#L410, SRC-1#L414 |
| R-09 | Chỉ tìm lời mời của alias trong Inbox và Spam của hub, chỉ trong thư gửi tới alias đó có dữ liệu lịch; từ chối tìm khi alias rỗng hoặc không rõ; lời mời trong Spam vẫn import và được đánh dấu cho người dùng | SRC-1#L273, SRC-1#L403 |
| R-10 | Lời mời đã áp được ghi riêng theo alias: đồng bộ lặp lại không import trùng, và mọi alias có tên trong cùng một thư đều nhận sự kiện | SRC-1#L160, SRC-1#L409 |
| R-11 | Một lời mời lỗi không dừng lượt đồng bộ; lỗi tạm được thử lại ở lượt sau; lời mời không bao giờ áp được thì để riêng, không báo lại; thư không đọc được dữ liệu lịch phải được báo, không đánh dấu là xong | SRC-1#L339, SRC-1#L414 |
| R-12 | Alias trả lời Yes, Maybe hoặc No chỉ trên lời mời mà nó là khách; câu trả lời ghi trên lịch và được đọc lại trước khi báo thành công, kể cả khi người tổ chức là alias khác cùng hub; câu trả lời của khách khác giữ nguyên; người tổ chức nhận thư trả lời từ alias chỉ nêu alias và câu trả lời | SRC-1#L164, SRC-1#L340, SRC-1#L411 |
| R-13 | Sự kiện lặp, nhận hay tạo, hiện ở mọi ngày diễn ra; sửa hay hủy một lần lặp chỉ ảnh hưởng lần đó; alias tạo và sửa được sự kiện lặp theo ngày, tuần, tháng, kết thúc theo ngày hoặc số lần | SRC-1#L168, SRC-1#L169, SRC-1#L417 |
| R-14 | Mọi lịch và sự kiện lưu với múi giờ công ty đặt rõ, không dựa vào mặc định của hub; mọi thời gian hiển thị theo múi giờ công ty với quy tắc giờ mùa hè, bất kể thiết bị người xem | SRC-1#L165, SRC-1#L484 |
| R-15 | Thời gian lời mời nhận được: chỉ có ngày là cả ngày, giờ UTC giữ UTC, múi giờ có tên giữ múi giờ đó (tên Windows ánh xạ sang IANA), không có hoặc không biết múi giờ thì dùng múi giờ công ty | SRC-1#L166, SRC-1#L416 |
| R-16 | Mọi giá trị đến từ lời mời (tiêu đề, địa điểm, mô tả, tên và địa chỉ người tổ chức và khách) hiển thị dạng văn bản thuần, không bao giờ là markup | SRC-1#L274 |
| R-17 | Link họp và link quay số từ dữ liệu sự kiện không bao giờ dùng nguyên: chỉ nhận mã cuộc họp từ link https có host đúng meet.google.com hoặc mã trần, dựng link mới từ mã; link quay số chỉ từ chữ số | SRC-1#L275 |
| R-18 | Thay đổi sự kiện hay RSVP đã lưu mà thư gửi lỗi thì báo kết quả một phần, khác thành công, và cho người dùng gửi lại thư đó | SRC-1#L158 |
| R-19 | Đồng bộ lời mời chạy khi alias mở lịch, khi bấm Refresh và khi tab lịch hiện lại, rồi hiện tóm tắt ngắn; chuyển tuần chỉ đọc lịch, không đồng bộ. Đồng bộ nền định kỳ không thuộc pha này. | SRC-1#L161, SRC-1#L415, SRC-48#L22 |
| R-20 | Alias tổ chức thêm được link Meet khi tạo sự kiện (lấy link trước khi gửi lời mời), thêm vào sự kiện có sẵn hoặc gỡ sau khi xác nhận; kết quả được đọc lại; sự kiện đã có link thì trả lại link đó; Google từ chối tạo thì báo chờ rồi thử lại và để sự kiện nguyên; không gửi thư khi link còn đang chờ | SRC-1#L170, SRC-1#L171, SRC-1#L419, SRC-1#L420 |
| R-21 | Lời mời nhận được giữ link Meet của người tổ chức; app không tạo cuộc họp riêng cho sự kiện của người khác; sự kiện có Meet hiện nút Join, mã cuộc họp, số quay số và PIN khi có, và ghi chú khách không có tài khoản Google có thể phải được cho vào | SRC-1#L172, SRC-1#L173, SRC-1#L418 |
| R-22 | Sự kiện đã hủy coi như không tồn tại ở mọi nơi: không hiện, không sửa, không gửi thư cho khách lần nữa | SRC-1#L154, SRC-1#L412 |
| R-23 | Lịch xem theo tuần (thứ Hai tới Chủ nhật, lưới giờ, dòng cả ngày, đánh dấu hôm nay với vạch giờ hiện tại, trước/sau/hôm nay, bấm ô trống để tạo), ngày và tháng (giữ ngày đang chọn, "+N more" khi không vừa); sự kiện chồng nhau đặt cạnh nhau, sự kiện rất ngắn vẫn bấm được, sự kiện nhiều ngày hay qua đêm vẽ ở mọi ngày | SRC-1#L149, SRC-1#L150, SRC-1#L151 |
| R-24 | Tùy chọn họp Meet truy cập mở được ẩn; app hiện hướng dẫn các bước admin cần làm | SRC-1#L174, SRC-48#L26 |
| R-25 | Thư lời mời trong màn hình mail hiện thẻ "Đây là lời mời họp" kèm link mở sự kiện trên lịch; trả lời Yes, Maybe, No làm ở lịch | SRC-48#L28 |

## 6. Permissions

| Code | Action | BRIEF-1/A-01 | BRIEF-1/A-02 | BRIEF-1/A-04 |
| --- | --- | --- | --- | --- |
| P-01 | Xem lịch alias của mình | R-02 | N | N |
| P-02 | Tạo sự kiện | R-02 | N | N |
| P-03 | Sửa, hủy, đổi link Meet của sự kiện | R-03 | N | N |
| P-04 | Trả lời lời mời (RSVP) | R-12 | N | N |
| P-05 | Đồng bộ lời mời | R-02 | N | N |
| P-06 | Gửi lời mời tới alias | N | N | Y |

## 7. Flows

### F-01 Tạo sự kiện và mời khách

1. Alias user bấm ô trống trên lưới tuần hoặc nút tạo, nhập tiêu đề, thời gian, khách, địa điểm, mô tả (R-23).
2. App kiểm dữ liệu; thiếu hoặc sai thì báo rõ và không lưu (R-05).
3. App lưu sự kiện trên lịch alias với múi giờ công ty, không để Google gửi thông báo (R-14, R-06).
4. App gửi lời mời từ alias tới từng khách; người dùng thấy sự kiện trên lưới (R-06, R-04).
5. Đường lỗi: thư gửi lỗi thì người dùng thấy kết quả một phần và nút gửi lại (R-18).

### F-02 Sửa hoặc hủy sự kiện

1. Người tổ chức mở sự kiện và sửa; alias khác không thấy nút sửa và server từ chối (R-03).
2. App gửi bản sửa tới khách, mời khách mới, gửi hủy cho khách bị bỏ (R-06, R-07).
3. Hủy: người dùng xác nhận, thấy số khách sẽ được báo và từ địa chỉ nào; app gửi hủy rồi gỡ sự kiện (X-01, R-06, R-22).

### F-03 Nhận lời mời

1. Alias mở lịch, bấm Refresh hoặc quay lại tab; app đồng bộ lời mời (R-19).
2. App tìm thư gửi tới alias trong Inbox và Spam của hub, áp lời mời mới, bản sửa, phản hồi, lệnh hủy (R-09, R-08, X-03).
3. Người dùng thấy tóm tắt lượt đồng bộ; lời mời từ Spam được đánh dấu (R-19, R-09).
4. Đường lỗi: một lời mời lỗi không dừng lượt; lỗi tạm thử lại sau; lời mời hỏng để riêng (R-11, X-04, X-06).

### F-04 Trả lời lời mời

1. Alias chọn Yes, Maybe hoặc No trên lời mời mà nó là khách (R-12).
2. App ghi câu trả lời, đọc lại, rồi gửi thư trả lời từ alias tới người tổ chức (R-12, R-06).
3. Đường lỗi: thư lỗi thì báo kết quả một phần (R-18).

### F-05 Thêm link Meet

1. Người tổ chức chọn thêm Meet khi tạo hoặc trên sự kiện có sẵn (R-20).
2. App lấy link, đọc lại, rồi nhắc gửi cập nhật cho khách (R-20).
3. Đường lỗi: Google từ chối vì giới hạn tần suất thì người dùng thấy thông báo chờ và thử lại, sự kiện giữ nguyên (R-20).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Hiệu năng | p95 thời gian phản hồi xem lịch tuần, tới gấp ba số người dùng ra mắt | ≤ 2 giây | SRC-1#L333 |
| N-02 | Sẵn sàng | phần trăm thời gian lịch dùng được mỗi tháng | ≥ 99,5% | SRC-1#L352 |
| N-03 | Kiểm tra định kỳ | thời gian giữa hai lần health check liệt kê lịch của mỗi hub | ≤ 15 phút | SRC-1#L370 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |
| AS-01 | Mọi alias của pha này đã là Google Group theo SPEC-2/R-05, nên lời mời nội bộ giữ đúng địa chỉ alias (SRC-1#L406) | đối chiếu danh sách alias với Directory trước khi phát hành |
| AS-02 | Hộp thư hub đã được tắt tự thêm lời mời, vì app bỏ qua lịch riêng của hub (SRC-1#L407) | checklist cài đặt hub của Workspace admin |

## 11. Out of scope

- Tạo địa chỉ alias dạng group và chuyển plain alias sang group: SPEC-2/R-05 và module chuyển đổi (SRC-1#L167, SRC-1#L360).
- Đồng bộ lời mời nền định kỳ (SRC-1#L163): pha sau (SRC-48#L22).
- Họp Meet truy cập mở (SRC-1#L174): pha sau; pha này ẩn tùy chọn và hiện hướng dẫn cho admin (R-24, SRC-48#L26).
- Trả lời lời mời ngay trong màn hình mail: không làm; mail chỉ hiện thẻ lời mời dẫn tới lịch (R-25, SRC-48#L28).

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-11-05 | Claude | Outline từ BRIEF-1 và SRC-1; áp câu trả lời SRC-48 (sự kiện lặp và Meet thuộc pha này, SRC-48#L24) |
| 0.1.0 | 2026-11-05 | HoaNguyen | Approved as an outline (scope baseline) |
