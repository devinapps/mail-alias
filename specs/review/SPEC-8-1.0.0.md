---
reviewer: codex
model: gpt-6-sol (config.toml)
rules: sha256:8b2afb3d2d66
date: 2026-11-18
review_of: SPEC-8
version: 1.0.0
reviewed_hash: sha256:304617bcdde5ee6d2f375704
---

# Review SPEC-8 1.0.0

- Reviewer: codex (codex-cli 0.169.0-alpha.11.1), model gpt-6-sol (config.toml), bộ luật sha256:8b2afb3d2d66
- Ngày: 2026-11-18
- Kết quả: **cần sửa**

## Tệp đã đọc

- specs/spec/SPEC-8-lich-calendar-meet.rev.md
- specs/brief/BRIEF-1-alias-mail-app.md
- specs/src/SRC-94-owner-yeu-cau-2026-11-18-bo-cuc-the-loi-moi-va-d.md
- specs/src/SRC-95-mockup-spec-5-spec-8-the-loi-moi-dau-thu.md
- specs/src/SRC-96-owner-answers-2026-11-18-chon-phuong-an-b-cua-mo.md
- specs/src/SRC-97-owner-answers-2026-11-18-phat-hien-review-change.md
- specs/src/SRC-1-alias-mail-app-product-requirements-v2-google-sh.md
- specs/src/SRC-87-phan-hoi-kiem-thu-2026-11-18-invitation-dinh-kem.md
- specs/src/SRC-88-owner-answers-2026-11-18-src-87-invitation-dinh-.md
- specs/src/SRC-48-owner-answers-2026-11-05-spec-8.md
- specs/src/SRC-51-owner-answers-2026-11-05-spec-8-review-round.md
- specs/src/SRC-89-owner-answers-2026-11-18-phat-hien-review-change.md
- specs/src/SRC-49-owner-answers-2026-11-05-spec-8-calendar-screen-.md
- specs/src/SRC-78-design-system-mail-alias-1-3-che-do-toi.md
- specs/src/SRC-90-kiem-production-2026-11-18-loi-moi-google-co-mee.md
- specs/src/SRC-62-design-system-mail-alias-1-2-mau-theo-logo.md
- specs/src/SRC-39-design-system-mail-alias-1-1-lam-moi-phan-nhin.md
- specs/src/SRC-61-owner-doi-mau-giao-dien-theo-logo-inapps.md
- ../../../../../.claude/plugins/cache/skyline-plugin/skyline-guard/0.12.0/reference/spec-logic.md

## Phát hiện

| Mục | Vị trí | Loại | Phát hiện | Tình huống bác bỏ | Câu hỏi / cách giải quyết |
| --- | --- | --- | --- | --- | --- |
| R-25 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:116` | 3 | R-25 chỉ hiện nút RSVP cho khách, nhưng cách xét thư chưa đồng bộ chỉ dựa vào ORGANIZER. SRC-97#L18 nói: “alias là người tổ chức thì ẩn nút, còn lại hiện”. | inference: A nhận thư chuyển tiếp có ORGANIZER là B nhưng A không nằm trong danh sách khách; thẻ hiện nút, còn R-12 từ chối câu trả lời. | Với thư chuyển tiếp mà alias không là người tổ chức cũng không là khách, thẻ có hiện nút RSVP không; nếu bấm thì xử lý thế nào? |
| R-06 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:144` | 1 | Bảng quyết định cấm lưu cả sự kiện không có khách khi thiếu send-as, trong khi SRC-51#L21–22 chỉ chốt trường hợp “tạo sự kiện có khách”. | inference: A tạo sự kiện riêng không mời ai khi send-as chưa sẵn sàng; bảng vẫn từ chối lưu dù không có thư cần gửi. AC-13 chỉ thử sự kiện có khách. | Alias thiếu send-as có được lưu sự kiện không mời khách không? |
| AC-104 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:315` | 8 | AC đòi hiện chip tệp nhưng không nêu sự kiện đã có trên lịch; SRC-89#L27 nói “không tự đồng bộ khi mở thư; chỉ hiện file của sự kiện đã có trên lịch”. | inference: A mở lời mời mới trước lượt đồng bộ đầu tiên; tiền điều kiện AC vẫn đúng nhưng chip chưa thể hiện theo nguồn. | AC-104 cần yêu cầu sự kiện đã có trên lịch, và trước đồng bộ thẻ phải ẩn chip, đúng không? |
| R-25 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:116` | 8 | Thẻ chưa quy định hiển thị thư cập nhật khi lịch còn dữ liệu cũ. SRC-94#L21 mô tả thư cập nhật có “Changed: time”; SRC-89#L27 nói mở thư không tự đồng bộ. | inference: thư báo đổi giờ từ 10:00 sang 11:00 đến trước lượt đồng bộ; thẻ có thể hiện 10:00 từ lịch hoặc 11:00 từ thư, không AC nào phân biệt. | Trước khi đồng bộ thư cập nhật, thẻ hiện giờ mới từ thư hay giờ cũ trên lịch, và có chỉ báo thay đổi không? |
| AC-06 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:217` | 6 | AC chỉ thử đọc ID sự kiện của alias khác. SRC-1#L318 yêu cầu cùng phản hồi 404 khi “read, update, share or delete”. | inference: A dùng ID sự kiện của B để sửa, hủy, RSVP hoặc đổi Meet; một lệnh trả lỗi phân biệt được hoặc làm thay đổi sự kiện mà AC-06 vẫn đạt. | Các lệnh calendar nhận ID của alias khác có cần AC xác nhận cùng mã và nội dung 404 như ID không tồn tại không? |
| R-21 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:110` | 1 | R-21 và AC-101 áp cách tìm Meet trong địa điểm, mô tả cho sự kiện do A tổ chức; SRC-88#L26–27 chỉ hỏi và trả lời về “lời mời”. | inference: A tự tạo sự kiện có URL Meet trong địa điểm nhưng không gắn Meet; AC-101 yêu cầu ẩn cả nút thêm và gỡ dù nguồn chỉ quyết định cách hiện lời mời nhận được. | Quy tắc tìm Meet trong địa điểm, mô tả có áp dụng cho sự kiện do chính alias tạo không; nếu có, người tổ chức được thêm hoặc gỡ Meet thế nào? |
| AC-18 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:229` | 2 | Không có đường lỗi cho hủy khi chỉ một phần thư hủy gửi thành công. SRC-1#L154 yêu cầu “emailing every guest a cancellation before removing the event”; SRC-1#L158 yêu cầu báo kết quả một phần khi đã lưu nhưng gửi thư lỗi. | inference: trong ba khách, hai người nhận thư hủy và người thứ ba gặp lỗi; SPEC chưa nói sự kiện còn hay đã gỡ và Gửi lại gửi cho ai. | Nếu gửi thư hủy lỗi cho một phần khách, sự kiện có bị gỡ không và thao tác Gửi lại chỉ gửi cho khách chưa nhận hay gửi lại cho tất cả? |
| AC-99 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:310` | 6 | AC chỉ thử host khác hẳn; SRC-89#L18 yêu cầu “chỉ nhận https với host đúng drive.google.com hoặc docs.google.com”. | inference: URL https://drive.google.com.evil.example/file hoặc https://drive.google.com@evil.example/file được hiện thành chip; AC-99 vẫn đạt. | Có cần AC thử host giả, user-info và http cho link tệp ở cả chi tiết sự kiện lẫn thẻ mail không? |
| R-16 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:116` | 6 | AC-50 và AC-102 thử văn bản độc ở view lịch và thẻ tệp sự kiện, chưa thử thẻ mail mới. SRC-1#L274 yêu cầu “every value that can come from an invitation ... as plain text”. | inference: tiêu đề, người tổ chức hoặc tên chip chứa img/onerror xuất hiện trong thẻ mail và chạy mã, trong khi hai AC hiện có vẫn đạt. | Có cần AC xác nhận mọi trường lấy từ lời mời trên thẻ mail hiển thị đúng văn bản thuần và không chạy mã không? |
| R-20 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:109` | 1 | Rule và AC-57 bỏ yêu cầu đưa Meet vào conference details và phần tóm tắt văn bản thuần; SRC-1#L170 ghi rõ “including it in the invitation's conference details, its description and the plain-text summary”. | inference: lời mời có link trong mô tả nhưng thiếu conference details và tóm tắt văn bản thuần; AC-57 vẫn đạt. | Ba vị trí chứa link Meet mà SRC-1#L170 nêu có đều là yêu cầu của pha này không? |
| AC-91 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:302` | 6 | AC chỉ bấm Gửi lại hai lần trên một giao diện; SRC-51#L24 yêu cầu nút khóa “nên khách chỉ nhận một thư”. | inference: hai tab của A gửi hai yêu cầu Gửi lại cùng lúc; mỗi tab khóa nút của mình nhưng khách vẫn nhận hai thư. | Yêu cầu khách nhận một thư có áp dụng cho hai yêu cầu đồng thời từ các tab khác nhau không? |
| R-13 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:102` | 5 | Quy tắc lặp theo tháng thiếu cách xử lý ngày không tồn tại trong tháng sau. SRC-1#L169 chỉ nêu “daily, weekly or monthly, ending on a date or after a number of occurrences”. | inference: chuỗi bắt đầu 31/1 và lặp hằng tháng; SPEC và AC-40–44, AC-82–83 không phân biệt bỏ qua tháng 2 với chuyển sang ngày cuối tháng. | Sự kiện lặp hằng tháng vào ngày 31 sẽ bỏ qua tháng không có ngày 31 hay chuyển sang ngày cuối tháng? |
| AC-84 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:294` | 6 | AC dùng 09:00 trước và sau ngày đổi giờ, chưa thử chính biên đổi giờ; SRC-1#L165 yêu cầu “correct daylight-saving rules”. | inference: hai thời điểm UTC khác nhau cùng hiển thị 02:30 trong giờ lặp lại ở Europe/Berlin; cách chuyển đổi sai tại biên vẫn có thể vượt AC-84. | Có cần AC cho thời điểm nằm ngay trong giờ chuyển mùa hè, gồm giờ bị lặp và giờ không tồn tại không? |
| P-01 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:150` | 2 | Ma trận P-01–P-05 chỉ có A-01, A-02, A-04; BRIEF-1#L57 và #L59 còn định nghĩa Workspace admin và Operator. | inference: một Workspace admin hoặc Operator có phiên app gọi xem hay đồng bộ lịch; ma trận không ghi rõ cho phép hay từ chối. | Hai actor Workspace admin và Operator có cần cột từ chối trong toàn bộ ma trận quyền lịch không? |

## Ba điểm hàng đầu

- R-25: Thư chưa đồng bộ có thể hiện RSVP cho người không phải khách, trái với điều kiện R-12.
- R-06: Nhánh thiếu send-as cấm cả sự kiện không mời khách dù owner chỉ chốt ca có khách.
- AC-104: Đòi chip đính kèm khi mở thư nhưng không yêu cầu sự kiện đã được đồng bộ.

## Chưa kiểm

- Chỉ review artifact và nguồn; không kiểm tra code hoặc chạy test.
- Kết luận dựa trên SPEC-8 tại commit 5efbf2b, SHA-256 25bc70d2e7f9904c7f1f9538ab428c8c28d922d6df1678c9234e4cce247dd2c2.

## Bị loại

0 finding thiếu path:line hợp lệ. Đầu ra thô: `/Users/honda/.skyline-guard/reports/mailalias/2026-11-18-codex-SPEC-8-1.0.0.raw.log`

## Cách giải quyết (Codex và reviewer Claude)

Reviewer Claude: subagent mới, chỉ đọc bộ revision SPEC-8 1.0.0, SPEC-5 2.0.0, DSN-2 0.3.0 và SRC-94..SRC-96; 2026-11-18.

| Mục | Phát hiện | Cách giải quyết |
| --- | --- | --- |
| R-25 | Chưa đồng bộ thì không biết vai trò, người tổ chức thấy nút | Owner: xét ORGANIZER của lời mời (SRC-97#L18); AC-111 |
| R-25 | Sự kiện đã hủy chưa định nghĩa | Owner: nhãn "Sự kiện đã bị hủy", ẩn nút, Meet, chip (SRC-97#L21); AC-112; thư CANCEL cũng vậy, AC-119 |
| R-25 | Ngưỡng một cột chỉ nói 375 | Owner: dưới 640px (SRC-97#L24); AC-115 |
| R-25 | Bấm lặp, đổi câu trả lời | Owner: khóa nút khi gửi, bấm câu đang chọn không gửi (SRC-97#L24); AC-113 |
| R-25 | Thứ tự nút khác Gmail | Owner: Yes, No, Maybe (SRC-97#L24) |
| R-25 | Chip chưa hiện sau khi trả lời có đồng bộ | Owner: thẻ tải lại (SRC-97#L24); AC-114 |
| R-25 | Lỗi khi đồng bộ vẫn không thấy sự kiện | Dòng lỗi chung; AC-116 |
| R-25 | Trạng thái đọc lịch lỗi | Thẻ dùng dữ liệu lời mời như mã hiện tại (code:apps/api/src/mail/thread-detail.service.ts); AC-120 |
| R-25 × R-16 | Thẻ mail chưa có AC văn bản độc | R-25 nêu R-16; AC-117 |
| R-25 × R-18 | Gửi thư trả lời lỗi | Kết quả một phần và Gửi lại; AC-118 |
| AC-104 | Không nói sự kiện đã có trên lịch | Given thêm "sự kiện đã có trên lịch A" |
| R-25 | Thư cập nhật "Changed: time" như Gmail (SRC-94#L21) | Mở cho owner: ngoài phạm vi change này |
| R-20, R-21 và mục khác | Phát hiện trên mục không đổi trong revision | Ngoài phạm vi change SRC-94 |
