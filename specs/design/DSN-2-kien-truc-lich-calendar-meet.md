---
id: DSN-2
title: Kiến trúc Lịch (Calendar & Meet)
version: 0.11.1
status: approved
owner: HoaNguyen
risk: high
review:
parent: [SPEC-8@2.7.0]
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-07
approved_hash: sha256:b76b5c121e17f3e2c285bf97
---

# DSN-2: Kiến trúc Lịch (Calendar & Meet)

<!-- Skyline DESIGN: how the SPEC is built. Every rule of the parent SPEC gets an RZ row, every data field a DM row. Decisions list options; the owner chooses and the choice cites the owner's words (SRC). -->

## 1. Scope

Kiến trúc cho module Lịch của SPEC-8, xây trên nền DSN-1: dùng lại danh tính Google không key và token theo scope (DSN-1/CMP-05), đường gửi thư bằng send-as của Mail (DSN-1/CMP-06), guard phiên, vai trò và cô lập (DSN-1/CMP-14), PostgreSQL và migration (DSN-1/CMP-15), bước cấp phát `calendar` (DSN-1/CMP-04, DSN-1/RZ-25). Thay bản hoãn `DeferredWorkspacePreparer` của bước `calendar` bằng bản gọi Google thật; bước `drive_folder` vẫn hoãn (thuộc SPEC Drive).

## 2. Components

| Code | Component | Responsibility | Path |
| --- | --- | --- | --- |
| CMP-01 | Calendar API | Controller và service lịch: đọc khoảng thời gian, chi tiết, tạo, sửa, hủy, RSVP, gửi lại, Meet; chọn lịch từ alias đăng nhập; kiểm người tổ chức và khách | apps/api/src/calendar |
| CMP-02 | Alias calendar store | Gắn lịch với alias, tạo lịch khi cấp phát và tạo bù khi mở lần đầu hoặc lịch đã mất | apps/api/src/calendar/alias-calendar |
| CMP-03 | Invitation sync | Tìm lời mời của một alias trong Inbox và Spam của hub, áp vào lịch, ghi bản ghi đã áp, trả tóm tắt; một lượt mỗi alias tại một thời điểm | apps/api/src/calendar/sync |
| CMP-04 | iCalendar codec | Đọc phần text/calendar ở mọi độ sâu của thư (Google, Outlook, Apple), dựng thư iCalendar RFC 5545 (REQUEST, CANCEL, REPLY) kèm phần văn bản | apps/api/src/calendar/ical |
| CMP-05 | Time zone mapper | Ánh xạ tên múi giờ Windows sang IANA, rơi về múi giờ công ty (DSN-1/DM-44) | apps/api/src/calendar/ical/time-zones.ts |
| CMP-06 | Calendar Google client | Calendar API qua mạo danh hub: lịch phụ, sự kiện (insert, import, patch, delete, get, list với singleEvents), conferenceData; luôn `sendUpdates=none`, `conferenceDataVersion=1`, đặt timeZone rõ; đọc lại sau ghi | apps/api/src/google/calendar.client.ts |
| CMP-07 | Calendar mailer | Gửi thư lịch từ alias qua đường send-as của DSN-1/CMP-06: kiểm send-as trước, lọc người nhận cấm, ghi việc gửi chờ cho kết quả một phần | apps/api/src/calendar/mailer |
| CMP-08 | Meet link guard | Lấy mã Meet từ mã trần hoặc link https host đúng `meet.google.com`, dựng link mới, lọc số quay số; chạy cùng một tệp mẫu độc ở api và web | apps/api/src/calendar/meet-link.ts, apps/web/src/calendar/meet-link.ts |
| CMP-09 | Web calendar | Màn hình lịch ngày, tuần, tháng, form sự kiện, chi tiết, RSVP, Meet, dòng tóm tắt đồng bộ; hiển thị mọi giá trị lời mời dạng văn bản; lỗi đọc chi tiết, lỗi đồng bộ và lỗi thẻ lời mời hiện banner có Thử lại theo SRC-158#L69 | apps/web/src/calendar |
| CMP-10 | Mail invitation card | Trong chi tiết thư (DSN-1/CMP-06), nhận ra thư có phần text/calendar và trả thẻ lời mời; web hiện thẻ có link mở lịch | apps/api/src/mail/thread-detail.service.ts, apps/web/src/mail |

## 3. Data mapping

| Code | Spec field | Storage | Notes |
| --- | --- | --- | --- |
| DM-01 | SPEC-8/DF-01 | PostgreSQL alias_calendar(account_id uuid PRIMARY KEY FK → account ON DELETE CASCADE, calendar_id text NOT NULL, created_at) | calendar_id là id lịch phụ trên hub, cũng là địa chỉ nội bộ của lịch (SPEC-8/T-02) |
| DM-02 | SPEC-8/DF-02 | Google: thuộc tính timeZone của lịch phụ và của từng sự kiện | Giá trị lấy từ `company.timezone` (DSN-1/DM-44); app không lưu riêng |
| DM-03 | SPEC-8/DF-03 | Google: summary của sự kiện | Nội dung lịch ở Google (BRIEF-1/K-31) |
| DM-04 | SPEC-8/DF-04 | Google: start, end (dateTime kèm timeZone, hoặc date khi cả ngày) | |
| DM-05 | SPEC-8/DF-05 | Google: start.date có mặt thì là cả ngày | |
| DM-06 | SPEC-8/DF-06 | Google: location, description | |
| DM-07 | SPEC-8/DF-07 | Google: organizer khi sự kiện import; với sự kiện do alias tạo, địa chỉ alias ghi ở extendedProperties.private.organizer | Google thay organizer bằng địa chỉ lịch khi insert (SRC-1#L410) |
| DM-08 | SPEC-8/DF-08 | PostgreSQL event_guest(account_id FK → account ON DELETE CASCADE, ical_uid text, address text lưu dạng `lower()`, PRIMARY KEY(account_id, ical_uid, address)) theo DEC-01 | Danh sách khách app tự giữ (BRIEF-1/K-12); ghi khi alias tạo hoặc sửa, và khi import lời mời (ATTENDEE của lời mời); danh sách khách thuộc cả chuỗi lặp |
| DM-09 | SPEC-8/DF-09 | Google: iCalUID của sự kiện | Import cùng iCalUID là cập nhật (SRC-1#L409) |
| DM-10 | SPEC-8/DF-10 | Google: recurrence (RRULE, EXDATE); lần lặp đổi riêng là sự kiện ngoại lệ có originalStartTime | SRC-1#L417 |
| DM-11 | SPEC-8/DF-11 | Google: conferenceData (conferenceId, entryPoints) | Đọc cả hangoutLink và entryPoints (SRC-1#L420) |
| DM-12 | SPEC-8/DF-12 | Google: extendedProperties.private.fromSpam = "1" | |
| DM-13 | SPEC-8/DF-13 | PostgreSQL calendar_applied_invitation(account_id FK → account ON DELETE CASCADE, gmail_message_id text, status enum applied/temporary/discarded, reported_at timestamptz NULL, updated_at, PRIMARY KEY(account_id, gmail_message_id)) theo DEC-02 | Một bản ghi mỗi alias và thư lời mời: đã áp, lỗi tạm, bỏ hẳn, đã báo |
| DM-14 | SPEC-8/DF-14 | Google: attendees[].responseStatus của dòng khách mang địa chỉ lịch (DM-01) | SRC-1#L411 |
| DM-15 | SPEC-8/T-09 | PostgreSQL calendar_pending_email(id, account_id FK → account ON DELETE CASCADE, event_id, kind enum request/update/cancel/reply, scope_date date NULL, recipients text[] NOT NULL, created_at) | Chỉ metadata, không nội dung thư (DSN-1/IC-04); recipients chụp lúc gửi lỗi, vì vậy thư hủy cho khách bị bỏ hay cho sự kiện đã xóa vẫn gửi lại đúng người; nội dung thư dựng lại lúc gửi lại (thư hủy dựng từ UID và SEQUENCE lưu kèm) |
| DM-16 | SPEC-8/DF-15 | Google: attachments[] của sự kiện (title, mimeType, fileUrl, iconLink); app không lưu riêng | Đọc và import với `supportsAttachments=true`; lời mời import lấy từ thuộc tính ATTACH có URL https của tệp ICS (RSK-06) |

## 4. Interfaces

| Code | Operation | Input | Output | Errors | Covers |
| --- | --- | --- | --- | --- | --- |
| API-01 | `GET /api/calendar/events?from&to` | Cookie phiên alias; from, to là ngày theo múi giờ công ty, from tới to tối đa 42 ngày; fixtures/calendar-events.request.json | 200 `{timeZone, events[{id, title, start, end, allDay, hasMeet, fromSpam, isOrganizer}]}` mở rộng lần lặp, bỏ sự kiện cancelled; không phân trang; 42 ngày là 6 tuần của một view tháng, `to` tính cả ngày đó; fixtures/calendar-events.response.json, fixtures/calendar-events.empty.response.json | 401 không phiên SPEC-8/R-02; 403 admin SPEC-8/R-02; 400 from sau to hoặc quá 42 ngày | SPEC-8/R-01, SPEC-8/R-02, SPEC-8/R-14, SPEC-8/R-22, SPEC-8/R-23, SPEC-8/R-26, SPEC-8/P-01, SPEC-8/F-06 |
| API-02 | `GET /api/calendar/events/:id` | Cookie phiên alias; fixtures/calendar-event-detail.request.json | 200 `{id, title, start, end, allDay, location, description, organizer, guests[{address, response}], recurrence, isOrganizer, isGuest, myResponse, meet{code, joinUrl, dialIn[], pin, source: conference\|text}\|null, attachments[{title, mimeType, url, fileId\|null}] (fileId là id tệp Drive Google trả trong attachments của sự kiện, null với tệp không có id và luôn null khi người xem không là người tổ chức; chỉ tệp qua bộ lọc RZ-27; form sửa dùng fileId hay url để giữ tệp cũ, SPEC-8/R-29, SRC-106#L18), fromSpam}`; fixtures/calendar-event-detail.response.json | 404 không thuộc alias, sai định dạng hoặc cancelled SPEC-8/R-02, SPEC-8/R-22 | SPEC-8/R-02, SPEC-8/R-16, SPEC-8/R-17, SPEC-8/R-21, SPEC-8/R-22, SPEC-8/R-27 |
| API-03 | `POST /api/calendar/events` | `{title, start, end, allDay, guests[], location, description, recurrence?, addMeet, attachments?: [{fileId}] (tối đa 5)}`; fixtures/calendar-create.request.json | 201 `{event, outcome: sent\|partial\|no_guests, message?, shareFailed?: [address]}` (message có khi partial; shareFailed có khi cấp quyền tệp lỗi cho ít nhất một khách); 422 khi quá 5 tệp, 404 khi tệp không thuộc Drive của alias (SPEC-8/R-29); fixtures/calendar-create.response.json, fixtures/calendar-create.partial.response.json | 422 thiếu tiêu đề, start, end hoặc end trước start SPEC-8/R-05; 409 alias chưa có send-as SPEC-8/R-06; 502 Meet không có link: sự kiện vừa tạo bị xóa, không gửi gì SPEC-8/R-20; 429 Meet bị giới hạn SPEC-8/R-20; fixtures/calendar-create.no-send-as.response.json, fixtures/calendar-create.invalid.response.json, fixtures/calendar-create.meet-failed.response.json, fixtures/calendar-create.meet-rate-limited.response.json | SPEC-8/R-04, SPEC-8/R-05, SPEC-8/R-06, SPEC-8/R-07, SPEC-8/R-13, SPEC-8/R-14, SPEC-8/R-18, SPEC-8/R-20, SPEC-8/P-02, SPEC-8/F-01 |
| API-04 | `PATCH /api/calendar/events/:id?scope=this\|all` | Trường sửa được (tiêu đề, thời gian, khách, địa điểm, mô tả, `attachments: [{fileId} hoặc {url}]` tối đa 5, thay toàn bộ danh sách, chỉ nhận với scope=all; `{url}` chỉ giữ một tệp đang có trên sự kiện không có fileId, url không khớp tệp nào đang có thì 422; fileId đang có trên sự kiện không bị kiểm lại quyền sở hữu, SRC-106#L18); fixtures/calendar-update.request.json | 200 `{event, outcome, shareFailed?: [address]}`; 422 khi quá 5 tệp hoặc gửi attachments với scope=this, 404 khi tệp không thuộc Drive của alias (SPEC-8/R-29); fixtures/calendar-update.response.json | 404 không thuộc alias hoặc cancelled SPEC-8/R-22; 403 không phải người tổ chức, không gửi thư SPEC-8/R-03; 422 SPEC-8/R-05; 409 alias chưa có send-as SPEC-8/R-06; fixtures/calendar-update.forbidden.response.json | SPEC-8/R-03, SPEC-8/R-06, SPEC-8/R-07, SPEC-8/R-13, SPEC-8/R-18, SPEC-8/P-03, SPEC-8/X-08, SPEC-8/F-02 |
| API-05 | `DELETE /api/calendar/events/:id?scope=this\|all&occurrence=` | Cookie phiên; fixtures/calendar-cancel.request.json | 200 `{outcome}`; sự kiện đã cancelled trả 200 `{outcome: already_cancelled}` không gửi thư; fixtures/calendar-cancel.response.json | 403 không phải người tổ chức SPEC-8/R-03; 404 không thuộc alias; 409 alias chưa có send-as SPEC-8/R-06 | SPEC-8/R-03, SPEC-8/R-06, SPEC-8/R-22, SPEC-8/X-01, SPEC-8/F-02 |
| API-06 | `POST /api/calendar/events/:id/rsvp` | `{response: accepted\|tentative\|declined}`; fixtures/calendar-rsvp.request.json | 200 `{myResponse, outcome}` sau khi đọc lại; fixtures/calendar-rsvp.response.json | 403 alias không phải khách hoặc là người tổ chức SPEC-8/R-12; 404 cancelled SPEC-8/R-22; 502 đọc lại không khớp SPEC-8/R-12; 409 alias chưa có send-as SPEC-8/R-06; fixtures/calendar-rsvp.forbidden.response.json, fixtures/calendar-rsvp.not-recorded.response.json | SPEC-8/R-12, SPEC-8/R-18, SPEC-8/P-04, SPEC-8/F-04 |
| API-07 | `POST /api/calendar/events/:id/resend` | Cookie phiên; fixtures/calendar-resend.request.json | 200 `{outcome: sent\|partial}`; fixtures/calendar-resend.response.json | 409 đang gửi lại SPEC-8/R-18; 404 không có thư chờ | SPEC-8/R-18 |
| API-08 | `PUT /api/calendar/events/:id/meet`, `DELETE /api/calendar/events/:id/meet` | Cookie phiên; fixtures/calendar-meet.request.json | 200 `{meet}` sau khi đọc lại link; sự kiện đã có link trả link đó; fixtures/calendar-meet.response.json | 404 không thuộc alias hoặc cancelled SPEC-8/R-22 (kiểm trước 403); 403 không phải người tổ chức hoặc sự kiện nhận được SPEC-8/R-21; 429 bị giới hạn, sự kiện không đổi SPEC-8/R-20; 502 link còn chờ SPEC-8/R-20 | SPEC-8/R-20, SPEC-8/R-21, SPEC-8/R-24, SPEC-8/F-05 |
| API-09 | `POST /api/calendar/sync` | Cookie phiên; fixtures/calendar-sync.request.json | 200 `{syncedAt, created, updatedAnswers, cancelled, failed, fromSpam, indexLagNote: true}`; fixtures/calendar-sync.response.json | 409 lượt đồng bộ của alias đang chạy SPEC-8/R-19; 403 admin SPEC-8/R-02 | SPEC-8/R-08, SPEC-8/R-09, SPEC-8/R-10, SPEC-8/R-11, SPEC-8/R-13, SPEC-8/R-15, SPEC-8/R-19, SPEC-8/P-05, SPEC-8/X-02, SPEC-8/X-03, SPEC-8/X-04, SPEC-8/X-05, SPEC-8/X-06, SPEC-8/X-07, SPEC-8/X-09, SPEC-8/F-03 |
| API-10 | `GET /api/calendar/invitation-target?messageId=` | Cookie phiên; fixtures/calendar-invitation-target.request.json | 200 `{eventId}` hoặc `{date, notOnCalendar: true}` sau một lượt đồng bộ (lượt đang chạy thì chờ nó xong); date lấy từ DTSTART nếu đọc được, không thì từ header Date của thư theo múi giờ công ty; fixtures/calendar-invitation-target.response.json, fixtures/calendar-invitation-target.missing.response.json | 404 thư không thuộc alias | SPEC-8/R-25 |
| API-11 | Chi tiết thư hiện có của DSN-1 (`GET /api/mail/threads/:id`) thêm trường `invitation{title\|null, start\|null, end\|null, allDay, location\|null, organizer\|null, messageId, event{id, isOrganizer, isGuest, myResponse, meet{code, joinUrl}\|null}\|null, attachments[{title, mimeType, url}]}` cho thư có phần text/calendar gửi tới alias (title, start, end, location, organizer đọc từ lời mời, null khi không đọc được; `event` là sự kiện đã có trên lịch alias theo iCalUID của thư, chưa hủy, với meet theo RZ-17 và RZ-21, null khi chưa có; attachments lấy từ ATTACH của tệp lịch trong chính thư (bộ đọc ICS của RZ-27), lọc host như RZ-27, bỏ tệp trùng cả tên lẫn link, rỗng khi `cancelled` (thư METHOD:CANCEL hoặc sự kiện trên lịch đã hủy);  lọc host như RZ-27; không chạy đồng bộ; thêm `organizerIsAlias` từ ORGANIZER của lời mời và `cancelled` khi sự kiện trên lịch đã hủy) | Như DSN-1; fixtures/mail-thread-invitation.request.json | fixtures/mail-thread-invitation.response.json | Như DSN-1 | SPEC-8/R-25 |
| API-12 | `POST /api/calendar/events/:id/share-files` | Cookie phiên; chỉ người tổ chức | 200 `{failed: [address]}` sau khi thử cấp lại quyền xem mọi tệp của sự kiện cho mọi khách (bỏ hub và alias cùng hub) | 403 không phải người tổ chức SPEC-8/R-03; 404 như API-02 | SPEC-8/R-29 |

## 5. Rule realization

| Code | Spec rule | Component | Enforcement |
| --- | --- | --- | --- |
| RZ-01 | SPEC-8/R-01 | CMP-02, CMP-06, DSN-1/CMP-04 | Bản `GoogleWorkspacePreparer.ensureCalendar` thay bản hoãn cho bước `calendar` của DSN-1/RZ-25: mạo danh hub, `calendars.insert` (summary là địa chỉ alias, timeZone công ty), INSERT alias_calendar; `hasCalendar` đọc lại bằng `calendars.get`. Mỗi request lịch: đọc alias_calendar theo account_id; không có dòng hoặc `calendars.get` trả 404 → trong `pg_advisory_xact_lock(hashtext('cal:' \|\| account_id))` (bước cấp phát `calendar` lấy cùng khóa này) đọc lại, vẫn thiếu thì tạo một lịch và UPSERT dòng; không đổi cột nào khác của account; không bao giờ dùng id `primary` của hub; lịch có timeZone khác `company.timezone` thì patch lại lúc đọc |
| RZ-02 | SPEC-8/R-02 | CMP-01, DSN-1/CMP-14 | Controller `/api/calendar/*` mang `@Roles('alias')` (DSN-1/RZ-16, admin 403) và SessionGuard (401); lịch lấy từ alias_calendar của account trong phiên, không nhận calendar id từ client; id sự kiện đọc bằng `events.get` trên lịch đó, lỗi 404, sai định dạng hay cancelled đều trả cùng một 404 |
| RZ-03 | SPEC-8/R-03 | CMP-01 | Trước mọi sửa, hủy, đổi Meet: đọc sự kiện, so người tổ chức (DM-07) với địa chỉ alias; khác → 403 trước khi gọi Google hay gửi thư; PATCH chỉ nhận danh sách trường cố định, bỏ organizer và response của khách khác |
| RZ-04 | SPEC-8/R-04 | CMP-04, CMP-07 | Thư dựng ORGANIZER, From, Reply-To là địa chỉ alias; sự kiện Google tạo bằng insert với `sendUpdates=none` để Google không gửi gì từ hub |
| RZ-05 | SPEC-8/R-05 | CMP-01, CMP-09 | Kiểm ở DTO server (422) và ở form web: tiêu đề sau trim không rỗng, start và end có mặt, end ≥ start (end = start hợp lệ, SPEC-8/AC-12) |
| RZ-06 | SPEC-8/R-06 | CMP-07, CMP-04, CMP-06 | Trước mọi thao tác sẽ gửi thư (tạo, sửa, hủy có khách, RSVP): đọc danh sách send-as của hub (DSN-1/CMP-05), thiếu địa chỉ alias → 409 "Alias chưa sẵn sàng gửi thư, liên hệ admin", không ghi Google; mọi ghi Calendar dùng `sendUpdates=none`; tạo, sửa, hủy, trả lời dựng thư multipart/alternative (text/plain + text/calendar METHOD khớp) gửi qua đường send-as của DSN-1/CMP-06; dòng iCalendar gập ở 75 byte; tiêu đề thư tiền tố "Invitation:", "Updated:", "Cancelled:", "Accepted:", "Declined:", "Tentative:"; sửa: tính khách thêm và khách bỏ so với danh sách cũ, gửi REQUEST cho khách mới và CANCEL cho khách bỏ; hủy: hộp xác nhận lấy số khách và địa chỉ alias, gửi CANCEL cho mọi khách rồi mới xóa sự kiện |
| RZ-07 | SPEC-8/R-07 | CMP-07 | Người nhận dựng từ danh sách khách app giữ (DM-08), loại địa chỉ alias, địa chỉ hub và calendar_id (DM-01) so sánh sau `toLowerCase()`, trước khi gửi |
| RZ-08 | SPEC-8/R-08 | CMP-03, CMP-04, CMP-06 | Mỗi thư: duyệt mọi phần MIME mọi độ sâu, lấy nội dung tệp đính kèm, giải base64url; gộp theo UID+RECURRENCE-ID để một sự kiện tính một lần mỗi thư; METHOD REQUEST → `events.import` (thêm calendar_id làm attendee theo SRC-1#L409, không bao giờ gửi thư cho nó); REQUEST cũng ghi ATTENDEE vào event_guest (DM-08); REPLY có đúng một ATTENDEE có trong event_guest của sự kiện → patch đúng câu trả lời đó, ngược lại bỏ qua; CANCEL → xóa sự kiện khớp iCalUID |
| RZ-09 | SPEC-8/R-09 | CMP-03, DSN-1/CMP-05 | Truy vấn Gmail của hub: `in:inbox OR in:spam`, `{to:<alias> cc:<alias>}`, `filename:ics OR has:attachment` rồi lọc lại theo header To hoặc Cc khớp đúng alias; alias rỗng hoặc chỉ có ký tự trắng → lỗi trước khi gọi Gmail; thư từ Spam đặt fromSpam (DM-12) và cộng vào bộ đếm fromSpam |
| RZ-10 | SPEC-8/R-10 | CMP-03 | Bản ghi đã áp theo (account_id, gmail message id) (DM-13); thư đã có bản ghi `applied` hay `discarded` thì bỏ qua; khóa theo alias không theo địa chỉ dạng chuỗi, vì vậy ký tự "/" không ảnh hưởng |
| RZ-11 | SPEC-8/R-11 | CMP-03 | Mỗi thư trong try riêng: lỗi 5xx, 429, mạng → `temporary` (thử lại lượt sau); lời mời cũ hơn SEQUENCE đang có, dữ liệu lịch không đọc được, Google trả 400, 404 hoặc 409 → `discarded`; 401 và 403 (thiếu scope, quyền, mạo danh) → `temporary` và lượt dừng sớm, lỗi đi qua phân loại lỗi hub của DSN-1/CMP-05; thư không đọc được ghi `reported_at` ở lượt đầu và cộng vào `failed` đúng một lần (SRC-51#L20); `temporary` thất bại lại với lỗi không thử lại được → `discarded` |
| RZ-12 | SPEC-8/R-12 | CMP-01, CMP-06, CMP-07 | Kiểm alias là khách theo event_guest (DM-08) và không là người tổ chức (cả hai cùng đúng là dòng Y/Y của bảng SPEC-8/R-12: không có nút, request trả 403 không gửi thư); patch responseStatus của dòng attendee mang calendar_id, gửi lại đủ danh sách attendee; `events.get` đọc lại, khác lựa chọn → 502 "Không ghi được câu trả lời"; rồi gửi REPLY từ alias chỉ nêu alias |
| RZ-13 | SPEC-8/R-13 | CMP-01, CMP-03, CMP-06 | Tạo lặp: RRULE FREQ=DAILY/WEEKLY/MONTHLY với UNTIL hoặc COUNT; đọc dùng `singleEvents=true`; nhận thay đổi một lần lặp: tìm lần lặp khớp UID và RECURRENCE-ID trong chuỗi có sẵn rồi patch lần đó (SRC-1#L417), không import riêng; sửa "lần này" patch instance, "mọi lần" patch sự kiện gốc; thư gửi kèm RECURRENCE-ID khi chỉ một lần |
| RZ-14 | SPEC-8/R-14 | CMP-02, CMP-06, CMP-09 | Mọi ghi Google đặt timeZone = `company.timezone`; web định dạng thời gian bằng `Intl.DateTimeFormat` với timeZone công ty từ API-01, không dùng múi giờ thiết bị |
| RZ-15 | SPEC-8/R-15 | CMP-04, CMP-05 | VALUE=DATE → cả ngày (DTEND không tính); hậu tố Z → UTC; TZID là IANA hợp lệ → dùng; TZID là tên Windows → bảng ánh xạ CLDR windowsZones; còn lại hoặc floating → múi giờ công ty |
| RZ-16 | SPEC-8/R-16 | CMP-09 | Web chỉ hiển thị giá trị lời mời qua text node của React; cấm `dangerouslySetInnerHTML` trong apps/web/src/calendar và thành phần thẻ lời mời ở apps/web/src/mail (luật ESLint) ; API trả chuỗi thô, không HTML |
| RZ-17 | SPEC-8/R-17 | CMP-08 | Nhận mã trần dạng `[a-z]{3}-[a-z]{4}-[a-z]{3}` hoặc URL parse được, scheme https, không user-info, host đúng `meet.google.com`, path là mã; dựng `https://meet.google.com/<mã>`; số quay số và PIN chỉ giữ chữ số; api và web chạy cùng tệp mẫu độc trong test |
| RZ-18 | SPEC-8/R-18 | CMP-07, CMP-01 | Lưu Google thành công mà gửi thư lỗi → INSERT calendar_pending_email, trả `outcome: partial`; gửi lại: `pg_try_advisory_lock` theo id dòng, không lấy được → 409; gửi đạt → xóa dòng; lỗi → giữ dòng, trả partial; web khóa nút trong lúc chờ |
| RZ-19 | SPEC-8/R-19 | CMP-03, CMP-09 | Web gọi API-09 khi mở lịch, Refresh và `visibilitychange` sang visible, giữ tối đa một lời gọi đang chạy; đổi tuần chỉ gọi API-01; server `pg_try_advisory_lock(hashtext('calsync:' \|\| account_id))`, không lấy được → 409 và web bỏ qua; dòng tóm tắt "Đã đồng bộ HH:mm" kèm câu báo lời mời mới có thể hiện sau vài phút |
| RZ-20 | SPEC-8/R-20 | CMP-01, CMP-06 | conferenceData.createRequest với requestId ổn định = hash(event id + số lần đã gỡ Meet, lưu ở extendedProperties.private) để thử lại trả cùng cuộc họp, còn thêm lại sau khi gỡ tạo cuộc họp mới; đọc lại tới khi có link hoặc hết 10 giây (giá trị thiết kế, chỉnh ở PLAN theo đo thật); còn `pending` → 502, không gửi thư; 429 hoặc 403 rateLimitExceeded → 429 "Chờ một phút rồi thử lại", sự kiện giữ nguyên; tạo mới có Meet: tạo sự kiện, lấy link, rồi mới gửi lời mời; không có link → xóa sự kiện vừa tạo rồi trả 502, để thử lại không sinh sự kiện trùng; gỡ: patch conferenceData null, đọc lại xác nhận không còn |
| RZ-21 | SPEC-8/R-21 | CMP-01, CMP-08, CMP-09 | Sự kiện import giữ conferenceData của người tổ chức; API-08 từ chối sự kiện alias không tổ chức; không có conferenceData thì quét địa điểm trước, rồi mô tả, chỉ nhận URL https host đúng `meet.google.com` có path là mã (không nhận mã trần trong văn bản, SPEC-8/R-21) → `source: text`, web hiện Join, mã, ghi chú cho vào, `hasMeet` true cho lưới, không có nút gỡ và nút thêm, không hiện câu không có cuộc họp, web không có nút gỡ; lưới hiện biểu tượng cuộc họp khi `hasMeet`; nút Join mở tab mới `rel="noopener noreferrer"`; chi tiết luôn có ghi chú khách không có tài khoản Google có thể phải được cho vào |
| RZ-22 | SPEC-8/R-22 | CMP-01, CMP-06 | Mọi đọc lọc `status != cancelled`; get trả cancelled → 404; DELETE trên sự kiện cancelled trả `already_cancelled`, không gửi thư |
| RZ-23 | SPEC-8/R-23 | CMP-09 | FullCalendar (DEC-03), CSS theo SRC-39; lưới ngày, tuần (thứ Hai đầu tuần), tháng; xếp sự kiện chồng nhau theo cột; sự kiện ngắn có chiều cao tối thiểu bấm được; sự kiện nhiều ngày cắt theo ngày; ô tháng "+N more" |
| RZ-24 | SPEC-8/R-24 | CMP-09 | Form Meet không có ô truy cập mở; hiện đoạn hướng dẫn tĩnh các bước admin cần làm |
| RZ-25 | SPEC-8/R-25 | CMP-10, CMP-03, CMP-09 | Chi tiết thư có phần text/calendar gửi tới alias → trả `invitation` (API-11, không đồng bộ). Web dựng thẻ hai cột ở đầu thư, trước MessageBody; thư có `invitation` và nội dung không rỗng thì MessageBody nằm trong vùng thu gọn mặc định với nút Hiện/Ẩn nội dung gốc (`aria-expanded`), trạng thái giữ trong state của từng MessageCard, không lưu: trái ngày giờ (Intl.DateTimeFormat theo múi giờ công ty), tiêu đề, địa điểm, người tổ chức qua text node (RZ-16), Yes/No/Maybe khi chưa hủy và (`event` null mà `!organizerIsAlias`, hoặc `event.isGuest && !event.isOrganizer`); `cancelled` thì nhãn "Sự kiện đã bị hủy", không nút, không Meet, không chip; ba nút khóa trong lúc gửi, bấm câu đang chọn không gọi API; trả lời xong mà đã gọi API-10 thì tải lại chi tiết thư để có `event` và Meet; API-06 trả `outcome: partial` thì hiện kết quả một phần và Gửi lại (API-07) như RZ-18; lời mời METHOD:CANCEL đặt `cancelled`; API-11 đọc lịch lỗi thì `event` null, attachments vẫn từ thư; phải nút Meet màu accent (`rel="noopener noreferrer"`) khi `event.meet`, chip tệp (RZ-27), link Mở trên lịch; CSS grid hai cột, dưới 640px một cột. Bấm Yes/Maybe/No: nếu `event` null thì gọi API-10 (đồng bộ rồi tra), không có eventId thì báo lỗi; rồi gọi API-06 với eventId và hiện nút đã chọn theo `myResponse` trả về; lỗi thì dòng lỗi dưới hàng nút. Bấm Mở trên lịch → API-10 như trước |
| RZ-26 | SPEC-8/R-26 | CMP-09 | Trong lúc API-01 đang chờ, lưới hiện khối skeleton ở vị trí sự kiện; danh sách rỗng giữ lưới, không có câu báo rỗng; lỗi hiện banner có Thử lại, giữ dữ liệu đã tải (SRC-158#L69) |
| RZ-27 | SPEC-8/R-27 | CMP-04, CMP-03, CMP-01, CMP-09 | Bộ đọc ICS lấy ATTACH có URL https (FILENAME, FMTTYPE), bỏ ATTACH nhị phân hay scheme khác; import gửi `attachments` với `supportsAttachments=true`; API-02 trả `attachments` chỉ gồm URL parse được, scheme https, không user-info, host đúng `drive.google.com` hoặc `docs.google.com` (SPEC-8/R-27); ATTACH bị bỏ không làm hỏng import; web hiện mục "Đính kèm (N)" với thẻ có nút "Mở" là thẻ a `target="_blank" rel="noopener noreferrer"`, giá trị hiển thị dạng text node (RZ-16) |
| RZ-28 | SPEC-8/R-28 | CMP-09 | EventDetail dựng thanh trên (Sửa, Hủy chỉ khi `isOrganizer`, Đóng là IconButton ✕), tiêu đề, ngày giờ, rồi danh sách dòng `cal-detail-row` có biểu tượng lucide (Video, MapPin, Users, AlignLeft, Paperclip), dòng thiếu dữ liệu không dựng; số khách đếm từ `guests[].response`; chân `cal-detail-footer` có RsvpButtons thứ tự Yes, No, Maybe; số khách đếm theo Yes, No, Maybe, đang chờ, bỏ số 0, cập nhật từ `myResponse` sau API-06; tokens.css thêm `--surface-raised` (sáng giữ #ffffff như surface, tối #2a2b2b) và `--overlay` tối rgb(0 0 0 / 60%); `.dialog-box` dùng `--surface-raised`, viền `--border`, bóng `--shadow-popup` |
| RZ-29 | SPEC-8/R-29 | CMP-01, CMP-04, CMP-06, CMP-09, DSN-3/CMP-04 | DTO API-03/04 nhận `attachments` tối đa 5 (`ArrayMaxSize(5)`, 422); server đọc từng fileId bằng Drive files.get qua mạo danh hub với fields `id,name,mimeType,webViewLink,appProperties`, owner tag (DSN-3) khác alias thì 404 như không tồn tại; insert và patch gửi `attachments[{fileUrl: webViewLink, title, mimeType}]` với `supportsAttachments=true`; calendar-write.service dựng khối bằng một hàm dùng chung cho lúc tạo và `outgoingEvent` (nên cả thư cập nhật và thư gửi lại có khối), ghép vào `description` của thư sau mô tả và link Meet, cách một dòng trống: `Tệp đính kèm:` rồi mỗi tệp một dòng `<title>: <fileUrl>` (tiêu đề gộp xuống dòng và khoảng trắng thành một dấu cách, rỗng thì chỉ link; chỉ link https của drive.google.com hoặc docs.google.com; không có tệp thì không ghép; CANCEL không ghép; không ghi vào body Google insert/patch); ical-writer thêm dòng `ATTACH;FILENAME=;FMTTYPE=:<webViewLink>`; fileId trùng chỉ giữ một; sau khi lưu, cấp `reader` cho từng khách qua DriveClient.createPermission (`sendNotificationEmail=false`), rồi đọc lại bằng listPermissions như DSN-3/RZ-06, không thấy thì tính là lỗi; bỏ hub và alias cùng hub như DSN-3 share; lỗi thì trả `shareFailed: [address]`, web hiện kết quả một phần và gọi API-12 (chỉ khách hiện tại, nút khóa khi đang gửi); API-04 với scope=this không nhận attachments; sửa chỉ cấp cho tệp và khách mới, không xóa permission; web: hộp "Thêm tệp" dùng Drive API-01 (danh sách tệp trong Drive của alias, không có tệp được chia sẻ, chỉ chọn tệp) và luồng tải lên của DSN-3 (lỗi kích thước, dung lượng hiện câu lỗi của Drive trong hộp), chip có nút gỡ, chọn trùng không thêm chip, khóa nút khi đủ 5; form sửa với "Lần này" ẩn phần tệp |

## 6. Decisions

| Code | Question | Options | Chosen | Source |
| --- | --- | --- | --- | --- |
| DEC-01 | Lưu danh sách khách app tự giữ ở đâu (SPEC-8/DF-08) | (a) Bảng PostgreSQL event_guest; (b) extendedProperties.private của sự kiện trên Google | (a) bảng PostgreSQL event_guest | SRC-52#L20 |
| DEC-02 | Lưu bản ghi lời mời đã áp ở đâu (SPEC-8/DF-13) | (a) Bảng PostgreSQL calendar_applied_invitation; (b) nhãn Gmail riêng mỗi alias trên hộp thư hub | (a) bảng PostgreSQL calendar_applied_invitation | SRC-52#L22 |
| DEC-03 | Lưới lịch ở web | (a) Thư viện FullCalendar (MIT); (b) tự viết | (a) FullCalendar, CSS theo design system | SRC-52#L24 |
| DEC-04 | Đọc và dựng iCalendar | (a) Thư viện ical.js (MPL-2.0); (b) tự viết bộ đọc và dựng | (a) ical.js | SRC-52#L26 |
| DEC-05 | Scope Calendar cấp cho backend | (a) scope `https://www.googleapis.com/auth/calendar`; (b) `calendar.app.created` chỉ với lịch app tạo | (a) scope `https://www.googleapis.com/auth/calendar`; Workspace admin nhập lại toàn bộ danh sách scope | SRC-52#L28 |

## 7. Implementation constraints

| Code | Constraint | Source |
| --- | --- | --- |
| IC-01 | Mọi ghi Calendar đặt `sendUpdates=none` và timeZone rõ; app tự gửi mọi thư lịch từ alias | BRIEF-1/K-11, BRIEF-1/K-13 |
| IC-02 | Lời mời nhận được thì import, không tạo lại; RSVP ghi theo địa chỉ lịch rồi đọc lại; sự kiện cancelled coi như không có | BRIEF-1/K-12 |
| IC-03 | Mọi truy vấn hộp thư và lịch mang alias đích; id không thuộc alias trả cùng một "not found" | BRIEF-1/K-09 |
| IC-04 | Nội dung sự kiện ở Google; app chỉ giữ liên kết lịch, bản ghi đồng bộ và danh sách khách theo DEC-01 | BRIEF-1/K-31, BRIEF-1/K-12 |
| IC-05 | Thêm scope Calendar ghi phải nhập lại toàn bộ danh sách scope ở trang ủy quyền domain-wide; runbook giữ danh sách đầy đủ | SRC-1#L421 |
| IC-07 | Scope `calendar.readonly` giữ cho health check (SPEC-4/R-12 qua DSN-1/RZ-88); scope `https://www.googleapis.com/auth/calendar` chỉ CMP-06 dùng | SRC-52#L28 |
| IC-08 | Mở thư có lời mời: các lời gọi Google độc lập chạy song song; không gọi lại `events.get` cho sự kiện `events.list` đã trả; đường đọc không gọi `ensure()` của lịch alias; mỗi phần .ics chỉ tải một lần mỗi request | SPEC-8/N-04 |
| IC-06 | Test tự động tạo rất ít cuộc họp Meet; việc vào được cuộc họp kiểm bằng người mở link ở trình duyệt chưa đăng nhập | SRC-1#L418, SRC-1#L419 |

## 8. Risks

| Code | Risk | Impact | Mitigation |
| --- | --- | --- | --- |
| RSK-01 | Gmail lập chỉ mục chậm vài phút (SRC-1#L415) | Lời mời vừa tới chưa thấy khi đồng bộ | Câu báo trong dòng tóm tắt (RZ-19); đồng bộ lại khi quay lại tab |
| RSK-02 | RSVP trên lịch phụ khi người tổ chức là alias cùng hub từng báo thành công mà không đổi (SRC-1#L411) | Người tổ chức không thấy câu trả lời | Đọc lại trước khi báo (RZ-12); test phát hành chạy ca cùng hub 5 lần (SPEC-8/AC-36) |
| RSK-03 | Bảng mới của lịch chưa có trong danh sách bảng khôi phục của DSN-1/RZ-83 | Khôi phục sao lưu bỏ sót liên kết lịch và bản ghi đồng bộ | PLAN thêm bảng mới vào danh sách khôi phục; liên kết mất thì RZ-01 tạo bù |
| RSK-05 | Chưa có realization riêng cho SPEC-8/N-01 (p95 ≤ 2 giây lịch tuần) và SPEC-8/N-03 (health check liệt kê lịch) | Không đo được trước phát hành | SPEC-8/N-03 đã có ở DSN-1/RZ-88; PLAN thêm kịch bản lịch tuần vào bài tải của PLAN-5/TK-47 |
| RSK-04 | Alias đã cấp phát lúc bước `calendar` còn hoãn (DSN-1/RZ-25 với ghi chú "chưa thực hiện") chưa có lịch | Lần mở đầu chậm hơn | RZ-01 tạo bù lúc mở lần đầu (SRC-48#L20) |
| RSK-06 | Đã kiểm trên thư thật (SRC-90#L46): tệp ICS của Google mang ATTACH có FILENAME, FMTTYPE và link drive.google.com cho tệp người tổ chức gắn; chưa kiểm lời mời có nhiều tệp hay tệp Docs gốc | Lời mời nhiều tệp có thể khác | Test của PLAN-9/TK-35 dùng nguyên dòng ATTACH của SRC-90 |

## 9. Diagrams

```mermaid
flowchart LR
  W["CMP-09 Web calendar"] -->|"API-09"| S["CMP-03 Invitation sync"]
  S --> C["CMP-04 iCalendar codec"]
  S --> G["CMP-06 Calendar Google client"]
  W -->|"API-03"| A["CMP-01 Calendar API"]
  A --> G
  A --> M["CMP-07 Calendar mailer"]
  M --> C
```

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-11-05 | Claude | Bản nháp đầu từ SPEC-8 0.2.0 |
| 0.1.0 | 2026-11-05 | Claude | Gộp review specs/review/DSN-2-0.1.0.md |
| 0.1.0 | 2026-11-05 | HoaNguyen | Approved |
| 0.1.1 | 2026-11-06 | HoaNguyen | Approved revision of 0.1.0 (patch): trích SRC-62 thay SRC-39 đã bị thay thế (SRC-61#L26); review skipped: chỉ đổi mã màu và trích dẫn sang SRC-62 (SRC-61), hành vi không đổi |
| 0.1.2 | 2026-11-07 | HoaNguyen | Approved revision of 0.1.1 (patch): đổi trích dẫn SRC-62 sang SRC-78 (SRC-62 superseded), nghĩa không đổi; review skipped: chỉ đổi trích dẫn SRC-62 sang SRC-78; màu accent theo SRC-78#L40 |
| 0.2.0 | 2026-11-18 | HoaNguyen | Approved revision of 0.1.2 (minor): realize SPEC-8/R-27, DF-15, R-21 (SRC-87, SRC-88) |
| 0.3.0 | 2026-11-18 | HoaNguyen | Approved revision of 0.2.0 (minor): realize SPEC-8/R-25 1.0.0: thẻ lời mời đầu thư có RSVP, SPEC-5/R-20 2.0.0 (SRC-94, SRC-95, SRC-96) |
| 0.4.0 | 2026-11-18 | HoaNguyen | Approved revision of 0.3.0 (minor): API-11 lấy tệp từ ATTACH của thư; web thu gọn nội dung gốc (SRC-98) |
| 0.5.0 | 2026-11-18 | HoaNguyen | Approved revision of 0.4.0 (minor): realize SPEC-8/R-28 (SRC-100) |
| 0.6.0 | 2026-11-19 | HoaNguyen | Approved revision of 0.5.0 (minor): realize SPEC-8/R-29 (SRC-102, SRC-103) |
| 0.7.0 | 2026-11-19 | HoaNguyen | Approved revision of 0.6.0 (minor): API-02 trả fileId của tệp để form sửa giữ tệp cũ (SPEC-8/R-29, SRC-102#L19) |
| 0.8.0 | 2026-11-20 | HoaNguyen | Approved revision of 0.7.0 (minor): realize SPEC-8/R-29 link tệp trong mô tả thư mời (SRC-107) |
| 0.9.0 | 2026-11-30 | HoaNguyen | Approved revision of 0.8.0 (minor): realize SPEC-8/N-04 mở thư lời mời ≤ 2 giây (SRC-135); review skipped: chỉ thêm IC-08 realize SPEC-8/N-04 |
| 0.10.0 | 2026-12-01 | Claude | Design system 1.4 hướng A: đổi trích dẫn SRC-78#L61 sang SRC-149#L66 (CMP-09, RZ-26); realization không đổi |
| 0.10.0 | 2026-12-01 | HoaNguyen | Approved revision of 0.9.0 (minor): Trích SRC-149 thay SRC-78 (theo design system 1.4 hướng A (SRC-149, SRC-148)); review skipped: chỉ đổi trích dẫn SRC-78 sang SRC-149 |
| 0.11.0 | 2026-12-07 | Claude | Đổi trích SRC-149 sang SRC-158 (design 1.5, SRC-157#L18); giá trị đổi: không có, banner lỗi vẫn nền danger-soft, giữ dữ liệu, nút Thử lại (CMP-09, RZ-26; SRC-158#L69); realization không đổi |
| 0.11.0 | 2026-12-07 | HoaNguyen | Approved revision of 0.10.0 (minor): design 1.5 hướng B: thay SRC-149 bằng SRC-158 (SRC-157#L18); đổi trích dẫn; review skipped: SPEC-8/9, DSN-2/4 chỉ đổi theo design system 1.5, nội dung hành vi không đổi |
| 0.11.1 | 2026-12-07 | HoaNguyen | Approved revision of 0.11.0 (patch): follow SPEC-8 2.7.0 (SRC-160): hộp thoại tối nền #2c2822; review skipped: repin theo SPEC-8 2.7.0, chỉ đổi màu hộp thoại tối, thiết kế không đổi |
