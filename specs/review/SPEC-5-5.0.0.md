---
reviewer: codex
model: gpt-6.1-sol (config.toml)
rules: sha256:e8d149303fa3
date: 2026-12-07
review_of: SPEC-5
version: 5.0.0
reviewed_hash: sha256:9a1678ff709ba5fde8ecdf5a
---

# Review SPEC-5 5.0.0

- Reviewer: codex (codex-cli 0.174.0-alpha.17), model gpt-6.1-sol (config.toml), bộ luật sha256:e8d149303fa3
- Ngày: 2026-12-07
- Kết quả: **cần sửa**

## Tệp đã đọc

- specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md
- specs/spec/SPEC-5-giao-dien-hop-thu-mail.md
- specs/brief/BRIEF-1-alias-mail-app.md
- specs/review/SPEC-5-4.0.0.md
- specs/spec/SPEC-1-dang-nhap-phien-mat-khau-va-vai-tro.md
- specs/spec/SPEC-3-mail.md
- specs/spec/SPEC-6-giao-dien-quan-tri.md
- specs/spec/SPEC-6-giao-dien-quan-tri.rev.md
- specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.md
- specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md
- specs/spec/SPEC-8-lich-calendar-meet.md
- specs/spec/SPEC-8-lich-calendar-meet.rev.md
- specs/spec/SPEC-9-drive-cua-alias.md
- specs/spec/SPEC-9-drive-cua-alias.rev.md
- specs/src/SRC-25-design-system-mail-alias.md
- specs/src/SRC-27-yeu-cau-ui-ux-mvp.md
- specs/src/SRC-29-yeu-cau-cai-tien-header.md
- specs/src/SRC-38-owner-answers-2026-11-05-lam-moi-giao-dien.md
- specs/src/SRC-40-owner-answers-2026-11-05-lam-lai-giao-dien-soan-.md
- specs/src/SRC-41-yeu-cau-bam-dong-thu-mo-chi-tiet-va-o-tim-thu-nh.md
- specs/src/SRC-42-owner-tra-loi-2026-11-05-ve-dong-thu-va-o-tim-th.md
- specs/src/SRC-43-yeu-cau-nut-reply-va-forward-o-cuoi-thu.md
- specs/src/SRC-46-yeu-cau-tai-dinh-kem-va-the-tep-ro-rang.md
- specs/src/SRC-47-yeu-cau-nut-icon-va-tach-phan-cuoi-thu.md
- specs/src/SRC-50-yeu-cau-logo-inapps-o-thanh-phien.md
- specs/src/SRC-53-yeu-cau-gom-tai-khoan-vao-menu-tha-xuong.md
- specs/src/SRC-61-owner-doi-mau-giao-dien-theo-logo-inapps.md
- specs/src/SRC-62-design-system-mail-alias-1-2-mau-theo-logo.md
- specs/src/SRC-72-owner-giao-dien-ba-cot-theo-kieu-gmail.md
- specs/src/SRC-73-owner-dong-nhat-kieu-drive-va-hop-thu-nut-tao-o-.md
- specs/src/SRC-74-owner-vi-tri-nut-theo-trang-thai-cot-menu.md
- specs/src/SRC-76-owner-chuyen-anh-viet-va-che-do-sang-toi.md
- specs/src/SRC-77-ban-dich-tieng-anh-giao-dien-web.md
- specs/src/SRC-78-design-system-mail-alias-1-3-che-do-toi.md
- specs/src/SRC-86-owner-yeu-cau-2026-11-17-nut-lam-moi-danh-sach-t.md
- specs/src/SRC-87-phan-hoi-kiem-thu-2026-11-18-invitation-dinh-kem.md
- specs/src/SRC-88-owner-answers-2026-11-18-src-87-invitation-dinh-.md
- specs/src/SRC-89-owner-answers-2026-11-18-phat-hien-review-change.md
- specs/src/SRC-90-kiem-production-2026-11-18-loi-moi-google-co-mee.md
- specs/src/SRC-91-owner-answers-2026-11-18-gop-loi-invite-ics-hien.md
- specs/src/SRC-92-owner-answers-2026-11-18-khoa-gop-invite-ics.md
- specs/src/SRC-93-owner-answers-2026-11-18-phat-hien-review-spec-5.md
- specs/src/SRC-94-owner-yeu-cau-2026-11-18-bo-cuc-the-loi-moi-va-d.md
- specs/src/SRC-95-mockup-spec-5-spec-8-the-loi-moi-dau-thu.md
- specs/src/SRC-96-owner-answers-2026-11-18-chon-phuong-an-b-cua-mo.md
- specs/src/SRC-97-owner-answers-2026-11-18-phat-hien-review-change.md
- specs/src/SRC-98-owner-answers-2026-11-18-chip-tep-tu-invite-ics-.md
- specs/src/SRC-99-owner-answers-2026-11-18-phat-hien-review-change.md
- specs/src/SRC-144-owner-tra-loi-2026-11-30-chu-ky-html-co-logo-the.md
- specs/src/SRC-146-mockup-spec-3-chu-ky-theo-alias-chep-tu-src-139-.md
- specs/src/SRC-148-owner-answers-2026-12-01-chon-huong-a-thiet-ke-l.md
- specs/src/SRC-149-design-system-mail-alias-1-4-huong-a-gon-va-day-.md
- specs/src/SRC-150-owner-answers-2026-12-01-review-spec-5-va-spec-6.md
- specs/src/SRC-151-owner-answers-2026-12-01-13-cau-clarify-cua-spec.md
- specs/src/SRC-152-owner-answers-2026-12-01-clarify-spec-5-spec-6.md
- specs/src/SRC-154-owner-answers-2026-12-01-sua-ac-131-va-ac-169-cu.md
- specs/src/SRC-156-design-ref-mail-alias-1-5-huong-b-than-thien.md
- specs/src/SRC-157-owner-answers-2026-12-07-design-system-1-5-huong.md
- specs/src/SRC-158-design-system-mail-alias-1-5-huong-b-than-thien.md
- ⚠ Codex khai đã đọc 1 tệp ngoài repo; đường dẫn không ghi ở đây, xem đầu ra thô `/Users/honda/.skyline-guard/reports/mailalias/2026-12-07-codex-SPEC-5-5.0.0.raw.log`.

## Phát hiện

| Mục | Vị trí | Loại | Phát hiện | Tình huống bác bỏ | Câu hỏi / cách giải quyết |
| --- | --- | --- | --- | --- | --- |
| X-11 / R-19 / ASM-04 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:70` | 3 | X-11 chèn một quy tắc tải lại đủ số dòng đang hiện và tính lại điểm tải tiếp, trong khi R-19 ở dòng 110 chỉ thay trang đầu và giữ con trỏ cũ, còn SRC-86 dòng 23, 28 chỉ xác nhận cập nhật trang đầu khi tự làm mới. | inference: Sau khi tải 25 dòng, có một thư mới chen lên đầu. Nếu chỉ thay 20 dòng và giữ 5 dòng tải thêm cũ, hội thoại thứ 20 cũ có thể biến mất. AC-83 đòi 26 dòng nhưng dừng trước lần Load more kế tiếp. | Sau Load more, làm mới tay và tự động phải truy vấn lại bao nhiêu dòng, và lần Load more tiếp theo bắt đầu từ hội thoại nào? |
| R-15 / AC-163 / AC-164 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:105` | 3 | R-15 chọn bộ nút theo view chứa hội thoại, kể cả khi danh sách đang ở view khác. Quy tắc này mở rộng SPEC-3/R-05 tại dòng 96, nơi phạm vi xóa và Not spam của hội thoại nhiều view phụ thuộc view hiện tại. SRC-152 dòng 24 chỉ chốt vị trí thanh thao tác. | inference: Mở link thiếu view cho hội thoại có thư ở Sent, Spam và Trash. AC-163 chỉ dùng hội thoại nằm riêng ở Trash, còn AC-164 mở từng hội thoại từ view hợp lệ, nên cả hai đều bỏ qua trường hợp có nhiều view ứng viên. | Với hội thoại có thư ở nhiều view và URL thiếu view hoặc chỉ view không chứa thư được mở rộng, nút nào hiện và mỗi nút được phép tác động vào đúng thư nào? |
| R-01 / AC-160 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:92` | 3 | R-01 tạo ngoại lệ cho việc rời màn hình sau Trash và yêu cầu Undo mở lại hội thoại. SPEC-3/R-17 tại dòng 108 quy định Undo mất khi rời màn hình hoặc tải lại, và còn dùng được đúng giây thứ 10. SRC-152 dòng 18 chỉ chốt đổi URL sau Mark unread. | inference: Ở 375, Trash đóng màn đọc và hiện danh sách, sau đó người dùng bấm Undo đúng 10,000 giây. AC-160 chỉ thử giây thứ 9 và sau giây thứ 10. | Đổi từ màn đọc sang danh sách sau Trash có giữ Undo không, bấm đúng giây thứ 10 có thành công không, và Undo thành công có bắt buộc mở lại màn đọc không? |
| R-21 / AC-105 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:112` | 3 | R-21 gộp các phần lịch trùng thành một thẻ, trong khi SPEC-3/R-20 tại dòng 111 yêu cầu liệt kê mọi đính kèm dù nằm ở đâu trong cấu trúc thư. SRC-91 dòng 16 và SRC-92 dòng 16 có quyết định gộp và chọn phần để tải, nhưng ngoại lệ chưa xuất hiện ở SPEC-3/R-20. | Một thư có hai phần invite.ics cùng tên và cùng byte ở hai vị trí. AC-105 đòi một thẻ. Nếu mỗi phần cũng là một đính kèm theo SPEC-3/R-20, hai tiêu chí cho kết quả khác nhau. | SPEC-3/R-20 có cần ghi ngoại lệ gộp các phần lịch theo SPEC-5/R-21, và hai quy tắc sẽ có hiệu lực cùng lúc ở phiên bản nào? |
| R-20 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:111` | 3 | R-20 lặp quy tắc chip trong thư và ẩn chip khi hủy của SPEC-8/R-25 tại dòng 116, đồng thời lặp bộ lọc link và cách mở của SPEC-8/R-27 tại dòng 109. SRC-98 dòng 19 chốt lấy ATTACH từ từng thư, còn SRC-99 dòng 18 chốt hai trường hợp hủy và lỗi đọc lịch. | Ở 375 có chip hợp lệ và tên dài. AC-104 kiểm cắt tên và giữ chip trong khung nhìn nhưng không đo việc cột phải xuống dưới cột trái theo SPEC-8/R-25. | SPEC-8/R-25 có sở hữu bố cục và trạng thái thẻ lời mời, còn SPEC-5/R-20 chỉ sở hữu việc lấy danh sách chip từ từng thư không? |
| R-04 / AC-133 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:95` | 3 | R-04 và AC-133 yêu cầu huy hiệu Đang bật xanh nhạt theo SRC-158 dòng 46 và 93. SPEC-6/R-03 bản 4.1.0 tại dòng 189 quy định huy hiệu này trung tính. Bản nháp SPEC-6 5.0.0 có quy định mới tại R-03 dòng 191. | Mở bảng tài khoản theo SPEC-6 4.1.0 và chạy AC-133. Cùng một huy hiệu phải có hai cặp màu khác nhau. | SPEC-5 và SPEC-6 5.0.0 có được duyệt cùng đợt để huy hiệu xanh thay thế yêu cầu trung tính không? |
| R-17 / AC-58 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:108` | 3 | R-17 nói khối thông báo đặt lại mật khẩu ở ngay dưới thanh trên mà thiếu điều kiện bề rộng của SPEC-7/R-05 tại dòng 67. Dưới 768, SPEC-7 đặt nó dưới hàng chọn view hoặc dưới thanh thao tác khi đọc thư. | Alias có hai thông báo mở Inbox rồi mở một thư ở 375. AC-58 chỉ thử Lịch sử bảo mật ở 1280. SPEC-7/AC-17 kiểm vị trí ở Inbox và SPEC-7/AC-20 kiểm khi đọc thư. | R-17 có giao toàn bộ vị trí khối thông báo cho SPEC-7/R-05 hay định nghĩa thêm một ngoại lệ ở màn nào? |
| R-04 / AC-71 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:95` | 3 | R-04 áp bán kính 16/10/999 cho thẻ, ô nhập và nút chính, và R-18 áp giao diện cho cả đăng nhập. SPEC-7/R-01 bản 0.7.0 tại dòng 63 vẫn quy định lần lượt 8/6/6px. | Mở trang đăng nhập ở chế độ Tối. AC-71 có thể đạt với cả hai bộ bán kính vì chỉ kiểm màu và tiêu đề. | Trang đăng nhập dùng bộ bán kính của SPEC-7 0.7.0 hay bộ của SRC-158, và phiên bản nào của SPEC-7 sẽ có hiệu lực cùng SPEC-5? |
| P-01 / AC-02 / AC-57 / AC-146 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:130` | 5 | P-01 ghi Y cho alias trên một ô gộp sidebar, Soạn thư và năm view. SRC-158 dòng 65–66 và R-17 phân biệt điều khiển theo bề rộng, trạng thái sidebar và phiên mật khẩu tạm, nên Y thiếu phạm vi hiển thị cụ thể. | Alias ở 375 không có sidebar theo AC-02. Alias ở 1280 đã thu sidebar không thấy Soạn thư theo AC-146. Phiên mật khẩu tạm không có các điều khiển này theo AC-57. Ô N của admin có AC-03 và AC-19, và không thấy rule cùng SPEC cho admin xem chính sidebar, nút Soạn thư hoặc năm view của Hộp thư. | P-01 muốn mô tả quyền dùng Hộp thư hay quyền nhìn thấy từng điều khiển ở từng trạng thái của shell? |
| X-04 / X-05 / X-22 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:86` | 3 | Dòng 86 vừa từ chối Thử lại ở S-04, vừa nói S-04 đã có Thử lại. X-04 dòng 63 và SRC-158 dòng 69 đều cho thử lại. Dòng này cũng từ chối đổi view ở S-01 dù R-17 không nêu việc điều hướng bị khóa khi danh sách đang tải. | Sau lỗi tải đầu, AC-07 đòi nút Try again tải lại. inference: Trong lúc lần thử lại còn chạy, người dùng bấm Sent. AC-10 chỉ bắt đầu từ S-02, S-03, S-04 hoặc S-05. | Ở S-04 nút Thử lại có hiện không, và trong S-01 bấm view khác được chấp nhận hay bị từ chối theo cách nào người dùng thấy được? |
| X-23 / X-24 / X-25 / AC-94 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:82` | 2 | X-23 đưa mọi kết quả làm mới từ S-05 về S-05 mà thiếu guard theo số hội thoại hay khả năng tải tiếp. SRC-86 dòng 23–24 nói giữ phần đã tải và phân biệt lỗi tay với lỗi tự động, nhưng không chốt giữ banner tải thêm sau một lần làm mới thành công đã hết dữ liệu. | inference: Có 21 hội thoại, tải thêm bị lỗi, sau đó hội thoại thứ 21 bị chuyển đi từ tab khác. Làm mới thành công trả đúng 20 và không còn trang sau. AC-94 chỉ thêm thư mới và đòi giữ banner. | Khi làm mới từ S-05 trả 0 hội thoại hoặc xác nhận hết trang, banner tải thêm phải biến mất hay vẫn cho Thử lại? |
| R-19 / AC-96 / AC-97 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:110` | 2 | R-19 và ASM-04 giới hạn số lần làm mới đồng thời, nhưng không quy định cách hợp nhất phản hồi Load more đang chờ với một lần làm mới. SRC-86 dòng 22–23 chỉ nói lịch tự làm mới và dữ liệu đã tải thêm. | inference: Bấm Load more ở phút 4, yêu cầu chưa xong khi tự làm mới ở phút 5. Một thư mới đổi vị trí biên trang, rồi kết quả Load more cũ đến sau. AC-96 chỉ kiểm lần tự làm mới chạy và AC-97 chỉ kiểm hai yêu cầu làm mới. | Nếu Load more đang chờ khi làm mới bắt đầu, yêu cầu nào được áp dụng, và điểm tải tiếp được xác lập từ danh sách nào? |
| X-17 / X-18 / X-21 / AC-91 / AC-92 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:76` | 5 | X-21 giữ S-06 khi lỗi với mọi trigger, nhưng R-19 và SRC-86 dòng 24 chỉ nói lỗi tự động im lặng, để ngỏ banner lỗi làm mới tay đã hiện trước đó. | inference: Bấm Làm mới bị lỗi, banner đang hiện, rồi phút thứ 5 lượt tự làm mới cũng lỗi. AC-91 thử lỗi tự động từ danh sách rỗng chưa có banner. AC-92 thử lại bằng tay. | Lỗi tự động khi đang ở S-06 giữ banner cũ, ẩn nó hay cập nhật nội dung của nó? |
| R-02 / AC-05 / AC-34 / AC-89 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:93` | 3 | R-02 cho nút Làm mới ở trạng thái rỗng, R-12 áp bốn trạng thái của R-02 cho tìm kiếm, còn R-19 và AC-89 loại kết quả tìm khỏi nút này. SRC-158 dòng 68 nói trạng thái rỗng không nút, còn SRC-86 dòng 21 nói riêng nút đầu danh sách thư. | Tìm zzz nhận 0 kết quả ở 375. AC-34 kiểm câu giải thích nhưng không kiểm nút. AC-89 không xác định dữ liệu tìm rỗng. | Có phải chỉ năm view hộp thư được thấy Làm mới khi rỗng và kết quả tìm rỗng luôn không có nút đó? |
| R-23 / R-07 / F-02 / AC-16 / AC-138 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:114` | 8 | R-23 quy định màn thư không khả dụng riêng ở khung đọc desktop theo SPEC-3/R-09 dòng 100. R-07 chỉ dẫn màn hội thoại mobile về bốn trạng thái danh sách, còn SRC-158 dòng 67–69 chỉ tả danh sách. | inference: Mở link tới thư của alias khác ở 375. AC-138 chỉ chạy ở 1280 và AC-16 chỉ thử lỗi tải có thể hồi phục. | Ở 375, link thư không khả dụng phải hiện câu nào, có nút Thử lại không, và nút quay lại đưa về đâu? |
| R-23 / AC-139 / AC-168 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:114` | 2 | R-23 có quy tắc bỏ kết quả đến muộn khi bấm dòng khác, nhưng chưa chốt kết quả của yêu cầu đang chờ khi đổi view hoặc rời màn đọc. SRC-150 dòng 24 chỉ chốt trạng thái trống khi chưa chọn thư. | inference: Bấm A, chuyển sang Sent trước khi A tải xong, rồi phản hồi A đến. AC-139 thử A rồi B, còn AC-168 đổi view khi T đã mở. | Khi rời màn đọc hoặc đổi view giữa lúc đang mở thư, kết quả đến muộn có được phép cập nhật khung đọc, URL hoặc dấu đã đọc không? |
| R-14 / R-05 / AC-39 / AC-112 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:104` | 3 | Hai AC lỗi đính kèm yêu cầu chữ #b4483b mà không đặt chế độ Sáng. SRC-158 dòng 44 và 92 quy định danger khác nhau theo chế độ. inference: #b4483b trên thẻ Tối #232019 chỉ đạt khoảng 3,04:1, dưới ngưỡng của R-05. | Tải một tệp PDF hoặc invite.ics đã gộp trong chế độ Tối và yêu cầu tải lỗi. AC-39 và AC-112 giữ mã màu Sáng, còn AC-65 không tạo lỗi tải tệp. | Thông báo lỗi trong thẻ ở chế độ Tối dùng token danger tối hay một cặp nền và chữ khác? |
| R-18 / AC-47 / AC-72 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:109` | 3 | R-18 và AC-72 cho phiên mật khẩu tạm đổi ngôn ngữ trong menu. SPEC-1/R-14 tại dòng 103 chỉ cho đổi mật khẩu, xem lịch sử bảo mật và đăng xuất. SRC-76 dòng 32–34 chống đỡ tùy chọn giao diện, còn SRC-151 dòng 42 nói về vị trí nút sáng/tối. | Phiên mật khẩu tạm mở menu rồi chọn English. AC-72 bắt buộc đổi được. SPEC-1/AC-60 dòng 254 chỉ kiểm lịch sử bảo mật và đăng xuất. | Đổi ngôn ngữ và chủ đề trên trình duyệt có phải ngoại lệ được phép trong phiên mật khẩu tạm hay phiên này chỉ áp lựa chọn đã lưu? |
| R-22 / AC-160 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:113` | 1 | SRC-158 dòng 66 yêu cầu toast Hoàn tác nằm trên thanh dưới và chừa chỗ cho FAB. R-22 chỉ dành khoảng trống cho dòng cuối và Load more, còn AC-160 chỉ yêu cầu toast trong khung nhìn. | inference: Toast ở 375 lọt trong khung nhìn nhưng bị FAB che nút Undo. AC-160 không đo giao nhau giữa hai vùng. | Toast Undo ở 375 phải nằm ở đâu để toàn bộ nút Undo luôn bấm được khi thanh dưới và FAB cùng hiện? |
| AC-125 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:283` | 6 | AC yêu cầu cuộn hết 21 hội thoại trước khi bấm Load more, trong khi SRC-158 dòng 31 và R-08 chỉ tải 20 hội thoại ở trang đầu. | Inbox có đúng 21 hội thoại. Một bản triển khai đúng phân trang không thể tới dòng 21 trước bước bấm Load more, nên phép thử không chạy đúng trình tự đã viết. | Có phải đo vị trí Load more sau khi cuộn hết 20 dòng đầu, rồi xác nhận dòng thứ 21 hiện sau khi bấm? |
| AC-13 / AC-133 / R-04 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:172` | 3 | Hai AC ghi mục đang chọn nền #fbeadf mà thiếu ngoại lệ sidebar desktop. SRC-158 dòng 42 và 65 đã nêu rõ sidebar dùng thẻ surface có bóng, phù hợp với R-17. | Ở 1280, Inbox đang chọn trong sidebar trắng có bóng còn mục Thư trên thanh trên có nền cam nhạt. AC-13 và AC-133 có thể bác giao diện này nếu đo tất cả mục đang chọn. | AC-13 và AC-133 cần đo những mục nào bằng #fbeadf và đo mục sidebar bằng nền surface ở bước nào? |
| AC-145 / R-09 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:302` | 6 | Fixture 123@example.test có chữ e, nhưng AC đòi dấu ? với lý do email không có chữ cái nào. R-09 tìm chữ cái Unicode đầu tiên của email, còn SRC-151 dòng 36 chỉ chốt fallback sang email. | Alias tên 123 và email 123@example.test. Theo mô tả R-09, avatar là E. AC-145 đòi ?. | Avatar lấy chữ cái đầu trong toàn bộ địa chỉ hay chỉ phần trước @, và dấu ? cần thử bằng dữ liệu nào? |
| AC-170 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:327` | 6 | SRC-158 dòng 50 yêu cầu màu ổn định theo địa chỉ gửi. AC dùng hai địa chỉ khác nhau, nên phần kiểm mỗi địa chỉ luôn có cùng một tông chỉ lặp lại yêu cầu. | inference: Màu được chọn theo vị trí dòng, rồi thư mới làm hai dòng đổi vị trí. Hai avatar vẫn thuộc bảng màu được phép và AC thiếu bước so màu cùng địa chỉ trước và sau. | Có cần cùng một địa chỉ xuất hiện ở hai dòng hoặc đổi thứ tự sau Làm mới để đo tính ổn định của màu? |
| AC-105 / AC-108 / AC-112 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:266` | 6 | AC-105 kỳ vọng tải đúng phần text/calendar theo SRC-92 dòng 16 nhưng cả hai phần có cùng tên và byte. AC-108 chỉ đếm thẻ, còn AC-112 không kiểm việc tránh chuyển sang phần còn lại như SRC-93 dòng 24 yêu cầu. | inference: App chọn sai phần ưu tiên nhưng cả hai phần tải thành công cùng byte. Người dùng vẫn thấy đúng một thẻ và cùng tệp. | Có thể thử ca phần được ưu tiên tải lỗi, phần còn lại tải được, rồi kiểm rằng chỉ có thông báo trong thẻ và không phát sinh tệp tải xuống không? |
| AC-42 / AC-43 / R-16 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:201` | 6 | SRC-47 dòng 23–24 và R-16 đặt khoảng cách 24px và 16px, còn AC-42 và AC-43 chỉ kiểm cận dưới. | inference: Khoảng cách 80px và 60px vẫn qua AC-42 dù sai số đo ghi trong rule. | 24px và 16px là số đo đích có dung sai bao nhiêu hay là cận dưới? |
| AC-23 / R-09 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:182` | 4 | AC-23 đặt câu lỗi đăng xuất và vị trí ngay dưới thanh phiên. SRC-53 dòng 19–21 chốt mục Đăng xuất và cách đóng menu, còn R-09 chỉ nêu khóa mục khi đang chờ. | Đăng xuất trả lỗi, phiên vẫn còn và thông báo hiện trong menu thay vì dưới thanh phiên. AC-23 bác hành vi này nhưng nguồn trích chưa chọn vị trí. | Khi đăng xuất lỗi, thông báo chính xác là gì và hiện ở đâu sau khi menu đóng? |
| R-15 / AC-40 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:105` | 7 | R-15 đưa SVG nội tuyến và cấm thêm thư viện vào SPEC. SRC-47 dòng 26–27 chống đỡ quyết định kỹ thuật cho nhóm nút này, còn spec-logic.md mục 7 đặt quyết định triển khai ở DSN hoặc PLAN. | inference: Biểu tượng giữ nguyên kích thước, nét, tên truy cập và giao diện khi rê chuột, nhưng được kết xuất từ một tài nguyên dùng chung. AC-40 có thể đạt trong khi yêu cầu kỹ thuật không đạt. | Có thể giữ kích cỡ, hình thức và tên truy cập trong SPEC, rồi chuyển lựa chọn SVG nội tuyến theo SRC-47 sang DSN hoặc PLAN không? |
| ASM-14 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:353` | 1 | ASM-14 ghi SRC-150, SRC-151 và SRC-152 còn draft và chưa có approved_by, nhưng cả ba tệp đều ghi status approved ở dòng 5 và approved_by HoaNguyen ở dòng 11. | Đối chiếu điều kiện duyệt ở ASM-14 với metadata ba nguồn. Các quyết định về trạng thái trống, tham số view và ngưỡng 768 đã có nguồn được duyệt. | Có điều kiện duyệt nào khác cho ba nguồn này ngoài metadata hiện có, hay ASM-14 đang giữ trạng thái cũ? |
| ASM-17 / R-09 / R-17 | `specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:356` | 1 | ASM-17 mô tả logo ảnh gốc, viền dưới thanh trên và ngoại lệ sidebar như lựa chọn suy ra. SRC-158 dòng 42, 48, 64–65 đã ghi rõ ngoại lệ sidebar, viền focus primary, logo ảnh gốc và viền dưới. | Người kiểm thử đọc ASM-17 có thể coi logo gradient là lựa chọn còn mở, dù nguồn nói ô gradient trong mockup chỉ là chỗ giữ. AC-44 và AC-48 đã kiểm ảnh gốc và viền. | Trong ASM-17, những mục nào còn thực sự cần owner chốt sau khi đối chiếu SRC-158 dòng 42, 48, 64 và 65? |

## Ba điểm hàng đầu

- X-11 / R-19 — Chốt cách làm mới sau Load more. Hai mô tả hiện tại có thể làm mất hội thoại ở điểm nối hoặc tải tiếp từ sai vị trí.
- R-15 / SPEC-3/R-05 — Chốt bộ nút và tập thư được phép thay đổi khi hội thoại có mặt ở nhiều view.
- R-01 / SPEC-3/R-17 — Chốt khi nào Undo còn hiệu lực sau khi rời màn đọc và thử đúng giây thứ 10.

## Chưa kiểm

- Đã đối chiếu theo nhóm mục và báo các phát hiện có dòng xác định. Chưa hoàn tất bảng chứng cứ riêng cho từng AC và mọi mệnh đề trong các rule dài.
- Các tài liệu ghi tới mockup và mã nguồn. Phát hiện ở đây dựa trên văn bản và các dòng tham chiếu, chưa chạy giao diện hay kiểm từng tài nguyên bắc cầu từ những nguồn đó.

## Bị loại

0 finding thiếu path:line hợp lệ. Đầu ra thô: `/Users/honda/.skyline-guard/reports/mailalias/2026-12-07-codex-SPEC-5-5.0.0.raw.log`

## Re-stamps

| Date | From | To | Note |
| --- | --- | --- | --- |
| 2026-12-07 | sha256:5f04f33285341c988360184c | sha256:9a1678ff709ba5fde8ecdf5a | chỉ đổi cách dẫn SRC-149 sang lời văn bản 1.4 sau khi SRC-158 duyệt; nội dung rule không đổi, tôi tự kiểm |
