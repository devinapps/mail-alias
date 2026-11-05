---
id: PLAN-9
title: Lịch (SPEC-8)
version: 0.1.0
status: draft
owner: HoaNguyen
parent: [DSN-2@0.1.0]
---

# PLAN-9: Lịch (SPEC-8)

<!-- Skyline PLAN: how and in which order. A working document: never approved, edit it freely as the work evolves. The checker still requires an RZ row for every rule and a DM row for every data field of the SPEC (unless a DSN holds them), a task for every acceptance criterion, and the owner's words (SRC) behind every decision. -->

## 1. Scope

Xây module Lịch của SPEC-8 theo DSN-2: backend `/api/calendar/*`, đồng bộ lời mời, gửi thư lịch từ alias, Meet, màn hình lịch ở web và thẻ lời mời trong mail. Components, data mapping, interfaces, rule realization và decisions đã ở DSN-2; PLAN này chỉ thêm thứ tự task. Repo chưa khai `lanes`, nên PLAN chạy một luồng.

## 2. Components

| Code | Component | Change | Path |
| --- | --- | --- | --- |
| CMP-01 | Calendar test support | Máy chủ Google Calendar giả qua HTTP và hộp thư giả có thư lời mời mẫu, dùng cho mọi test tầng nhanh của module | apps/api/test/support/fake-calendar.ts |

## 3. Data mapping

| Code | Spec field | Storage | Notes |
| --- | --- | --- | --- |

## 4. Interfaces

| Code | Operation | Input | Output | Errors | Covers |
| --- | --- | --- | --- | --- | --- |

## 5. Rule realization

| Code | Spec rule | Component | Enforcement |
| --- | --- | --- | --- |

## 6. Decisions

| Code | Question | Options | Chosen | Source |
| --- | --- | --- | --- | --- |

## 7. Tasks

| Done | Code | Task | Covers | Files | Depends |
| --- | --- | --- | --- | --- | --- |
| [x] | TK-01 | Máy chủ Google Calendar giả (calendars insert/get/patch, events insert/import/patch/delete/get/list với singleEvents, conferenceData có trạng thái pending và lỗi rateLimitExceeded cấu hình được, đếm lời gọi) và client Calendar qua mạo danh hub luôn đặt `sendUpdates=none`, `conferenceDataVersion=1`, timeZone rõ; test đỏ: mọi lệnh ghi mang sendUpdates=none và timeZone | DSN-2/CMP-06, DSN-2/IC-01 | apps/api/test/support/fake-calendar.ts, apps/api/test/support/fake-calendar.test.ts, apps/api/src/google/calendar.client.ts, apps/api/test/google/calendar.client.test.ts | |
| [x] | TK-02 | Migration 0041 bốn bảng alias_calendar, event_guest, calendar_applied_invitation, calendar_pending_email theo DSN-2/DM-01, DSN-2/DM-08, DSN-2/DM-13, DSN-2/DM-15; test đỏ: khóa chính, ON DELETE CASCADE từ account, enum trạng thái | DSN-2/DM-01, DSN-2/DM-08, DSN-2/DM-13, DSN-2/DM-15 | apps/api/src/db/migrations/0041_calendar.sql, apps/api/test/db/0041-calendar.test.ts | |
| [x] | TK-03 | Scope `https://www.googleapis.com/auth/calendar` trong scopes.ts (giữ calendar_readonly cho health check); `GoogleWorkspacePreparer.ensureCalendar/hasCalendar` thay bản hoãn cho bước `calendar` (drive_folder vẫn hoãn); tạo bù lịch lúc mở trong khóa `cal:` dùng chung với bước cấp phát; patch timeZone lệch; test đỏ 'SPEC-8/AC-01', 'SPEC-8/AC-02', 'SPEC-8/AC-03', 'SPEC-8/AC-77', 'SPEC-8/AC-85' | SPEC-8/AC-01, SPEC-8/AC-02, SPEC-8/AC-03, SPEC-8/AC-77, SPEC-8/AC-85 | apps/api/src/google/scopes.ts, apps/api/src/provisioning/deferred-workspace-preparer.ts, apps/api/src/provisioning/google-workspace-preparer.ts, apps/api/src/calendar/alias-calendar/alias-calendar.service.ts, apps/api/src/calendar/alias-calendar/alias-calendar.repository.ts, apps/api/src/calendar/calendar.module.ts, apps/api/src/app.module.ts, apps/api/test/calendar/alias-calendar.test.ts | TK-01, TK-02 |
| [x] | TK-04 | Controller lịch có SessionGuard và `@Roles('alias')`; DSN-2/API-01 đọc tối đa 42 ngày, bỏ cancelled, mở rộng lần lặp; DSN-2/API-02 chi tiết, mọi id lạ hay cancelled trả cùng 404; test đỏ 'SPEC-8/AC-04', 'SPEC-8/AC-05', 'SPEC-8/AC-06', 'SPEC-8/AC-45', 'SPEC-8/AC-86' theo fixtures/calendar-events.*, fixtures/calendar-event-detail.* | SPEC-8/AC-04, SPEC-8/AC-05, SPEC-8/AC-06, SPEC-8/AC-45, SPEC-8/AC-86, DSN-2/API-01, DSN-2/API-02 | apps/api/src/calendar/calendar.controller.ts, apps/api/src/calendar/calendar-read.service.ts, apps/api/src/calendar/calendar.module.ts, apps/api/test/calendar/calendar-read.test.ts | TK-03 |
| [x] | TK-05 | Meet link guard dùng chung api và web với một tệp mẫu độc chung; test đỏ 'SPEC-8/AC-51', 'SPEC-8/AC-52', 'SPEC-8/AC-78' chạy cùng tệp mẫu ở cả hai phía | SPEC-8/AC-51, SPEC-8/AC-52, SPEC-8/AC-78 | apps/api/src/calendar/meet-link.ts, apps/web/src/calendar/meet-link.ts, apps/api/test/calendar/meet-link-samples.json, apps/api/test/calendar/meet-link.test.ts, apps/web/src/calendar/meet-link.test.ts | |
| [x] | TK-06 | iCalendar codec bằng ical.js (DSN-2/DEC-04): đọc phần text/calendar mọi độ sâu, giải base64url, gộp UID+RECURRENCE-ID; ánh xạ Windows sang IANA theo CLDR; dựng REQUEST, CANCEL, REPLY kèm text/plain, gập 75 byte, tiền tố tiêu đề; test đỏ với mẫu thật Google, Outlook, Apple: 'SPEC-8/AC-15', 'SPEC-8/AC-24', 'SPEC-8/AC-25', 'SPEC-8/AC-46', 'SPEC-8/AC-47', 'SPEC-8/AC-48', 'SPEC-8/AC-49' | SPEC-8/AC-15, SPEC-8/AC-24, SPEC-8/AC-25, SPEC-8/AC-46, SPEC-8/AC-47, SPEC-8/AC-48, SPEC-8/AC-49 | apps/api/src/calendar/ical/ical-reader.ts, apps/api/src/calendar/ical/ical-writer.ts, apps/api/src/calendar/ical/time-zones.ts, apps/api/test/calendar/ical/samples, apps/api/test/calendar/ical/ical-reader.test.ts, apps/api/test/calendar/ical/ical-writer.test.ts, apps/api/package.json, pnpm-lock.yaml | |
| [x] | TK-07 | Calendar mailer: kiểm send-as trước mọi thao tác gửi (409), lọc alias, hub, calendar_id khỏi người nhận, gửi qua đường send-as của mail; test đỏ 'SPEC-8/AC-09', 'SPEC-8/AC-13', 'SPEC-8/AC-14', 'SPEC-8/AC-17' | SPEC-8/AC-09, SPEC-8/AC-13, SPEC-8/AC-14, SPEC-8/AC-17 | apps/api/src/calendar/mailer/calendar-mailer.ts, apps/api/src/calendar/mailer/recipients.ts, apps/api/test/calendar/calendar-mailer.test.ts | TK-01, TK-06 |
| [ ] | TK-08 | DSN-2/API-03 tạo sự kiện: kiểm SPEC-8/R-05, ghi event_guest, sự kiện lặp, Meet trước khi gửi (không có link thì xóa sự kiện vừa tạo, 502), múi giờ công ty; test đỏ 'SPEC-8/AC-10', 'SPEC-8/AC-11', 'SPEC-8/AC-12', 'SPEC-8/AC-43', 'SPEC-8/AC-57', 'SPEC-8/AC-58', 'SPEC-8/AC-81', 'SPEC-8/AC-84' theo fixtures/calendar-create.* | SPEC-8/AC-10, SPEC-8/AC-11, SPEC-8/AC-12, SPEC-8/AC-43, SPEC-8/AC-57, SPEC-8/AC-58, SPEC-8/AC-81, SPEC-8/AC-84, DSN-2/API-03 | apps/api/src/calendar/calendar-write.service.ts, apps/api/src/calendar/calendar.controller.ts, apps/api/src/calendar/dto/event.dto.ts, apps/api/src/calendar/event-guest.repository.ts, apps/api/test/calendar/calendar-create.test.ts | TK-04, TK-07 |
| [ ] | TK-09 | DSN-2/API-04 sửa (lần này, mọi lần) và DSN-2/API-05 hủy: chỉ người tổ chức, danh sách trường cố định, khách thêm và khách bỏ, CANCEL trước khi xóa, đã hủy trả already_cancelled; test đỏ 'SPEC-8/AC-07', 'SPEC-8/AC-08', 'SPEC-8/AC-16', 'SPEC-8/AC-18', 'SPEC-8/AC-19', 'SPEC-8/AC-44', 'SPEC-8/AC-82', 'SPEC-8/AC-83' theo fixtures/calendar-update.*, fixtures/calendar-cancel.* | SPEC-8/AC-07, SPEC-8/AC-08, SPEC-8/AC-16, SPEC-8/AC-18, SPEC-8/AC-19, SPEC-8/AC-44, SPEC-8/AC-82, SPEC-8/AC-83, DSN-2/API-04, DSN-2/API-05 | apps/api/src/calendar/calendar-write.service.ts, apps/api/src/calendar/calendar.controller.ts, apps/api/test/calendar/calendar-update-cancel.test.ts | TK-08 |
| [ ] | TK-10 | Kết quả một phần và DSN-2/API-07 gửi lại: calendar_pending_email chụp recipients, khóa theo dòng, giữ dòng khi lỗi; test đỏ 'SPEC-8/AC-53', 'SPEC-8/AC-54', 'SPEC-8/AC-91', 'SPEC-8/AC-92' | SPEC-8/AC-53, SPEC-8/AC-54, SPEC-8/AC-91, SPEC-8/AC-92, DSN-2/API-07 | apps/api/src/calendar/mailer/pending-email.repository.ts, apps/api/src/calendar/mailer/resend.service.ts, apps/api/src/calendar/calendar.controller.ts, apps/api/test/calendar/calendar-resend.test.ts | TK-09 |
| [ ] | TK-11 | Đồng bộ lời mời, đường chính: tìm Inbox và Spam theo To hoặc Cc, từ chối alias rỗng, import REQUEST (thêm calendar_id làm attendee, ghi event_guest), REPLY một khách, CANCEL theo iCalUID, bản ghi đã áp theo alias, đánh dấu fromSpam; test đỏ 'SPEC-8/AC-20', 'SPEC-8/AC-21', 'SPEC-8/AC-22', 'SPEC-8/AC-23', 'SPEC-8/AC-26', 'SPEC-8/AC-27', 'SPEC-8/AC-28', 'SPEC-8/AC-29', 'SPEC-8/AC-30', 'SPEC-8/AC-76', 'SPEC-8/AC-87' | SPEC-8/AC-20, SPEC-8/AC-21, SPEC-8/AC-22, SPEC-8/AC-23, SPEC-8/AC-26, SPEC-8/AC-27, SPEC-8/AC-28, SPEC-8/AC-29, SPEC-8/AC-30, SPEC-8/AC-76, SPEC-8/AC-87 | apps/api/src/calendar/sync/invitation-search.ts, apps/api/src/calendar/sync/invitation-sync.service.ts, apps/api/src/calendar/sync/applied-invitation.repository.ts, apps/api/test/calendar/invitation-sync.test.ts | TK-06, TK-08 |
| [ ] | TK-12 | Đồng bộ, đường lỗi: lỗi từng thư không dừng lượt, temporary và discarded theo DSN-2/RZ-11, thư không đọc được báo một lần; test đỏ 'SPEC-8/AC-31', 'SPEC-8/AC-32', 'SPEC-8/AC-33', 'SPEC-8/AC-34' | SPEC-8/AC-31, SPEC-8/AC-32, SPEC-8/AC-33, SPEC-8/AC-34 | apps/api/src/calendar/sync/invitation-sync.service.ts, apps/api/src/calendar/sync/applied-invitation.repository.ts, apps/api/test/calendar/invitation-sync-failures.test.ts | TK-11 |
| [ ] | TK-13 | Lời mời lặp: import chuỗi, đổi hoặc hủy một lần lặp áp vào lần đó theo UID và RECURRENCE-ID; test đỏ 'SPEC-8/AC-40', 'SPEC-8/AC-41', 'SPEC-8/AC-42' | SPEC-8/AC-40, SPEC-8/AC-41, SPEC-8/AC-42 | apps/api/src/calendar/sync/occurrence-apply.ts, apps/api/src/calendar/sync/invitation-sync.service.ts, apps/api/test/calendar/invitation-recurring.test.ts | TK-12 |
| [ ] | TK-14 | DSN-2/API-06 RSVP: kiểm khách theo event_guest, không phải người tổ chức, ghi theo calendar_id kèm đủ attendee, đọc lại, gửi REPLY; test đỏ 'SPEC-8/AC-35', 'SPEC-8/AC-37', 'SPEC-8/AC-38', 'SPEC-8/AC-39' theo fixtures/calendar-rsvp.* | SPEC-8/AC-35, SPEC-8/AC-37, SPEC-8/AC-38, SPEC-8/AC-39, DSN-2/API-06 | apps/api/src/calendar/rsvp.service.ts, apps/api/src/calendar/calendar.controller.ts, apps/api/test/calendar/rsvp.test.ts | TK-11 |
| [ ] | TK-15 | DSN-2/API-08 thêm và gỡ Meet: requestId theo số lần gỡ, đọc lại link, 429 giữ nguyên sự kiện, từ chối sự kiện nhận được; import giữ link người tổ chức; test đỏ 'SPEC-8/AC-59', 'SPEC-8/AC-60', 'SPEC-8/AC-61', 'SPEC-8/AC-62' theo fixtures/calendar-meet.* | SPEC-8/AC-59, SPEC-8/AC-60, SPEC-8/AC-61, SPEC-8/AC-62, DSN-2/API-08 | apps/api/src/calendar/meet.service.ts, apps/api/src/calendar/calendar.controller.ts, apps/api/test/calendar/meet.test.ts | TK-11 |
| [ ] | TK-16 | DSN-2/API-09 đồng bộ một lượt mỗi alias (advisory lock, 409 khi đang chạy), tóm tắt có indexLagNote; test đỏ 'SPEC-8/AC-56', 'SPEC-8/AC-88' theo fixtures/calendar-sync.* | SPEC-8/AC-56, SPEC-8/AC-88, DSN-2/API-09 | apps/api/src/calendar/sync/sync.controller.ts, apps/api/src/calendar/sync/invitation-sync.service.ts, apps/api/test/calendar/sync-endpoint.test.ts | TK-13 |
| [ ] | TK-17 | DSN-2/API-10 và trường `invitation` của chi tiết thư (DSN-2/API-11): đồng bộ (chờ lượt đang chạy) rồi tra theo iCalUID, không thấy thì ngày từ DTSTART hoặc header Date; test đỏ 'SPEC-8/AC-93', 'SPEC-8/AC-94' theo fixtures/calendar-invitation-target.*, fixtures/mail-thread-invitation.* | SPEC-8/AC-93, SPEC-8/AC-94, DSN-2/API-10, DSN-2/API-11 | apps/api/src/calendar/invitation-target.service.ts, apps/api/src/calendar/calendar.controller.ts, apps/api/src/mail/thread-detail.service.ts, apps/api/test/calendar/invitation-target.test.ts | TK-16 |
| [ ] | TK-18 | Web: màn hình lịch bằng FullCalendar (DSN-2/DEC-03) với CSS theo SRC-39, view ngày, tuần, tháng, thứ Hai đầu tuần, múi giờ công ty, skeleton khi tải, tuần rỗng không câu báo, banner lỗi, giá trị lời mời chỉ là text, luật ESLint cấm dangerouslySetInnerHTML; route trong App; test đỏ 'SPEC-8/AC-50', 'SPEC-8/AC-67', 'SPEC-8/AC-68', 'SPEC-8/AC-69', 'SPEC-8/AC-70', 'SPEC-8/AC-71', 'SPEC-8/AC-72', 'SPEC-8/AC-73', 'SPEC-8/AC-74', 'SPEC-8/AC-75', 'SPEC-8/AC-89', 'SPEC-8/AC-90' trên fixture | SPEC-8/AC-50, SPEC-8/AC-67, SPEC-8/AC-68, SPEC-8/AC-69, SPEC-8/AC-70, SPEC-8/AC-71, SPEC-8/AC-72, SPEC-8/AC-73, SPEC-8/AC-74, SPEC-8/AC-75, SPEC-8/AC-89, SPEC-8/AC-90 | apps/web/src/calendar/CalendarScreen.tsx, apps/web/src/calendar/CalendarScreen.test.tsx, apps/web/src/calendar/calendar.css, apps/web/src/calendar/api.ts, apps/web/src/calendar/calendar-routes.tsx, apps/web/src/App.tsx, apps/web/package.json, pnpm-lock.yaml, eslint.config.mjs | TK-04, TK-05 |
| [ ] | TK-19 | Web: form và chi tiết sự kiện (Meet, Join, ghi chú cho vào, nhãn link từ nội dung, dấu Meet trên lưới, không có ô truy cập mở); test đỏ 'SPEC-8/AC-63', 'SPEC-8/AC-64', 'SPEC-8/AC-65', 'SPEC-8/AC-79', 'SPEC-8/AC-80' | SPEC-8/AC-63, SPEC-8/AC-64, SPEC-8/AC-65, SPEC-8/AC-79, SPEC-8/AC-80 | apps/web/src/calendar/EventForm.tsx, apps/web/src/calendar/EventDetail.tsx, apps/web/src/calendar/EventDetail.test.tsx, apps/web/src/calendar/EventForm.test.tsx | TK-18 |
| [ ] | TK-20 | Web: kích hoạt đồng bộ khi mở, Refresh, tab hiện lại, tối đa một lời gọi; đổi tuần không đồng bộ; dòng tóm tắt; test đỏ 'SPEC-8/AC-55' | SPEC-8/AC-55 | apps/web/src/calendar/sync-trigger.ts, apps/web/src/calendar/sync-trigger.test.ts, apps/web/src/calendar/CalendarScreen.tsx | TK-18 |
| [ ] | TK-21 | Web: thẻ "Đây là lời mời họp" trong thư, bấm mở lịch qua DSN-2/API-10; test đỏ 'SPEC-8/AC-66' | SPEC-8/AC-66 | apps/web/src/mail/InvitationCard.tsx, apps/web/src/mail/InvitationCard.test.tsx, apps/web/src/mail/ConversationScreen.tsx | TK-18, TK-17 |
| [ ] | TK-22 | CẦN GOOGLE THẬT, CẦN OWNER: test phát hành trên hub thử nghiệm: RSVP cùng hub 5 lần liên tiếp, thư mời hiện Accept/Decline ở Gmail và Outlook; Workspace admin nhập lại toàn bộ danh sách scope có thêm scope calendar (DSN-2/IC-05); test đỏ 'SPEC-8/AC-36' | SPEC-8/AC-36, DSN-2/IC-05 | apps/api/test/google-real/calendar-rsvp.real.test.ts, infra/ops/calendar-scope-runbook.md | TK-14 |
| [ ] | TK-23 | Tích hợp: e2e chạy web thật trên api thật với Google giả qua các luồng tạo, sửa, hủy, nhận lời mời, RSVP, Meet, xem lịch | SPEC-8/F-01, SPEC-8/F-02, SPEC-8/F-03, SPEC-8/F-04, SPEC-8/F-05, SPEC-8/F-06 | e2e/calendar-ui.spec.ts | TK-19, TK-20, TK-21, TK-15, TK-10 |
| [x] | TK-24 | Bước cấp phát `calendar` không còn ghi dấu "chưa thực hiện" khi lịch đã được tạo thật: cổng WorkspacePreparer có cờ hoãn riêng cho từng bước (drive_folder vẫn hoãn); worker nạp CalendarModule để bước calendar chạy thật ở cả worker; test đỏ: dòng provisioning_step của bước calendar không có DEFERRED_NOTE, dòng drive_folder vẫn có | DSN-2/RZ-01, DSN-2/CMP-02 | apps/api/src/provisioning/workspace-preparer.port.ts, apps/api/src/provisioning/steps/calendar.step.ts, apps/api/src/provisioning/steps/drive-folder.step.ts, apps/api/src/provisioning/google-workspace-preparer.ts, apps/api/src/provisioning/deferred-workspace-preparer.ts, apps/api/src/worker.module.ts, apps/api/test/provisioning/calendar-step-note.test.ts | TK-03 |
| [x] | TK-25 | Probe kiểm vai trò của SPEC-1 không chiếm route thật của lịch: stub `CalendarProbe` chuyển sang `GET /api/calendar/probe`, `MAILBOX_PATHS` của roles.test đổi theo; test đỏ: 'SPEC-1/AC-32' fail ở `/api/calendar/events` sau khi PLAN-9/TK-04 có route thật | DSN-2/API-01 | apps/api/test/support/mailbox-probes.ts, apps/api/test/auth/roles.test.ts | TK-04 |

## 8. Notes

- Migration lấy số 0041 vì 0040 là số cao nhất hiện có (apps/api/src/db/migrations/0040_mail_support.sql).
- DSN-2/RSK-03: bốn bảng mới phải vào danh sách bảng khôi phục khi PLAN-5/TK-13 viết `restore-tables.ts`; tệp đó chưa tồn tại nên không nằm trong Files của PLAN này.
- PLAN-5/TK-40 (e2e Calendar và Drive) chờ cả Drive; TK-23 ở đây chỉ phủ Calendar.
- Danh sách khách áp cho cả chuỗi lặp (DSN-2/DM-08); sửa "lần này" không đổi khách.
- TK-01: Google không nhận `sendUpdates` ở `events.import`, `calendars.insert/patch`, và `events.delete` không có body; DSN-2/IC-01 được hiện thực là `sendUpdates=none` ở mọi lệnh Google nhận tham số đó, timeZone ở mọi lệnh ghi có body. Import không bao giờ gửi thư nên ý của DSN-2/IC-01 vẫn giữ.
- TK-01 đặt `CALENDAR_SCOPE` tạm trong calendar.client.ts và chưa đăng ký client vào module Nest; TK-03 chuyển sang `GOOGLE_SCOPES` và nối module.
- TK-05: SPEC-8/AC-78 chưa chốt dạng link quay số (`tel:`, dấu phân cách PIN không phải chữ số); hàm chỉ lọc chữ số. Hỏi owner trước TK-19.
- TK-04: sự kiện cả ngày trả `start`/`end` dạng `YYYY-MM-DD`; location, description rỗng trả null; `recurrence` là dòng `RRULE:` hoặc null (lần lặp lấy từ sự kiện gốc). Đây là hình dạng API, không đổi hành vi SPEC.
- Gửi lại thư hủy lấy iCalUID và SEQUENCE bằng `events.get` theo event_id, vì sự kiện đã xóa vẫn đọc được dạng cancelled (SRC-1#L412); DSN-2/DM-15 không cần cột thêm.
