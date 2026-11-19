---
reviewer: codex
model: gpt-6-sol (config.toml)
rules: sha256:8b2afb3d2d66
date: 2026-11-19
review_of: SPEC-8
version: 2.2.0
reviewed_hash: sha256:069e6b7bd593d71db0a5fc3d
---

# Review SPEC-8 2.2.0

- Reviewer: codex (codex-cli 0.169.0-alpha.11.1), model gpt-6-sol (config.toml), bộ luật sha256:8b2afb3d2d66
- Ngày: 2026-11-19
- Kết quả: **cần sửa**

## Tệp đã đọc

- specs/spec/SPEC-8-lich-calendar-meet.rev.md
- specs/brief/BRIEF-1-alias-mail-app.md
- specs/src/SRC-102-owner-yeu-cau-2026-11-19-gan-tep-khi-tao-sua-su-.md
- specs/src/SRC-103-owner-answers-2026-11-19-chia-se-tep-gan-vao-su-.md
- specs/src/SRC-1-alias-mail-app-product-requirements-v2-google-sh.md
- specs/src/SRC-87-phan-hoi-kiem-thu-2026-11-18-invitation-dinh-kem.md
- specs/src/SRC-88-owner-answers-2026-11-18-src-87-invitation-dinh-.md
- specs/src/SRC-48-owner-answers-2026-11-05-spec-8.md
- specs/src/SRC-51-owner-answers-2026-11-05-spec-8-review-round.md
- specs/src/SRC-89-owner-answers-2026-11-18-phat-hien-review-change.md
- specs/src/SRC-100-owner-yeu-cau-2026-11-18-bo-cuc-popup-chi-tiet-s.md
- specs/src/SRC-101-owner-answers-2026-11-18-phat-hien-review-spec-8.md
- specs/src/SRC-49-owner-answers-2026-11-05-spec-8-calendar-screen-.md
- specs/src/SRC-94-owner-yeu-cau-2026-11-18-bo-cuc-the-loi-moi-va-d.md
- specs/src/SRC-95-mockup-spec-5-spec-8-the-loi-moi-dau-thu.md
- specs/src/SRC-96-owner-answers-2026-11-18-chon-phuong-an-b-cua-mo.md
- specs/src/SRC-97-owner-answers-2026-11-18-phat-hien-review-change.md
- specs/src/SRC-98-owner-answers-2026-11-18-chip-tep-tu-invite-ics-.md
- specs/src/SRC-99-owner-answers-2026-11-18-phat-hien-review-change.md
- specs/src/SRC-78-design-system-mail-alias-1-3-che-do-toi.md
- specs/src/SRC-90-kiem-production-2026-11-18-loi-moi-google-co-mee.md
- specs/src/SRC-62-design-system-mail-alias-1-2-mau-theo-logo.md
- specs/src/SRC-39-design-system-mail-alias-1-1-lam-moi-phan-nhin.md
- specs/src/SRC-61-owner-doi-mau-giao-dien-theo-logo-inapps.md
- apps/api/src/mail/thread-detail.service.ts
- ../../../../../.claude/plugins/cache/skyline-plugin/skyline-guard/0.12.0/reference/spec-logic.md

## Phát hiện

| Mục | Vị trí | Loại | Phát hiện | Tình huống bác bỏ | Câu hỏi / cách giải quyết |
| --- | --- | --- | --- | --- | --- |
| R-29 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:113` | 2 | R-29 không xác định danh sách tệp và khách được dùng khi bấm «Thử lại chia sẻ» sau khi sự kiện đã được sửa. SRC-102#L22 yêu cầu cấp quyền cho «đúng các địa chỉ khách»; SRC-103#L24 chỉ cho phép giữ quyền *đã cấp* khi gỡ khách hoặc tệp. | inference: Cấp quyền cho K thất bại, người tổ chức gỡ K rồi bấm thử lại; thao tác cũ có thể cấp quyền cho người không còn là khách. AC-136 chỉ thử lại khi danh sách khách không đổi. | Khi thử lại, app phải tính lại từ danh sách khách và tệp hiện tại, đồng thời bỏ các lượt cấp quyền còn chờ cho cặp khách–tệp đã gỡ, đúng không? |
| R-29 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:113` | 8 | Form chưa có trạng thái cho hai lỗi cùng xảy ra: R-18 yêu cầu báo gửi thư lỗi và nút «Gửi lại» theo SRC-1#L158, còn R-29 yêu cầu báo chia sẻ lỗi và nút «Thử lại chia sẻ» theo SRC-103#L18. | inference: Gmail gửi thư lỗi đồng thời Google Drive từ chối cấp quyền cho K. AC-53 và AC-136 chỉ thử từng lỗi riêng; không AC nào chứng minh thông báo và hai thao tác thử lại khi một lỗi được khắc phục trước. | Form phải hiện cả hai lỗi với hai nút thử lại độc lập, và hiển thị gì sau khi chỉ một thao tác thử lại thành công? |
| R-29 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:113` | 5 | Giới hạn «mỗi sự kiện gắn tối đa 5 tệp» chưa rõ có áp cho lời mời nhận được hay chỉ cho form tạo/sửa; SRC-102#L18–L25 đặt câu hỏi trong ngữ cảnh form và trả lời «Tối đa 5 file», trong khi R-27 yêu cầu hiện từng tệp hợp lệ. | inference: Một lời mời nhận được có sáu link Drive hợp lệ. AC-133 chỉ thử yêu cầu lưu sáu tệp từ form, không thử lời mời nhận được. | Giới hạn năm tệp chỉ áp cho tệp alias tự gắn khi tạo/sửa, còn lời mời nhận được hiển thị đủ mọi tệp hợp lệ, đúng không? |
| F-02 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:179` | 3 | Đường lỗi hủy sự kiện nói báo kết quả một phần theo R-18, nhưng R-06 yêu cầu gửi hủy *trước khi* xóa theo SRC-1#L154; SRC-1#L158 chỉ định kết quả một phần khi thay đổi sự kiện đã lưu mà thư lỗi. | inference: Hủy sự kiện có ba khách, thư cho khách thứ hai gửi lỗi sau khi khách thứ nhất đã nhận. AC-18 chỉ thử khi cả ba thư gửi thành công; không AC nào xác định sự kiện còn hay mất và lần thử lại gửi cho ai. | Khi gửi hủy cho một phần khách thất bại, sự kiện còn active hay đã hủy, và lần thử lại chỉ gửi cho những khách chưa nhận hay gửi lại cho tất cả? |
| P-03 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:156` | 2 | Ma trận P-01–P-05 không có hành động chọn/tải tệp hoặc thử lại cấp quyền; SRC-1#L403 yêu cầu mọi thao tác lịch được giới hạn theo alias đăng nhập. | inference: Alias B là khách gọi trực tiếp yêu cầu thử lại chia sẻ tệp của sự kiện do A tổ chức. AC-139 chỉ kiểm tra B không thấy form sửa, chưa thử yêu cầu trực tiếp tới server. | Actor nào được gọi thao tác thử lại chia sẻ, và server phải từ chối thế nào khi khách hoặc alias khác gọi trực tiếp? |
| R-29 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:113` | 8 | Form chỉ mô tả kết quả chọn và tải tệp thành công, không có trạng thái khi Drive rỗng, tải lên lỗi, vượt hạn mức hoặc tên tệp dài; SRC-102#L19 yêu cầu cả chọn từ Drive lẫn tải lên rồi gắn. | inference: A mở «Thêm tệp» khi Drive không có tệp, hoặc tải tệp vượt hạn mức. AC-130 và AC-131 chỉ kiểm tra thành công; không AC nào xác định thông báo, chip và khả năng thử lại người dùng nhìn thấy. | Hộp «Thêm tệp» và form phải hiện gì khi không có tệp để chọn, khi tải lên thất bại hoặc vượt hạn mức, và khi tên tệp không vừa chip? |
| R-29 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:113` | 2 | R-29 chưa nói tệp vừa tải lên Drive được giữ hay dọn đi nếu lưu sự kiện bị từ chối; SRC-102#L19 quy định tải lên Drive rồi gắn vào sự kiện. | inference: A tải tệp 20 MB lên Drive, sau đó lưu form thiếu tiêu đề hoặc không có send-as. AC-131 chỉ xác nhận tải thành công; AC-10 và AC-13 kiểm tra sự kiện không lưu nhưng không kiểm tra tệp và dung lượng Drive. | Nếu sự kiện không được lưu sau khi tải tệp, tệp đó ở lại Drive của alias hay app phải xóa nó? |
| R-01 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:90` | 6 | Nguồn SRC-1#L148 yêu cầu lần đầu tạo «exactly one calendar», nhưng AC-01, AC-02 và AC-77 chỉ mở lịch tuần tự, chưa chứng minh điều kiện đồng thời. | inference: Hai tab của cùng alias mở Calendar cùng lúc khi lịch chưa có và đều tạo một lịch. Không AC nào thử hai lượt mở đồng thời. | Hai lượt mở Calendar đồng thời cho cùng alias có bắt buộc cùng nhận một lịch duy nhất không? |
| AC-10 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:223` | 6 | R-05 và SRC-1#L152 yêu cầu từ chối khi thiếu tiêu đề, start *hoặc* end, nhưng AC-10–AC-12 chỉ thử tiêu đề trống và quan hệ giữa hai thời điểm. | inference: Form thiếu start hoặc thiếu end vẫn lưu được. Không AC nào thử riêng hai đầu vào bị thiếu. | Có cần AC riêng cho thiếu start và thiếu end, mỗi ca xác nhận thông báo và không lưu không? |
| AC-15 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:228` | 6 | R-06 và SRC-1#L44 nêu Gmail, Outlook *và Apple Mail* hiện nút Accept/Decline; AC-15 chỉ kiểm tra Gmail và Outlook. | inference: Thư hợp lệ ở Gmail và Outlook nhưng Apple Mail chỉ hiện tệp tải về. Không AC nào thử Apple Mail. | Có cần thêm mẫu kiểm Apple Mail cho lời mời, bản sửa và lệnh hủy không? |
| AC-133 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:346` | 4 | AC-133 buộc server trả HTTP 422, trong khi SRC-102#L25 chỉ chốt «Tối đa 5 file» và R-29 chỉ yêu cầu từ chối tệp thứ sáu. | inference: Server trả 400, không lưu sự kiện sáu tệp và hiện lỗi rõ; hành vi đáp ứng giới hạn nguồn nhưng trượt AC-133. | HTTP 422 có phải hợp đồng API chủ dự án yêu cầu, hay mã lỗi cụ thể để phần thiết kế quyết định? |
| R-11 | `specs/spec/SPEC-8-lich-calendar-meet.rev.md:100` | 5 | R-11 không xác định ranh giới giữa «lỗi tạm» và «không bao giờ áp được»; SRC-1#L339 cũng chỉ nêu hai nhóm này, còn AC-31–AC-33 giả định nhóm lỗi đã được biết trước. | inference: Google trả 403 trong một lượt đồng bộ rồi quyền được khôi phục ở lượt sau; nếu lượt đầu bị xếp «bỏ hẳn», lời mời không được thử lại. Không AC nào thử việc phân loại lỗi. | Những lỗi nào được thử lại và những lỗi nào phải bỏ hẳn, đặc biệt với 403, 429 và dữ liệu lịch tạm thời không đọc được? |

## Ba điểm hàng đầu

- R-29: thử lại chia sẻ sau khi gỡ khách có thể cấp quyền cho người không còn được mời.
- R-18/R-29: form thiếu trạng thái khi gửi thư và cấp quyền tệp cùng thất bại.
- R-29/R-27: chưa rõ giới hạn năm tệp có cắt tệp của lời mời nhận được hay không.

## Chưa kiểm

- Không chạy ứng dụng, kiểm thử hay skyline check; đây là review ngữ nghĩa chỉ đọc.
- Các tham chiếu chéo SPEC-5 và SPEC-9 chỉ được đối chiếu ở các dòng liên quan.

## Bị loại

0 finding thiếu path:line hợp lệ. Đầu ra thô: `/Users/honda/.skyline-guard/reports/mailalias/2026-11-19-codex-SPEC-8-2.2.0.raw.log`

## Cách giải quyết phát hiện Codex (R-29, AC-130..AC-143)

| Mục | Cách giải quyết |
| --- | --- |
| R-29 thử lại chia sẻ sau khi sửa | Chỉ khách hiện tại, tệp hiện tại (SRC-104#L18); AC-143 |
| R-29 thư lỗi và chia sẻ lỗi cùng lúc | Hai dòng, mỗi dòng nút thử lại riêng (SRC-105#L18); AC-145 |
| R-29 giới hạn 5 tệp áp cho đâu | Chỉ form tạo, sửa của alias (SRC-105#L18) |
| R-29 Drive rỗng, tải lên lỗi | "Drive chưa có tệp nào" (SRC-105#L18), AC-144; lỗi tải lên hiện câu của Drive (SRC-104#L18), AC-142 |
| R-29 tệp đã tải khi lưu bị từ chối | Giữ trong Drive (SRC-105#L18) |
| AC-133 buộc 422 | AC nói "bị từ chối"; mã lỗi ở DSN-2/API-03 |
| P-03 không nêu thao tác tệp | R-03 thêm tệp đính kèm vào phần người tổ chức được sửa; AC-139 |
| Mục không đổi trong revision | Ngoài phạm vi change SRC-102 |

## Reviewer Claude

Subagent mới, chỉ đọc R-03, R-29, AC-130..AC-139, API-03/04/12, RZ-29, SRC-102, SRC-103, SPEC-9, DSN-3; 2026-11-19.

| Mục | Loại | Phát hiện | Cách giải quyết |
| --- | --- | --- | --- |
| R-29, RZ-29 | 3 | Không đọc lại quyền như SPEC-9/R-06 | Đọc lại, không thấy là lỗi (SRC-104#L18) |
| API-03/04 | 3, 2 | shareFailed không khớp enum outcome; thiếu 422, 404 | Trường riêng `shareFailed`; liệt kê 422, 404 |
| R-29 | 4 | Tệp được chia sẻ cho alias | Không hiện trong hộp chọn (SRC-104#L18) |
| AC-133 | 6 | Chưa thử đúng 5 tệp, fileId trùng | AC-133 thử 5 tệp; AC-140 trùng |
| AC-136, API-12 | 2 | Thử lại hai lần, khách đã gỡ | AC-143 |
| R-29 | 5 | scope=this với sự kiện lặp | Chỉ "Mọi lần" (SRC-104#L18); AC-141 |
| R-29 | 2, 8 | Tải lên lỗi | AC-142 |
| AC-132 | 7 | Dòng ATTACH là chi tiết iCal | AC nói "thư mời mang tệp đó" |

Ba điểm hàng đầu: đọc lại quyền (đã thêm); hợp đồng API-03/04 (đã sửa); các trường hợp chưa quyết (đã chốt, SRC-104, SRC-105).
