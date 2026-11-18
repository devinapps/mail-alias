---
reviewer: codex
model: gpt-6-sol (config.toml)
rules: sha256:8b2afb3d2d66
date: 2026-11-18
review_of: SPEC-5
version: 2.0.0
reviewed_hash: sha256:ad0405a94b19518f8602c9ed
---

# Review SPEC-5 2.0.0

- Reviewer: codex (codex-cli 0.169.0-alpha.11.1), model gpt-6-sol (config.toml), bộ luật sha256:8b2afb3d2d66
- Ngày: 2026-11-18
- Kết quả: **cần sửa**

## Tệp đã đọc

- specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md
- specs/spec/SPEC-5-giao-dien-hop-thu-mail.md
- specs/brief/BRIEF-1-alias-mail-app.md
- specs/spec/SPEC-8-lich-calendar-meet.rev.md (các mục liên quan)
- specs/src/SRC-94-owner-yeu-cau-2026-11-18-bo-cuc-the-loi-moi-va-d.md
- specs/src/SRC-95-mockup-spec-5-spec-8-the-loi-moi-dau-thu.md
- specs/src/SRC-96-owner-answers-2026-11-18-chon-phuong-an-b-cua-mo.md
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
- specs/src/SRC-87-phan-hoi-kiem-thu-2026-11-18-invitation-dinh-kem.md
- specs/src/SRC-88-owner-answers-2026-11-18-src-87-invitation-dinh-.md
- specs/src/SRC-89-owner-answers-2026-11-18-phat-hien-review-change.md
- specs/src/SRC-93-owner-answers-2026-11-18-phat-hien-review-spec-5.md
- specs/src/SRC-90-kiem-production-2026-11-18-loi-moi-google-co-mee.md
- specs/src/SRC-91-owner-answers-2026-11-18-gop-loi-invite-ics-hien.md
- specs/src/SRC-92-owner-answers-2026-11-18-khoa-gop-invite-ics.md
- specs/src/SRC-26-owner-answers-2026-11-01-design-system-direction.md
- specs/src/SRC-25-design-system-mail-alias.md
- specs/src/SRC-38-owner-answers-2026-11-05-lam-moi-giao-dien.md
- ../../../../../.claude/plugins/cache/skyline-plugin/skyline-guard/0.12.0/reference/spec-logic.md

## Phát hiện

| Mục | Vị trí | Loại | Phát hiện | Tình huống bác bỏ | Câu hỏi / cách giải quyết |
| --- | --- | --- | --- | --- | --- |
| X-11 / R-19 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:69` | 3 | X-11 ghi tải lại đủ số dòng đang hiện, còn R-19 ở dòng 109 chỉ thay 20 dòng đầu và giữ con trỏ cũ. SRC-86#L23 nói: «lần tự làm mới chỉ cập nhật trang đầu, không xóa phần đã tải thêm»; ASM-04 ở dòng 284 cũng ghi phương án tải đủ dòng chưa được owner xác nhận. | inference: Đã tải 25 hội thoại; một thư mới chen vào đầu. Cách giữ con trỏ cũ có thể làm thiếu hoặc lặp thư ở ranh giới trang. AC-83 kiểm 26 dòng sau làm mới nhưng không bấm Load more tiếp. | Sau Load more, làm mới phải tải lại toàn bộ số dòng đang hiện và lấy con trỏ mới, hay chỉ thay trang đầu và giữ con trỏ cũ? |
| X-23 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:81` | 2 | X-23 luôn trở lại S-05 «có thư kèm lỗi tải thêm», không có nhánh khi làm mới trả 0 hội thoại. SRC-86#L21 chỉ yêu cầu «tải lại danh sách tại chỗ». | inference: Đang ở S-05, mọi thư bị xóa ở nơi khác rồi làm mới trả 0; máy trạng thái vẫn nói có thư. AC-94 chỉ thử trường hợp có thư mới. | Khi làm mới từ S-05 trả 0 hội thoại, có chuyển sang trạng thái rỗng và bỏ banner tải thêm không? |
| R-20 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:110` | 8 | Không có kết quả hiển thị hoặc AC cho lỗi đọc sự kiện khi mở thư. SRC-95#L47 ghi «thẻ lời mời hiện khung xám khi đang đọc sự kiện»; R-20 chỉ phân biệt sự kiện chưa có, đã hủy và có tệp. | inference: API Calendar hết thời gian chờ sau khi hiện khung xám; thẻ không chip có thể bị hiểu là sự kiện không có tệp. AC-100–104 và AC-114 không thử lỗi đọc sự kiện. | Khi đọc sự kiện lỗi, thẻ lời mời hiện lỗi và nút thử lại, giữ khung xám, hay hiện thẻ không chip? |
| R-20 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:110` | 1 | Rule và các AC của chip không mang yêu cầu từ SRC-89#L18: «Tên file hiển thị dạng văn bản thuần». SPEC-8/AC-102 thử thẻ tệp trong Calendar, không thử chip trong thư. | inference: Tên tệp là `<img src=x onerror=alert(1)>.pdf` và chip trong thư diễn giải tên thành markup; không AC nào của SPEC-5 bác bỏ kết quả đó. | Chip tệp trong thư có phải áp quy tắc tên tệp là văn bản thuần của SRC-89#L18 và có AC với tên chứa markup không? |
| AC-114 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:259` | 6 | AC chỉ bác `evil.example`, chưa chứng minh điều kiện host đúng chính xác trong R-20. SRC-89#L18 nói «chỉ nhận https với host đúng drive.google.com hoặc docs.google.com». | inference: Link `https://drive.google.com.evil.example/file` hoặc `http://drive.google.com/file` được nhận bởi phép kiểm tiền tố hoặc bỏ qua scheme; AC-114 vẫn có thể đạt. | Có bổ sung AC từ chối host gần giống và scheme khác HTTPS, đồng thời chấp nhận đúng hai host Google đã nêu không? |
| AC-110 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:264` | 6 | AC chứng minh hai thư cùng hiện tệp hiện tại, nhưng không chứng minh R-20 cập nhật danh sách khi mở lại. SRC-93#L18 nói: «danh sách cập nhật khi mở lại hội thoại». | inference: Mở thư thấy A; người tổ chức gỡ A và thêm B; mở lại vẫn thấy A. AC-110 vẫn đạt với dữ liệu không thay đổi. | Có thêm AC đổi danh sách tệp giữa hai lần mở hội thoại, rồi kiểm chip cũ biến mất và chip mới xuất hiện không? |
| AC-10 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:166` | 3 | AC-10 vẫn yêu cầu chọn Sent từ «thanh dưới (375)», trái R-01 ở dòng 91. SRC-72#L29–31 ghi owner chọn giao diện mobile có nút ☰ mở ngăn kéo thay thanh dưới. | Ở bề rộng 375, bản triển khai đúng R-01 không có thanh dưới nên không thể thực hiện AC-10 như viết; AC-52 đã thử chọn Sent trong ngăn kéo. | AC-10 ở bề rộng 375 có nên chuyển bước chọn Sent sang ngăn kéo ☰ theo SRC-72 không? |
| R-07 / AC-16 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:97` | 8 | R-07 áp trạng thái rỗng cho hội thoại nhưng không xác định nội dung người dùng thấy. SRC-78#L60 chỉ nêu «câu giải thích ngắn theo view» cho danh sách; AC-16 ở dòng 172 chỉ thử tải, lỗi và hội thoại có ba thư. | inference: Hội thoại tải thành công với 0 thư sau khi thư bị xóa; màn hình trắng hoặc dùng câu rỗng của Inbox đều không bị AC-16 bác bỏ. | Hội thoại tải thành công nhưng không còn thư thì hiện câu nào và cho phép thao tác gì? |
| AC-101 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:255` | 6 | AC kiểm thẻ không có chip khi sự kiện chưa có, nhưng không chứng minh điều cấm tự đồng bộ khi mở thư. SRC-89#L27 nói «không tự đồng bộ khi mở thư». | inference: Mở thư kích hoạt đồng bộ ngầm nhưng chip chưa xuất hiện ở lần vẽ đầu; AC-101 vẫn đạt. | Có thêm AC xác nhận mở thư không phát sinh yêu cầu đồng bộ lịch khi sự kiện chưa có không? |

## Ba điểm hàng đầu

- X-11/R-19: hai thuật toán làm mới và con trỏ phân trang mâu thuẫn.
- X-23: không có chuyển trạng thái khi làm mới từ lỗi tải thêm trả 0 thư.
- R-20: lỗi đọc sự kiện không có trạng thái màn hình hay AC tương ứng.

## Chưa kiểm

- Không chạy test hoặc skyline check; đây là review chỉ đọc.
- Chỉ đối chiếu các mục liên quan trong SPEC-8 revision; không audit toàn bộ SPEC-1, SPEC-3, SPEC-8 hoặc SPEC-9.

## Bị loại

0 finding thiếu path:line hợp lệ. Đầu ra thô: `/Users/honda/.skyline-guard/reports/mailalias/2026-11-18-codex-SPEC-5-2.0.0.raw.log`

## Cách giải quyết (Codex và reviewer Claude)

Reviewer Claude: subagent mới, chỉ đọc bộ revision và SRC-94..SRC-96; 2026-11-18.

| Mục | Phát hiện | Cách giải quyết |
| --- | --- | --- |
| R-20 | Ẩn khu Đính kèm khi rỗng không có nguồn | Owner: ẩn như R-14 (SRC-97#L24) |
| R-20 | Chip sau khi trả lời có đồng bộ | Owner: hiện ngay (SRC-97#L24), SPEC-8/AC-114 |
| R-20 | Tên chip văn bản thuần (SRC-89#L18) | R-20 nêu SPEC-8/R-16 |
| AC-114 | Chỉ bác evil.example | Thêm AC-115: host giả, http, docs.google.com |
| R-20 | Lỗi đọc sự kiện | SPEC-8/R-25 và SPEC-8/AC-120: thẻ dùng dữ liệu lời mời, không chip |
| AC-101, AC-110 | Chưa chứng minh không đồng bộ khi mở, cập nhật khi mở lại | Test của TK-29 kiểm không gọi import khi mở thư (đã có ở thư mời trước) |
| Mục khác | Không đổi trong revision | Ngoài phạm vi change SRC-94 |
