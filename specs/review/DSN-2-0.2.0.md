---
reviewer: codex
model: gpt-6-sol (config.toml)
rules: sha256:8b2afb3d2d66
date: 2026-11-18
review_of: DSN-2
version: 0.2.0
reviewed_hash: sha256:9b0f2d0489efe77907a71068
---

# Review DSN-2 0.2.0

- Reviewer: codex (codex-cli 0.169.0-alpha.11.1), model gpt-6-sol (config.toml), bộ luật sha256:8b2afb3d2d66
- Ngày: 2026-11-18
- Kết quả: **cần sửa**

## Tệp đã đọc

- specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md
- specs/spec/SPEC-8-lich-calendar-meet.rev.md
- specs/brief/BRIEF-1-alias-mail-app.md
- specs/src/SRC-87-phan-hoi-kiem-thu-2026-11-18-invitation-dinh-kem.md
- specs/src/SRC-88-owner-answers-2026-11-18-src-87-invitation-dinh-.md
- specs/src/SRC-78-design-system-mail-alias-1-3-che-do-toi.md
- specs/src/SRC-1-alias-mail-app-product-requirements-v2-google-sh.md
- specs/src/SRC-51-owner-answers-2026-11-05-spec-8-review-round.md
- specs/src/SRC-39-design-system-mail-alias-1-1-lam-moi-phan-nhin.md
- specs/src/SRC-52-owner-answers-2026-11-05-dsn-2-decisions.md
- specs/src/SRC-48-owner-answers-2026-11-05-spec-8.md
- specs/src/SRC-62-design-system-mail-alias-1-2-mau-theo-logo.md
- specs/src/SRC-61-owner-doi-mau-giao-dien-theo-logo-inapps.md
- specs/src/SRC-49-owner-answers-2026-11-05-spec-8-calendar-screen-.md
- ../../../../../.claude/plugins/cache/skyline-plugin/skyline-guard/0.12.0/reference/spec-logic.md

## Phát hiện

| Mục | Vị trí | Loại | Phát hiện | Tình huống bác bỏ | Câu hỏi / cách giải quyết |
| --- | --- | --- | --- | --- | --- |
| RZ-27 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:108` | 2 Missing path | DSN chỉ lấy tệp từ ICS ATTACH, trong khi SRC-88#L17 nói tệp Drive của lời mời Google “chỉ nằm dưới dạng link trong nội dung thư” và SRC-88#L18 yêu cầu lấy attachments từ sự kiện sau đồng bộ. | inference: Thư có link Drive trong nội dung nhưng không có ATTACH tương ứng; cả chi tiết lịch lẫn thẻ mail đều không có tệp. SPEC-8/AC-97–98 chỉ thử sự kiện đã có sẵn attachments. | Khi ICS không có ATTACH nhưng thư có link Drive, nguồn nào sẽ điền event.attachments; nếu sự kiện Google cũng không có attachments thì người dùng thấy gì? |
| RZ-27 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:108` | 1 Unsupported | Bộ lọc chỉ kiểm scheme https, rộng hơn yêu cầu mở “fileUrl của Google” ở SRC-88#L21 và “link của Google” ở SPEC-8/R-27#L111. | inference: Người gửi đặt ATTACH:https://drive.google.com.evil.example/x; thẻ Đính kèm có nút Mở tới host đó. SPEC-8/AC-97 chỉ thử link Google hợp lệ, không thử link giả. | Chỉ URL tệp do Google trả với host Google được xác thực mới được mở, hay mọi ATTACH https từ người gửi đều được phép? |
| API-11 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:76` | 8 Missing screen state | API trả attachments cho thư nhưng DSN không nêu cách hiện khu Attachments hoặc cập nhật nó sau đồng bộ, dù SRC-87#L17–18 yêu cầu tệp hiện riêng ở khu đó và SRC-88#L18 nói lấy từ sự kiện sau đồng bộ. | inference: Alias mở thư trước khi lời mời vào lịch, rồi đồng bộ thành công; khu Attachments của thư vẫn trống. Không có AC cho khu tệp trong mail; SPEC-8/AC-97–98 chỉ kiểm chi tiết sự kiện. | Trong mail, khu Attachments hiện gì khi chưa đồng bộ hoặc đồng bộ lỗi, và tự cập nhật thế nào khi đồng bộ xong? |
| RZ-27 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:108` | 3 Contradiction | DSN chỉ gắn link vào nút Mở, còn SPEC-8/R-27#L111 yêu cầu bấm nút hoặc tên tệp đều mở link; SRC-88#L21 chỉ nhắc nút Mở. | inference: Bấm tên Agenda.pdf không mở tệp; SPEC-8/AC-97#L308 chỉ bấm nút nên không bắt được sai khác. | Tên tệp cũng phải bấm được để mở cùng link như nút Mở chứ? |
| DM-08 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:52` | 1 Unsupported | Lưu address bằng lower() làm mất cách viết gốc, trái với “exactly as entered” tại SRC-1#L155 và “đúng như nhập” tại SPEC-8/DF-08#L54. | inference: Nhập Jane.Doe@example.com rồi mở lại danh sách khách chỉ còn jane.doe@example.com; SPEC-8/AC-17#L228 không thử đọc lại cách viết gốc. | Có cần giữ nguyên địa chỉ khách để hiển thị và gửi, đồng thời dùng giá trị chuẩn hóa riêng chỉ để so sánh không? |
| DM-15 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:59` | 5 Ambiguity | DSN chụp người nhận nhưng dựng lại nội dung khi gửi lại, trong khi SRC-1#L158 yêu cầu gửi lại “that email” và SPEC-8/R-18#L107 gọi là “thư đó”. | inference: Bản sửa 10:00 gửi lỗi, sự kiện sau đó đổi thành 11:00; gửi lại việc cũ có thể tạo thư mang nội dung hoặc SEQUENCE mới. SPEC-8/AC-54#L265 và AC-91#L302 chỉ thử sự kiện không đổi. | Gửi lại đúng nội dung và SEQUENCE đã thất bại, hay gửi trạng thái mới nhất rồi gộp hoặc bỏ việc gửi chờ cũ? |
| RZ-18 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:99` | 2 Missing path | Khóa dòng gửi chờ chỉ chặn hai lượt đồng thời, chưa giải quyết cam kết khách nhận một thư của SRC-51#L24 khi kết quả gửi không rõ. | inference: Gmail đã nhận thư nhưng tiến trình dừng trước khi xóa calendar_pending_email; lần Gửi lại sau phát thêm bản sao. SPEC-8/AC-91#L302 chỉ thử hai lần bấm liên tiếp. | Cam kết khách chỉ nhận một thư có áp dụng khi Gmail đã nhận thư nhưng app mất phản hồi hoặc khởi động lại không? |
| RZ-01 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:82` | 2 Missing path | DSN tạo lịch ở Google rồi mới ghi alias_calendar, chưa có đường nhận lại lịch khi hai bước bị ngắt, dù SRC-1#L148 yêu cầu lần đầu tạo đúng một lịch và lần sau dùng lại. | inference: Tiến trình dừng sau calendars.insert nhưng trước INSERT; lần mở tiếp theo tạo lịch thứ hai. SPEC-8/AC-01–02#L212–213 không thử ngắt giữa hai bước. | App nhận lại lịch đã tạo trên Google bằng dấu hoặc cách tra cứu nào nếu chưa kịp ghi alias_calendar? |
| API-10 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:75` | 3 Contradiction | Khi DTSTART không đọc được, DSN dùng header Date của thư, không bảo đảm “đúng ngày đó” theo SRC-51#L26 và SPEC-8/R-25#L116. | inference: Lời mời họp 12/11 được gửi ngày 10/11 với ICS hỏng; thẻ mở lịch ngày 10/11. SPEC-8/AC-94#L305 giả định biết ngày họp dù dữ liệu lịch không đọc được. | Khi không đọc được DTSTART, ngày đích lấy từ đâu; nếu không xác định được thì mở ngày gửi thư hay báo không xác định? |
| API-11 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:76` | 2 Missing path | API chọn attachments của sự kiện chỉ theo iCalUID, còn SRC-1#L417 và SPEC-8/R-13#L102 phân biệt từng lần lặp bằng ngày của occurrence. | inference: Lời mời sửa riêng lần lặp thứ hai mang tệp khác sự kiện gốc; thẻ mail hiện tệp của sai lần lặp. Không có AC cho đính kèm của occurrence. | Với lời mời cho một lần lặp, thẻ mail phải ghép theo UID cùng RECURRENCE-ID hoặc ngày gốc chứ? |
| RZ-06 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:87` | 5 Ambiguity | DSN yêu cầu gửi CANCEL cho mọi khách rồi mới xóa, nhưng RZ-18#L99 mô tả kết quả một phần sau khi thay đổi đã lưu; SRC-1#L154 yêu cầu gửi trước khi xóa còn SRC-1#L158 yêu cầu báo lỗi gửi sau khi lưu. | inference: Trong ba khách, hai thư CANCEL đi được và thư thứ ba lỗi; DSN chưa xác định sự kiện còn active hay đã hủy, ai được gửi lại. SPEC-8/AC-18#L229 chỉ thử khi cả ba thư thành công. | Nếu gửi CANCEL thất bại một phần, sự kiện có bị hủy ngay không, khách nào vào hàng gửi lại và giao diện báo trạng thái nào? |
| RZ-08 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:89` | 3 Contradiction | Câu “CANCEL → xóa sự kiện khớp iCalUID” không phân biệt một lần lặp, trái với RZ-13#L94 và SRC-1#L417 yêu cầu hủy riêng occurrence. | inference: CANCEL có UID của chuỗi và RECURRENCE-ID của lần thứ hai xóa cả chuỗi nếu theo RZ-08; SPEC-8/AC-42#L253 đòi chỉ lần thứ hai biến mất. | CANCEL có RECURRENCE-ID phải hủy riêng instance, còn CANCEL không có RECURRENCE-ID mới hủy cả chuỗi, đúng không? |
| RZ-15 | `specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md:96` | 2 Missing path | Ánh xạ múi giờ chưa quy định giờ địa phương không tồn tại hoặc xuất hiện hai lần khi đổi giờ mùa hè, dù SRC-1#L165 yêu cầu quy tắc daylight-saving đúng. | inference: Với Europe/Berlin, lời mời lúc 02:30 vào ngày chuyển giờ có thể không có hoặc có hai thời điểm hợp lệ; SPEC-8/AC-84#L294 chỉ thử ngày ở hai phía của lần đổi giờ. | Với giờ địa phương bị bỏ qua hoặc lặp lại khi đổi giờ mùa hè, app từ chối lời mời, chọn thời điểm nào, hay hỏi người dùng? |

## Ba điểm hàng đầu

- RZ-27: Chưa có đường đáng tin để lấy tệp Drive từ lời mời chỉ có link trong nội dung (DSN-2:108).
- RZ-27: URL ATTACH https từ người gửi có thể trở thành nút Mở dù không phải link Google (DSN-2:108).
- DM-15/RZ-18: Nội dung thư gửi lại và kết quả gửi không rõ có thể làm khách nhận sai thư hoặc thư trùng (DSN-2:59,99).

## Chưa kiểm

- Không chạy code hoặc test; đây là review chỉ đọc artifact và nguồn.
- DSN-1 được đọc tại các mục mà DSN-2 dẫn chiếu, không đọc toàn bộ.

## Bị loại

0 finding thiếu path:line hợp lệ. Đầu ra thô: `/Users/honda/.skyline-guard/reports/mailalias/2026-11-18-codex-DSN-2-0.2.0.raw.log`

## Reviewer Claude

Subagent mới, chỉ đọc bộ revision, cha SPEC-8 0.3.0 và các SRC được trích; 2026-11-18.

| Mục | Loại | Phát hiện | Cách giải quyết |
| --- | --- | --- | --- |
| DM-16, RZ-27, RSK-06 | 1, 4 | Danh sách tệp lấy từ ATTACH chưa kiểm | Kiểm thư thật: có ATTACH với FILENAME, FMTTYPE, link Drive (SRC-90#L46); RSK-06 cập nhật |
| RZ-27 | 7, 4 | Chỉ lọc scheme https, không lọc host, chưa có ở SPEC | Đưa lên SPEC-8/R-27 (SRC-89#L18); RZ-27 lọc host, không user-info, ATTACH bị bỏ không làm hỏng import |
| RZ-21 | 4 | Thứ tự địa điểm, mô tả không có nguồn | SPEC-8/R-21 chốt theo SRC-89#L21; RZ-21 chỉ nhận URL đầy đủ |
| API-11 | 2 | Sự kiện đã hủy vẫn trả tệp | API-11 trả rỗng khi đã hủy |

Ba điểm hàng đầu: ATTACH chưa kiểm (đã kiểm); lọc link ở tầng sai (đã đưa lên SPEC); sự kiện đã hủy (đã sửa).

Phát hiện Codex trên RZ-27 và API-11 trùng bảng trên. API-11 ghép theo iCalUID với chuỗi lặp còn mở cho PLAN-6/TK-26 (dùng lần lặp khớp RECURRENCE-ID như RZ-13). Các phát hiện trên mục không đổi trong revision này (DM-08, DM-15, RZ-01, RZ-06, RZ-08, RZ-15, RZ-18, API-10) ngoài phạm vi change SRC-87.
