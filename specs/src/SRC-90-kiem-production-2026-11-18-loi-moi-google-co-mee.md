---
id: SRC-90
title: Kiểm production 2026-11-18: lời mời Google có Meet
version: 1.0.0
status: approved
owner: HoaNguyen
kind: spike-findings
received: 2026-11-18
from: claude
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-18
approved_hash: sha256:3d258e8f224a85a2c9474c11
---
Kiểm trên production 2026-11-18 (https://mailalias.inapps.technology, alias dev-test-2@inapps.net), lời mời Google Calendar "HoaND test" do owner gửi lúc 06:13:50 UTC, có Google Meet, không gắn tệp Drive.

GET /api/mail/threads/1a1ed4a4c0b5e5cf?view=inbox, messages[0].attachments:
[{"id":"0.2","name":"invite.ics","size":1707,"mimeType":"text/calendar"},{"id":"1","name":"invite.ics","size":1707,"mimeType":"application/ics"}]
Màn hình hiện "Đính kèm (2)" với hai thẻ invite.ics cùng 1,7 KB.

Nội dung invite.ics (phần 0.2), các dòng liên quan, nguyên văn:
PRODID:-//Google Inc//Google Calendar 70.9054//EN
METHOD:REQUEST
UID:3fse7b4nuqr1c84rrokrsqf4ua@google.com
X-GOOGLE-CONFERENCE:https://meet.google.com/xnn-asjn-efc
DESCRIPTION:-::~:~::~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~::~:~::-\nJoin with Google Meet: https://meet.google.com/xnn-asjn-efc\nOr dial: (US) +1 601-688-3543 PIN: 679125431#\nMore phone numbers: https://tel.meet/xnn-asjn-efc?pin=5509582907807&hs=7\n\nLearn more about Meet at: https://support.google.com/a/users/answer/9282720\n\nPlease do not edit this section.\n-::~:~::~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~::~:~::-
LOCATION:https://meet.google.com/xnn-asjn-efc
Tệp ICS không có dòng ATTACH (lời mời này không gắn tệp).

Sau đồng bộ, GET /api/calendar/events?from=2026-11-16&to=2026-11-22, sự kiện "HoaND test": "hasMeet":false.
GET /api/calendar/events/3fse7b4nuqr1c84rrokrsqf4ua: "location":"https://meet.google.com/xnn-asjn-efc", "meet":null, "description":"".
Chi tiết sự kiện vì vậy hiện "Không có cuộc họp video" dù tệp ICS có X-GOOGLE-CONFERENCE và LOCATION là link Meet.

Chưa kiểm: lời mời có gắn tệp Drive (ATTACH) — cần một lời mời khác có tệp.

Lần kiểm thứ hai, cùng ngày, lời mời Google Calendar "Test attach file" (gửi 06:19:42 UTC tới dev-test-2@inapps.net), có Google Meet và một tệp Drive gắn vào sự kiện.

GET /api/mail/threads/1a1ed4fb0d253cf3?view=inbox, messages[0].attachments:
[{"id":"0.2","name":"invite.ics","size":1870,"mimeType":"text/calendar"},{"id":"1","name":"invite.ics","size":1870,"mimeType":"application/ics"}]
Link Drive trong thân thư: https://drive.google.com/open?id=1jcLptxUs86AlXykaIMtP1CCyeIVjBHrr

Các dòng của invite.ics (đã nối dòng gập), nguyên văn:
UID:2d9f9m95lq1f3ptub8posdh44s@google.com
X-GOOGLE-CONFERENCE:https://meet.google.com/iik-cozj-jmf
LOCATION:Ho Chi Minh City\, Ho Chi Minh\, Vietnam\; https://meet.google.com/iik-cozj-jmf
ATTACH;FILENAME=InApps_Leadership_Operating_Sheet_Q3.xlsx;FMTTYPE=application/vnd.openxmlformats-officedocument.spreadsheetml.sheet:https://drive.google.com/open?id=1jcLptxUs86AlXykaIMtP1CCyeIVjBHrr

Sau đồng bộ, GET /api/calendar/events/<id> của "Test attach file": "hasMeet":false, "location":"Ho Chi Minh City, Ho Chi Minh, Vietnam; https://meet.google.com/iik-cozj-jmf", "meet":null; đối tượng trả về không có trường attachments.
