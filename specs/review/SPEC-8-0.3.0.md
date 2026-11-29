---
reviewer: codex
model: gpt-6-sol (config.toml)
rules: sha256:8b2afb3d2d66
date: 2026-11-18
review_of: SPEC-8
version: 0.3.0
reviewed_hash: sha256:f1dddd8c9fd5ee12c63cd286
---

# Review SPEC-8 0.3.0

- Reviewer: codex (codex-cli 0.169.0-alpha.11.1), model gpt-6-sol (config.toml), bộ luật sha256:8b2afb3d2d66
- Ngày: 2026-11-18
- Kết quả: **cần sửa**

## Tệp đã đọc

- specs/spec/SPEC-8-lich-calendar-meet.rev.md
- specs/brief/BRIEF-1-alias-mail-app.md
- specs/src/SRC-87-phan-hoi-kiem-thu-2026-11-18-invitation-dinh-kem.md
- specs/src/SRC-88-owner-answers-2026-11-18-src-87-invitation-dinh-.md
- specs/src/SRC-1-alias-mail-app-product-requirements-v2-google-sh.md
- specs/src/SRC-48-owner-answers-2026-11-05-spec-8.md
- specs/src/SRC-51-owner-answers-2026-11-05-spec-8-review-round.md
- specs/src/SRC-49-owner-answers-2026-11-05-spec-8-calendar-screen-.md
- specs/src/SRC-78-design-system-mail-alias-1-3-che-do-toi.md
- specs/src/SRC-62-design-system-mail-alias-1-2-mau-theo-logo.md
- specs/src/SRC-39-design-system-mail-alias-1-1-lam-moi-phan-nhin.md
- specs/src/SRC-61-owner-doi-mau-giao-dien-theo-logo-inapps.md
- ../../../../../.claude/plugins/cache/skyline-plugin/skyline-guard/0.12.0/reference/spec-logic.md

## Phát hiện

| Mục | Vị trí | Loại | Phát hiện | Tình huống bác bỏ | Câu hỏi / cách giải quyết |
| --- | --- | --- | --- | --- | --- |
| R-25 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:116` | 2 Missing path | SPEC chưa có rule hoặc AC cho khu Đính kèm trong email lời mời. SRC-87#L17 nêu tệp hiện chỉ là link trong nội dung email; SRC-88#L18 yêu cầu «sau khi đồng bộ, lấy trường attachments của sự kiện trên Calendar» để hiện thẻ trong email. | Email lời mời có tệp Drive, sự kiện Calendar hiện thẻ tệp nhưng cuối email vẫn chỉ có link trong nội dung; AC-97 chỉ mở chi tiết sự kiện. | Chủ dự án xác nhận khu Đính kèm của email lời mời phải hiện các thẻ lấy từ Event.attachments sau đồng bộ, kể cả khi thư không có tệp MIME ngoài invite.ics, đúng không? |
| AC-97 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:308` | 6 Weak AC | AC bắt đầu từ sự kiện đã có hai tệp, nên không chứng minh tệp đi từ Invitation qua đồng bộ vào Event.attachments. SRC-87#L22 báo thiếu tệp khi mở Invitation trên Calendar; SRC-88#L18 nói «sau khi đồng bộ, lấy trường attachments của sự kiện trên Calendar». | Đồng bộ lời mời có link Drive nhưng không lấy attachments của sự kiện; AC-97 vẫn có thể đạt với dữ liệu sự kiện dựng sẵn. | Có cần một AC bắt đầu từ thư mời Google, chạy đồng bộ, rồi kiểm tra chính các tệp đó trong chi tiết sự kiện không? |
| R-18 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:177` | 5 Ambiguity | Đường lỗi hủy nói kết quả một phần nhưng không xác định trạng thái sự kiện. SRC-1#L154 yêu cầu gửi thư hủy «before removing the event»; SRC-1#L158 chỉ định kết quả một phần khi thay đổi đã lưu mà email lỗi. | A xác nhận hủy, thư tới khách lỗi: không rõ sự kiện còn active để gửi lại hay đã cancelled và bị ẩn theo R-22; AC-18 chỉ thử gửi thành công. | Khi thư hủy lỗi, sự kiện giữ active hay chuyển cancelled, người dùng thấy gì, và Gửi lại dựa trên trạng thái nào? |
| R-06 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:144` | 1 Unsupported | Hàng `N \| -` chặn lưu cả sự kiện không có khách. SRC-51#L21 hỏi riêng ca «tạo sự kiện có khách» và L22 trả lời «Không lưu»; SRC-1#L156 chỉ yêu cầu từ chối gửi khi không có send-as. | Alias thiếu send-as tạo sự kiện cá nhân không có khách; bảng từ chối lưu dù không có thư cần gửi. AC-13 chỉ thử một khách. | Alias chưa có send-as có được lưu sự kiện không có khách không? |
| AC-79 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:289` | 6 Weak AC | AC cho link chỉ trong mô tả kiểm ghi nguồn và không có nút gỡ, nhưng không kiểm Join, mã họp hay bỏ thông báo không có video. SRC-88#L27 yêu cầu «quét cả location lẫn mô tả ... hiện Join và mã họp ... không còn “Không có cuộc họp video”». | Link trong mô tả được ghi nguồn nhưng thiếu Join, thiếu mã hoặc vẫn báo không có cuộc họp; AC-79 vẫn đạt. | Link chỉ trong mô tả có phải hiện cùng khối Join và mã họp, đồng thời bỏ thông báo không có video, như link trong địa điểm không? |
| R-21 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:110` | 5 Ambiguity | Rule nhận link từ địa điểm hoặc mô tả nhưng không chọn link nào khi cả hai khác nhau. SRC-88#L27 chỉ nói «quét cả location lẫn mô tả»; AC-79 và AC-95 mỗi cái chỉ thử một nơi. | Địa điểm chứa mã Meet A, mô tả chứa mã Meet B: nút Join và mã hiển thị chưa có kết quả xác định. | Khi địa điểm và mô tả có hai mã Meet hợp lệ khác nhau, ưu tiên mã nào, hay phải báo xung đột? |
| R-11 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:100` | 2 Missing path | Nguồn SRC-1#L339 yêu cầu lời mời «older than the version already on the calendar» được bỏ qua; F-03#L185 nhắc tới bản cũ, nhưng R-11 và các AC không định nghĩa hoặc thử thứ tự phiên bản. | Bản sửa 15:00 được áp trước, email cũ 10:00 đến sau và đưa sự kiện lùi về 10:00; AC-31 chỉ thử thư hỏng. | Bản lời mời cũ hơn bản đã áp phải được nhận diện bằng trường nào, có bị bỏ qua và chỉ báo một lần không? |
| AC-84 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:294` | 6 Weak AC | AC dùng 09:00 trước và sau ngày đổi giờ, chưa thử giờ không tồn tại hoặc xuất hiện hai lần. SRC-1#L165 yêu cầu «correct daylight-saving rules»; R-14 nhắc quy tắc giờ mùa hè. | Với Europe/Berlin, người dùng nhập 02:30 vào ngày chuyển sang giờ mùa hè hoặc ngày quay lại giờ chuẩn; cách lưu thời điểm chưa xác định và AC-84 không phân biệt được các cách xử lý sai. | Giờ địa phương không tồn tại và giờ lặp khi đổi giờ mùa hè phải bị từ chối hay được quy đổi theo quy tắc nào? |
| R-13 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:102` | 6 Weak AC | Rule nhận tạo và sửa lặp ngày, tuần, tháng, kết thúc theo ngày hoặc số lần; SRC-1#L169 cũng nêu «daily, weekly or monthly, ending on a date or after a number of occurrences». Các AC-40–44 và AC-82–83 chỉ dùng chuỗi hằng tuần. | Chuỗi hằng tháng bắt đầu ngày 31 hoặc chuỗi kết thúc đúng ngày giới hạn có thể sinh sai số lần mà mọi AC hiện có vẫn đạt. | Ngày 31 trong chuỗi hằng tháng và ngày kết thúc đúng bằng một lần lặp được xử lý thế nào, và có cần AC cho lặp ngày, tháng, hai kiểu kết thúc không? |
| R-01 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:90` | 2 Missing path | Rule yêu cầu tạo bù đúng một lịch; SRC-1#L148 cũng nói lần mở đầu «creates exactly one calendar». AC-01 mở hai lần tuần tự, AC-02 mở một lần, chưa thử hai lượt mở đồng thời. | Hai tab của cùng alias mở Calendar cùng lúc khi lịch đã bị xóa, mỗi lượt tạo một lịch. | Hai lượt mở Calendar đồng thời khi chưa có lịch phải cùng dùng một lịch được tạo bù, đúng không? |
| R-27 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:111` | 8 Missing screen state | Rule và AC-97/98 chỉ mô tả tên tệp ngắn hoặc không có tệp. SRC-88#L18 yêu cầu lấy «tên, loại, link Drive» để hiện thẻ, nhưng không nêu cách hiện tên dài; SRC-78#L62 chỉ quy định cắt dòng cho tiêu đề và snippet. | inference: tên tệp rất dài làm tràn thẻ hoặc đẩy nút Mở khỏi màn hình; AC-97 dùng hai tên ngắn nên không bắt được. | Tên tệp dài trong thẻ Đính kèm phải xuống dòng hay cắt gọn, và người dùng xem đầy đủ tên bằng cách nào? |
| R-27 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:111` | 2 Missing path | Rule mở link tệp và nguồn SRC-88#L21 nói «mở fileUrl của Google trong tab mới, quyền xem do Google quyết định», nhưng không định nghĩa trường hợp URL không thuộc Google. SRC-1#L275 chỉ đặt quy tắc kiểm link họp. | inference: một sự kiện nhập có attachment URL ngoài Google; AC-97 chỉ dùng link Google hợp lệ nên không kiểm nút Mở sẽ dẫn tới đâu. | fileUrl của tệp phải thuộc những host nào; nếu URL khác hoặc thiếu URL thì ẩn nút Mở hay hiện lỗi? |

## Ba điểm hàng đầu

- R-25: Thiếu đường hiển thị thẻ đính kèm ở email, là vấn đề SRC-87#L17–18 nêu trực tiếp.
- AC-97: Chưa chứng minh đường đồng bộ Invitation → Event.attachments → chi tiết sự kiện.
- R-18/F-02: Gửi thư hủy lỗi chưa có trạng thái sự kiện và cách gửi lại xác định.

## Chưa kiểm

- Không kiểm mã nguồn hoặc chạy test; đây là review chỉ đọc của artifact và nguồn.

## Bị loại

0 finding thiếu path:line hợp lệ. Đầu ra thô: `/Users/honda/.skyline-guard/reports/mailalias/2026-11-18-codex-SPEC-8-0.3.0.raw.log`

## Reviewer Claude

Subagent mới, chỉ đọc bộ revision (SPEC-5 1.5.0, SPEC-8 0.3.0, DSN-2 0.2.0), cha và SRC-87, SRC-88, SRC-1; 2026-11-18.

| Mục | Loại | Phát hiện | Cách giải quyết |
| --- | --- | --- | --- |
| R-27, DF-15 | 1 | Link tệp không lọc host; link lừa đảo sau nút "Mở" | Owner: chỉ drive.google.com, docs.google.com (SRC-89#L18); R-27 sửa; AC-99 |
| R-16 | 2 | Tên tệp không thuộc danh sách văn bản thuần | R-16 thêm tên tệp; AC-102 |
| R-27 | 8, 2 | Tên dài, cập nhật hay hủy sau lần đồng bộ đầu | R-27 theo lần cập nhật mới nhất; tên dài còn mở cho PLAN (dùng quy tắc thẻ của SPEC-5/R-14) |
| R-21 | 5, 2 | Mã trần thành Join giả; nguồn nào thắng; dấu lưới; nút thêm Meet | Owner chốt (SRC-89#L21); R-21 sửa; AC-100, AC-101 |
| AC-79, AC-95, AC-97 | 6 | Thiếu giá trị cụ thể, ghi chú cho vào, bấm tên tệp | AC sửa |
| Luồng §7 bước 3 | 5 | Câu đọc ngược | Viết lại |
| DF-15 nguồn tệp | 1 | ATTACH chưa kiểm trên thư thật | Đã kiểm: có ATTACH link Drive (SRC-90#L46); AC-103 dùng thư thật |

Ba điểm hàng đầu: link tệp không lọc host (đã sửa); Meet trong văn bản mơ hồ (đã sửa); nguồn danh sách tệp chưa kiểm (đã kiểm, SRC-90).

Phát hiện của Codex trên mục không đổi trong revision này (R-01, R-06, R-11, R-13, R-18, AC-84) để mở cho owner, ngoài phạm vi change SRC-87. Phát hiện Codex trùng với bảng trên (R-21, R-27, AC-79, AC-97) đã giải quyết như trên.
