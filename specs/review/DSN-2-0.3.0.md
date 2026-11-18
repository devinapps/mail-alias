---
reviewer: codex
model: gpt-6-sol (config.toml)
rules: sha256:8b2afb3d2d66
date: 2026-11-18
review_of: DSN-2
version: 0.3.0
reviewed_hash: sha256:499cdb45bd6134cfb018a435
---

# Review DSN-2 0.3.0

- Reviewer: codex (codex-cli 0.169.0-alpha.11.1), model gpt-6-sol (config.toml), bộ luật sha256:8b2afb3d2d66
- Ngày: 2026-11-18
- Kết quả: **cần sửa**

## Tệp đã đọc

- specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md
- specs/spec/SPEC-8-lich-calendar-meet.rev.md
- specs/brief/BRIEF-1-alias-mail-app.md
- specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md
- specs/src/SRC-94-owner-yeu-cau-2026-11-18-bo-cuc-the-loi-moi-va-d.md
- specs/src/SRC-95-mockup-spec-5-spec-8-the-loi-moi-dau-thu.md
- specs/src/SRC-96-owner-answers-2026-11-18-chon-phuong-an-b-cua-mo.md
- specs/src/SRC-78-design-system-mail-alias-1-3-che-do-toi.md
- specs/src/SRC-1-alias-mail-app-product-requirements-v2-google-sh.md
- specs/src/SRC-51-owner-answers-2026-11-05-spec-8-review-round.md
- specs/src/SRC-39-design-system-mail-alias-1-1-lam-moi-phan-nhin.md
- specs/src/SRC-52-owner-answers-2026-11-05-dsn-2-decisions.md
- specs/src/SRC-48-owner-answers-2026-11-05-spec-8.md
- specs/src/SRC-90-kiem-production-2026-11-18-loi-moi-google-co-mee.md
- specs/src/SRC-62-design-system-mail-alias-1-2-mau-theo-logo.md
- specs/src/SRC-61-owner-doi-mau-giao-dien-theo-logo-inapps.md
- specs/src/SRC-87-phan-hoi-kiem-thu-2026-11-18-invitation-dinh-kem.md
- specs/src/SRC-88-owner-answers-2026-11-18-src-87-invitation-dinh-.md
- specs/src/SRC-49-owner-answers-2026-11-05-spec-8-calendar-screen-.md
- specs/src/SRC-89-owner-answers-2026-11-18-phat-hien-review-change.md
- ../../../../../.claude/plugins/cache/skyline-plugin/skyline-guard/0.12.0/reference/spec-logic.md

## Phát hiện

| Mục | Vị trí | Loại | Phát hiện | Tình huống bác bỏ | Câu hỏi / cách giải quyết |
| --- | --- | --- | --- | --- | --- |
| RZ-25 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:106` | 3 Contradiction | RZ-25 hiện Yes/Maybe/No khi `event` là null, trong khi SPEC-8/R-25 chỉ cho hiện khi alias là khách và không là người tổ chức; SRC-94#L25 chỉ nói “sự kiện chưa có trên lịch thì đồng bộ trước”. | inference: Alias mở thư mời của sự kiện mình tổ chức trước khi đồng bộ, thấy nút RSVP, rồi bấm và nhận 403; AC-108 chỉ thử khi đã biết người tổ chức. | Khi chưa xác định được vai trò vì sự kiện chưa có trên lịch, thẻ phải ẩn nút RSVP hay xác định vai trò trước khi hiện? |
| RZ-25 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:106` | 2 Missing path | Thẻ chỉ dùng `myResponse` sau API-06 mà không xử lý `outcome: partial`, dù SRC-1#L158 yêu cầu báo kết quả một phần và cho gửi lại khi RSVP đã lưu nhưng thư lỗi. | inference: A bấm Yes, lịch ghi accepted nhưng thư REPLY lỗi; thẻ hiện Yes đã chọn mà không báo lỗi gửi thư hay có nút Gửi lại; AC-109 chỉ thử API trả lỗi. | Khi RSVP trên thẻ đã lưu nhưng thư trả lời gửi lỗi, thẻ hiện thông báo kết quả một phần và nút Gửi lại ở đâu? |
| API-11 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:76` | 1 Unsupported | API-11 chỉ tạo `invitation` cho phần `text/calendar`, hẹp hơn yêu cầu đọc dữ liệu lịch ở mọi vị trí và định dạng trong SRC-1#L162 và các phần `application/ics` hoặc tệp `.ics` được SPEC-5/R-21 ghi tại dòng 111. | inference: Thư Outlook chỉ có tệp `application/ics` mở được ở khu đính kèm nhưng không có thẻ lời mời hoặc RSVP; chưa có AC cho ca này. | Thẻ lời mời có phải nhận cả `application/ics` và tệp `.ics` không có phần `text/calendar`? |
| RZ-08 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:89` | 3 Contradiction | RZ-08 nói `CANCEL → xóa sự kiện khớp iCalUID`, trong khi SRC-1#L417 yêu cầu hủy riêng lần lặp khớp UID và ngày diễn ra, và SPEC-8/AC-42 thử đúng trường hợp này. | inference: `CANCEL` có `RECURRENCE-ID` cho lần thứ hai của chuỗi bốn tuần có thể xóa cả chuỗi thay vì chỉ ngày thứ hai. | Với `CANCEL` có `RECURRENCE-ID`, DSN phải định vị và hủy instance bằng khóa nào để giữ các lần còn lại? |
| DM-15 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:59` | 5 Ambiguity | Schema `calendar_pending_email` không liệt kê UID, SEQUENCE hay nội dung tại thời điểm gửi lỗi dù cùng dòng nói thư hủy dựng lại từ UID và SEQUENCE “lưu kèm”; SRC-1#L158 yêu cầu gửi lại chính thư bị lỗi. | inference: A sửa sự kiện lần hai trước khi gửi lại thư cập nhật lỗi của lần một, hoặc sự kiện đã bị xóa trước khi gửi lại thư hủy; dữ liệu hiện tại không đủ để chứng minh thư gửi lại đúng phiên bản, và AC-54 không thử ca đó. | Bản ghi chờ cần lưu chính xác những trường nào của phiên bản thư bị lỗi để gửi lại đúng nội dung sau một thay đổi tiếp theo hoặc sau khi xóa sự kiện? |
| API-11 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:76` | 2 Missing path | API-11 và RZ-25 không phân biệt thư `CANCEL` với lời mời đang hiệu lực, dù SPEC-8/T-05 dòng 36 gồm cả lệnh hủy và R-22 dòng 112 coi sự kiện hủy như không tồn tại. | inference: A mở thư hủy sau đồng bộ; `event` là null nên RZ-25 hiện Yes/Maybe/No và “Mở trên lịch” cho cuộc họp đã hủy; không có AC cho trạng thái thẻ này. | Thư `CANCEL` có thẻ lời mời không; nếu có thì thẻ hiển thị trạng thái và hành động nào? |
| API-10 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:75` | 4 Hidden decision | API-10 tự chọn header `Date` làm ngày mở lịch khi không đọc được `DTSTART`, trong khi SRC-51#L26 chỉ yêu cầu “mở lịch đúng ngày đó” mà không chọn ngày gửi thư làm giá trị thay thế. | inference: Thư gửi ngày 18/11 cho cuộc họp 19/11 có ICS hỏng sẽ mở lịch ngày 18/11; AC-94 không đặt ngày gửi và ngày họp khác nhau. | Khi không đọc được `DTSTART`, “đúng ngày đó” là ngày nào, hay thẻ phải báo không xác định được ngày? |
| AC-104 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:315` | 6 Weak AC | AC-104 đòi nút Meet và chip tệp nhưng Given không nói sự kiện đã đồng bộ, trong khi API-11 dòng 76 chỉ lấy cả hai từ sự kiện đã có trên lịch và SPEC-5/R-20 dòng 110 cũng đặt điều kiện này. | inference: A mở thư “Test attach file” trước lần đồng bộ đầu; theo API-11, nút Meet và chip vắng mặt dù Then của AC-104 đòi cả hai. | AC-104 giả định sự kiện đã có trên lịch, hay thẻ phải lấy Meet và tệp trực tiếp từ lời mời trước khi đồng bộ? |
| R-06 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:144` | 1 Unsupported | Dòng quyết định `không send-as` chặn lưu cả khi không có khách, vượt SRC-51#L21–L22 vốn chỉ trả lời ca “tạo sự kiện có khách”; RZ-06 dòng 87 lại chỉ kiểm trước thao tác sẽ gửi thư. | inference: Alias chưa có send-as tạo sự kiện cá nhân với `guests=[]`; bảng SPEC nói không lưu, DSN cho phép lưu, còn AC-13 chỉ có một khách. | Alias chưa có send-as có được tạo sự kiện không có khách hay không? |
| RZ-20 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:101` | 7 Layer leak | RZ-20 quyết định xóa sự kiện vừa tạo nếu Meet chưa có link, trong khi SRC-1#L170 chỉ yêu cầu không gửi lời mời và cho thử lại; SPEC-8/AC-58 cũng không xác định sự kiện được giữ hay xóa. | inference: Google tạo sự kiện thành công nhưng link Meet chờ quá 10 giây; thao tác xóa thất bại hoặc người dùng thử lại có thể tạo sự kiện trùng. | Khi tạo sự kiện có Meet mà chưa lấy được link, chủ dự án muốn giữ sự kiện ở trạng thái chưa gửi hay xóa nó trước khi báo lỗi? |
| RZ-11 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:92` | 1 Unsupported | RZ-11 dừng sớm cả lượt khi một thư gặp 401 hoặc 403, khác SRC-1#L339: “keep processing a sync when one invitation fails”; nguồn không nêu ngoại lệ cho hai mã lỗi này. | inference: Thư thứ hai gặp 403 nhưng thư thứ ba hợp lệ; lượt dừng trước khi nhập thư thứ ba, trong khi AC-31 chỉ thử thư hỏng dữ liệu. | 401 hoặc 403 khi xử lý một thư có được dừng cả lượt đồng bộ không, và người dùng thấy kết quả nào? |
| R-25 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:116` | 8 Missing screen state | SRC-96#L20–L21 chấp nhận khung xám khi đọc sự kiện, nhưng AC-104 tới AC-110 không thử trạng thái đang tải hoặc lỗi đọc sự kiện trong khi nội dung thư đã có. | inference: API tra sự kiện chậm hoặc lỗi sau khi thư đã tải; thẻ có thể biến mất, giữ skeleton vô hạn hoặc che nội dung thư gốc. | Trong lúc tra sự kiện và khi tra lỗi, thẻ cùng nội dung thư gốc phải hiện chính xác thế nào? |
| AC-105 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:316` | 8 Missing screen state | AC-105 kiểm bề rộng 375 với dữ liệu ngắn của AC-104 nhưng không kiểm tiêu đề, địa điểm hoặc tên người tổ chức dài trong thẻ; SRC-95#L50 chỉ mô tả cách xếp cột. | inference: Địa điểm hoặc tiêu đề là một chuỗi dài không có khoảng trắng; thẻ có thể vượt khung nhìn dù AC-105 vẫn đạt với mẫu ngắn. | Ở bề rộng 375, thẻ phải cắt dòng, rút gọn hay cuộn trong thẻ đối với tiêu đề và địa điểm dài? |

## Ba điểm hàng đầu

- RZ-25: nút RSVP xuất hiện khi chưa biết alias là khách hay người tổ chức; cần chốt cả trạng thái thư hủy.
- RZ-25: RSVP lưu thành công nhưng gửi REPLY lỗi không được thẻ báo kết quả một phần hoặc cho gửi lại.
- API-11: thư chỉ có `application/ics` hoặc tệp `.ics` có thể không được nhận là lời mời.

## Chưa kiểm

- Không chạy hệ thống, fixture hoặc test; đây là review chỉ đọc tài liệu.
- Không kiểm ảnh gốc được mô tả trong SRC-94.

## Bị loại

0 finding thiếu path:line hợp lệ. Đầu ra thô: `/Users/honda/.skyline-guard/reports/mailalias/2026-11-18-codex-DSN-2-0.3.0.raw.log`

## Cách giải quyết (Codex và reviewer Claude)

| Mục | Phát hiện | Cách giải quyết |
| --- | --- | --- |
| RZ-25 | Hiện nút khi `event` null, chưa xét người tổ chức | `organizerIsAlias` theo ORGANIZER (SRC-97#L18) |
| RZ-25 | Không xử lý `outcome: partial` | Kết quả một phần và Gửi lại (API-07) như RZ-18 |
| API-11 | Thư CANCEL | `cancelled` cho METHOD:CANCEL |
| API-11 | Bỏ tệp trùng với đính kèm thật không có trong spec | Đã bỏ |
| RZ-25 | Ngưỡng 640px không có trong spec | SPEC-8/R-25 chốt dưới 640px (SRC-97#L24) |
| API-11 | Chỉ phần text/calendar | Giữ như API-11 đã duyệt (hasCalendarPart nhận cả application/ics và .ics); ngoài phạm vi |
| Mục khác | Không đổi trong revision | Ngoài phạm vi change SRC-94 |
