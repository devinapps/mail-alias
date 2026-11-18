---
reviewer: codex
model: gpt-6-sol (config.toml)
rules: sha256:8b2afb3d2d66
date: 2026-11-18
review_of: SPEC-5
version: 1.6.0
reviewed_hash: sha256:f79ee016cfef7b97721f807a
---

# Review SPEC-5 1.6.0

- Reviewer: codex (codex-cli 0.169.0-alpha.11.1), model gpt-6-sol (config.toml), bộ luật sha256:8b2afb3d2d66
- Ngày: 2026-11-18
- Kết quả: **cần sửa**

## Tệp đã đọc

- specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md
- specs/spec/SPEC-5-giao-dien-hop-thu-mail.md
- specs/brief/BRIEF-1-alias-mail-app.md
- specs/src/SRC-87-phan-hoi-kiem-thu-2026-11-18-invitation-dinh-kem.md
- specs/src/SRC-88-owner-answers-2026-11-18-src-87-invitation-dinh-.md
- specs/src/SRC-89-owner-answers-2026-11-18-phat-hien-review-change.md
- specs/src/SRC-90-kiem-production-2026-11-18-loi-moi-google-co-mee.md
- specs/src/SRC-91-owner-answers-2026-11-18-gop-loi-invite-ics-hien.md
- specs/src/SRC-92-owner-answers-2026-11-18-khoa-gop-invite-ics.md
- specs/src/SRC-27-yeu-cau-ui-ux-mvp.md
- specs/src/SRC-78-design-system-mail-alias-1-3-che-do-toi.md
- specs/src/SRC-29-yeu-cau-cai-tien-header.md
- specs/src/SRC-72-owner-giao-dien-ba-cot-theo-kieu-gmail.md
- specs/src/SRC-73-owner-dong-nhat-kieu-drive-va-hop-thu-nut-tao-o-.md
- specs/src/SRC-74-owner-vi-tri-nut-theo-trang-thai-cot-menu.md
- specs/src/SRC-50-yeu-cau-logo-inapps-o-thanh-phien.md
- specs/src/SRC-53-yeu-cau-gom-tai-khoan-vao-menu-tha-xuong.md
- specs/src/SRC-40-owner-answers-2026-11-05-lam-lai-giao-dien-soan-.md
- specs/src/SRC-86-owner-yeu-cau-2026-11-17-nut-lam-moi-danh-sach-t.md
- specs/src/SRC-76-owner-chuyen-anh-viet-va-che-do-sang-toi.md
- specs/src/SRC-61-owner-doi-mau-giao-dien-theo-logo-inapps.md
- specs/src/SRC-41-yeu-cau-bam-dong-thu-mo-chi-tiet-va-o-tim-thu-nh.md
- specs/src/SRC-42-owner-tra-loi-2026-11-05-ve-dong-thu-va-o-tim-th.md
- specs/src/SRC-43-yeu-cau-nut-reply-va-forward-o-cuoi-thu.md
- specs/src/SRC-46-yeu-cau-tai-dinh-kem-va-the-tep-ro-rang.md
- specs/src/SRC-47-yeu-cau-nut-icon-va-tach-phan-cuoi-thu.md
- specs/src/SRC-62-design-system-mail-alias-1-2-mau-theo-logo.md
- specs/src/SRC-77-ban-dich-tieng-anh-giao-dien-web.md
- specs/src/SRC-26-owner-answers-2026-11-01-design-system-direction.md
- specs/src/SRC-25-design-system-mail-alias.md
- specs/src/SRC-38-owner-answers-2026-11-05-lam-moi-giao-dien.md
- specs/spec/SPEC-1-dang-nhap-phien-mat-khau-va-vai-tro.md
- specs/spec/SPEC-3-mail.md
- specs/spec/SPEC-6-giao-dien-quan-tri.md
- specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.md
- specs/spec/SPEC-8-lich-calendar-meet.md
- specs/spec/SPEC-9-drive-cua-alias.md
- ../../../../../.claude/plugins/cache/skyline-plugin/skyline-guard/0.12.0/reference/spec-logic.md

## Phát hiện

| Mục | Vị trí | Loại | Phát hiện | Tình huống bác bỏ | Câu hỏi / cách giải quyết |
| --- | --- | --- | --- | --- | --- |
| X-11 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:69` | 3 Contradiction | X-11 yêu cầu làm mới đủ số dòng đang hiện và tiếp tục Load more từ danh sách mới, còn R-19 ở dòng 109 yêu cầu chỉ thay 20 dòng đầu và giữ con trỏ cũ; nguồn SRC-86#L23 nói “chỉ cập nhật trang đầu, không xóa phần đã tải thêm”. | Đã tải 25 hội thoại, có thư mới chen vào đầu; hai quy tắc cho danh sách và vị trí Load more tiếp theo khác nhau, trong khi AC-83 không kiểm vị trí tiếp theo. | Sau Load more, owner muốn làm mới toàn bộ phần đã tải hay chỉ trang đầu, và Load more tiếp từ vị trí nào? |
| AC-83 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:237` | 5 Ambiguity | AC-83 đòi 26 dòng sau khi thêm một thư vào 25 dòng cũ, nhưng X-11 chỉ nói tải lại “đủ số dòng đang hiện” là 25; nguồn SRC-86#L23 đề xuất cập nhật trang đầu và giữ phần tải thêm. | Nếu lấy 25 thư mới nhất, thư cũ thứ 25 biến mất; nếu giữ cả 25 thư cũ thì cần 26 dòng và quy tắc lấy thêm chưa được nêu. | Trong ca 25 dòng cũ cộng một thư mới, kết quả phải có 25 hay 26 dòng, và điều kiện nào quyết định số dòng cần lấy? |
| X-23 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:81` | 2 Missing path | X-23 luôn chuyển từ S-05 về S-05 khi làm mới xong, dù S-05 được định nghĩa ở dòng 54 là “có thư kèm lỗi tải thêm”; AC-94 chỉ thử trường hợp còn thư. | Sau lỗi Load more, mọi thư trong view bị xóa ở nơi khác và lần làm mới trả 0; chuyển về S-05 sẽ giữ trạng thái “có thư” sai. | Khi làm mới từ S-05 trả 0 thư, màn hình phải về trạng thái rỗng nào và banner tải thêm xử lý ra sao? |
| AC-10 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:166` | 3 Contradiction | AC-10 vẫn chọn Sent bằng “thanh dưới (375)”, trái R-01 ở dòng 91 và lựa chọn SRC-72#L29–31: “ẩn cột icon và cột menu; nút ☰ ở thanh trên mở ngăn kéo”. | Bản 375 có thanh dưới vẫn có thể qua AC-10 nhưng vi phạm R-01 và AC-02. | Owner xác nhận ở 375 việc đổi sang Sent chỉ thực hiện qua ngăn kéo ☰? |
| R-07 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:97` | 8 Missing screen state | R-07 áp trạng thái rỗng của danh sách cho hội thoại, nhưng SRC-78#L59–61 chỉ mô tả skeleton dòng thư, câu rỗng theo view và banner trên danh sách; AC-16 ở dòng 172 không thử hội thoại rỗng. | Mở hội thoại hợp lệ nhưng không có thư nào được hiển thị: SPEC không nêu câu người dùng thấy hoặc hành động tiếp theo. | Hội thoại rỗng cần hiện nội dung và thao tác nào, hay R-07 chỉ dùng lại trạng thái tải và lỗi? |
| R-20 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:110` | 2 Missing path | R-20 giới hạn link Drive theo SRC-89#L18: “link khác bị bỏ, không hiện thẻ”, nhưng AC-100–104 không thử link bị loại. | Sự kiện chứa https://drive.google.com.evil.example/file mà khu đính kèm vẫn hiện thẻ “Mở”. | Owner muốn AC nào chứng minh link sai host không hiện thẻ và không được tính vào N? |
| R-20 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:110` | 2 Missing path | R-20 nêu gộp tệp trùng tên và link theo SRC-89#L27: “file trùng tên và link chỉ hiện một lần”, nhưng AC-100–104 không tạo hai tệp trùng để chứng minh. | Một sự kiện trả hai entry cùng tên và link; màn thư hiện hai thẻ và N tăng hai. | Owner xác nhận cần một AC với hai entry trùng tên và link, chỉ hiện một thẻ? |
| AC-104 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:258` | 4 Hidden decision | AC-104 bắt “Agenda.pdf” đứng trước “Ke hoach”, trong khi SRC-89#L27 chỉ quy định “đính kèm thật của thư xếp trước”, không quy định thứ tự giữa hai tệp của sự kiện. | Sự kiện có hai tệp hợp lệ theo thứ tự ngược lại; hệ thống hiện đúng dữ liệu nguồn nhưng không qua AC. | Thứ tự giữa các tệp của cùng sự kiện có phải giữ theo nguồn, sắp theo tên, hay không được quy định? |
| R-20 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:110` | 8 Missing screen state | R-20 chỉ phân biệt sự kiện đã đồng bộ, chưa có và đã hủy; inference: SRC-88#L18 yêu cầu lấy attachments từ sự kiện, còn SRC-90#L48 ghi phản hồi hiện chưa có trường attachments, nhưng không có AC cho lúc đọc sự kiện chậm hoặc lỗi. | Thư và invite.ics đã tải nhưng yêu cầu lấy sự kiện trả 500: người dùng không biết khu đính kèm đang thiếu tệp hay sự kiện thật sự không có tệp. | Khi dữ liệu sự kiện chậm hoặc lỗi, khu đính kèm hiện trạng thái nào và người dùng có thể thử lại bằng cách nào? |
| R-20 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:110` | 2 Missing path | R-20 nói lấy sự kiện trên “lịch alias” nhưng không có AC kiểm ranh giới alias; BRIEF-1/C-23 tại specs/brief/BRIEF-1-alias-mail-app.md:87 yêu cầu “alias khác không xem hay đổi được” lịch của nhau. | Inference: A và B cùng hub nhận lời mời có cùng UID, chỉ lịch B có tệp; A mở thư và thấy link tệp lấy từ lịch B. | Owner xác nhận chỉ tệp từ sự kiện thuộc lịch của alias đang mở thư được hiện, và cần AC hai alias cùng hub? |
| R-20 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:110` | 2 Missing path | R-20 thêm nút “Mở”, còn R-18 ở dòng 108 yêu cầu mọi chữ English theo SRC-77; bảng đính kèm SRC-77#L141–144 có “Tải về/Download” nhưng chưa có bản dịch riêng cho “Mở”. | Chọn English rồi mở thư mời có tệp Drive: nút vẫn hiện “Mở” hoặc dùng một bản dịch chưa được duyệt. | Bản dịch được owner duyệt cho nút “Mở” là gì? |
| AC-105 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:259` | 1 Unsupported | AC-105 gọi application/ics đứng trước text/calendar là “cấu trúc của SRC-90#L18”, nhưng dòng nguồn liệt kê phần 0.2 text/calendar trước phần 1 application/ics và chỉ chứng minh cùng tên, cùng kích thước 1707 byte. | Fixture chép đúng metadata production nhưng hai payload khác byte; AC vẫn mặc định phải gộp hoặc dùng sai thứ tự để kiểm lựa chọn phần tải về. | AC-105 cần mô phỏng đúng thứ tự production hay cố ý đảo thứ tự để thử ưu tiên text/calendar, và ai xác nhận hai payload giống hệt byte? |
| R-21 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:111` | 5 Ambiguity | SRC-92#L16 yêu cầu “nội dung giống hệt từng byte”, nhưng R-21 không xác định so byte MIME thô hay byte tệp sau giải mã; inference: hai cách cho kết quả khác khi transfer encoding khác nhau. | Cùng ICS được gửi một lần dưới dạng base64 và một lần dưới dạng text trực tiếp; dữ liệu tệp giống nhau nhưng byte MIME thô khác. | “Giống hệt từng byte” được so trên nội dung tệp sau giải mã hay trên phần MIME nguyên gốc? |
| AC-106 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:260` | 6 Weak AC | AC-106 đổi cả tên lẫn kích thước nên không chứng minh điều kiện phải cùng tên và cùng nội dung của SRC-92#L16; AC-107 đã thử cùng tên, cùng kích thước nhưng UID khác. | Hai phần khác tên nhưng byte giống hệt bị gộp bởi hệ thống chỉ so nội dung; AC-106 vẫn qua. | Owner xác nhận cần thêm ca hai phần khác tên nhưng cùng byte để chứng minh không được gộp? |
| — | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:283` | 3 Contradiction | Mục Out of scope vẫn ghi “Chế độ tối”, trái R-18 ở dòng 108 và AC-65 ở dòng 219; SRC-76#L26–28 đã chốt ba lựa chọn Sáng, Tối, Theo hệ thống. | Người triển khai bỏ chế độ tối theo Out of scope nhưng vẫn được yêu cầu qua AC-65. | Owner xác nhận chế độ tối nằm trong phạm vi SPEC-5 1.6.0? |

## Ba điểm hàng đầu

- Chốt một quy tắc làm mới sau Load more: X-11, R-19, X-23 và AC-83 hiện cho kết quả khác nhau.
- Bổ sung ca link Drive sai host, tệp trùng và ranh giới lịch giữa hai alias cho R-20.
- Sửa AC-105 theo thứ tự MIME thực tế và làm rõ byte nào quyết định gộp invite.ics.

## Chưa kiểm

- Không kiểm mã nguồn hoặc chạy test; đây là review artifact chỉ đọc.

## Bị loại

0 finding thiếu path:line hợp lệ. Đầu ra thô: `/Users/honda/.skyline-guard/reports/mailalias/2026-11-18-codex-SPEC-5-1.6.0.raw.log`

## Cách giải quyết phát hiện Codex (mục R-20, R-21, AC-100..AC-108)

| Mục | Cách giải quyết |
| --- | --- |
| R-20 link bị loại chưa có AC | Thêm AC-114 (SRC-89#L18) |
| R-20 tệp trùng tên và link chưa có AC | Thêm AC-109 (SRC-93#L18 không đổi luật; SRC-89#L27) |
| AC-104 thứ tự tệp | AC-104 ghi rõ thứ tự là thứ tự tệp của sự kiện |
| AC-105 mâu thuẫn SRC-90#L18 | AC-105 bỏ số part, chỉ nói phần application/ics gặp trước khi duyệt cây MIME |
| R-21 so byte thô hay đã giải mã | R-21 ghi "nội dung tệp (sau khi giải mã truyền tải)" |
| R-20 "Mở" và R-18 (SRC-77 chưa có EN) | Mở cho owner: "Open" dùng trong en.ts, ghi ngoại lệ ở test i18n; owner xác nhận khi duyệt |
| R-20 ranh giới alias (inference) | Mã chỉ đọc lịch của alias trong phiên (alias_calendar theo account_id); không thêm AC |
| AC-106 không thử cùng tên khác kích thước | AC-107 thử cùng tên cùng kích thước khác nội dung, đủ chứng minh khóa là nội dung |
| Phát hiện trên mục không thuộc revision này | Ngoài phạm vi change SRC-87, để mở |

## Reviewer Claude

Subagent mới, chỉ đọc SPEC-5 1.6.0, diff so với 1.5.0, SRC-87..SRC-92 và SPEC-8; 2026-11-18.

| Mục | Loại | Phát hiện | Cách giải quyết |
| --- | --- | --- | --- |
| R-20 | 2 | Hội thoại có nhiều thư lời mời: thẻ hiện ở thư nào | Owner: mọi thư lời mời, cập nhật khi mở lại (SRC-93#L18); AC-110 |
| R-20 | 5 | "Chưa hủy" có tính alias trả lời No | Owner: chỉ người tổ chức hủy mới ẩn (SRC-93#L21); AC-111 |
| R-20 | 2 | Tệp không có tên | Owner: hiện link làm tên (SRC-93#L24); AC-111 |
| R-20 | 6 | Trùng tên và link chưa có AC; cùng tên khác link | R-20 nêu rõ; AC-109 |
| R-20 | 1 | "Không referrer", "không tải nội dung" không trích nguồn | R-20 trích SPEC-8/R-27 |
| R-21 | 3 | Thứ tự part chưa định nghĩa, AC-105 mâu thuẫn SRC-90#L18 | R-21 dùng thứ tự duyệt cây MIME; AC-105 sửa |
| AC-107 | 6 | Không nói nội dung khác | AC-107 ghi "nội dung khác nhau" |
| R-21 × R-14 | 2 | Tải thẻ gộp lỗi | Owner: lỗi như R-14, không chuyển phần (SRC-93#L24); AC-112 |
| R-16 × R-20 | 8 | Khu chỉ có thẻ Drive | Owner: R-16 áp (SRC-93#L24); AC-113 |

Ba điểm hàng đầu: thứ tự part của R-21 (đã sửa); thư nào hiện thẻ (owner chốt); luật trùng tên và link chưa có AC (đã thêm).
