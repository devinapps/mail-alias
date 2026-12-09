---
reviewer: codex
model: gpt-6.1-sol (config.toml)
rules: sha256:e8d149303fa3
date: 2026-12-07
review_of: SPEC-7
version: 1.0.0
reviewed_hash: sha256:7a07f11f8c45d70bd1d0b47e
---

# Review SPEC-7 1.0.0

- Reviewer: codex (codex-cli 0.174.0-alpha.17), model gpt-6.1-sol (config.toml), bộ luật sha256:e8d149303fa3
- Ngày: 2026-12-07
- Kết quả: **cần sửa**

## Tệp đã đọc

- specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md
- specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.md
- specs/src/SRC-158-design-system-mail-alias-1-5-huong-b-than-thien.md
- specs/src/SRC-157-owner-answers-2026-12-07-design-system-1-5-huong.md
- specs/src/SRC-32-yeu-cau-giao-dien-phan-tiep-theo.md
- specs/src/SRC-61-owner-doi-mau-giao-dien-theo-logo-inapps.md
- specs/src/SRC-153-owner-answers-2026-12-01-thu-tu-hang-chon-view-v.md
- specs/src/SRC-59-owner-thong-bao-dat-lai-mat-khau-chi-hien-1-lan-.md
- specs/src/SRC-26-owner-answers-2026-11-01-design-system-direction.md
- specs/src/SRC-25-design-system-mail-alias.md
- specs/src/SRC-62-design-system-mail-alias-1-2-mau-theo-logo.md
- specs/src/SRC-38-owner-answers-2026-11-05-lam-moi-giao-dien.md
- specs/src/SRC-54-owner-quyet-dinh-2026-11-05-khong-chuyen-incard-.md
- specs/src/SRC-78-design-system-mail-alias-1-3-che-do-toi.md
- specs/src/SRC-149-design-system-mail-alias-1-4-huong-a-gon-va-day-.md
- specs/src/SRC-148-owner-answers-2026-12-01-chon-huong-a-thiet-ke-l.md
- specs/src/SRC-156-design-ref-mail-alias-1-5-huong-b-than-thien.md
- ⚠ Codex khai đã đọc 1 tệp ngoài repo; đường dẫn không ghi ở đây, xem đầu ra thô `/Users/honda/.skyline-guard/reports/mailalias/2026-12-07-codex-SPEC-7-1.0.0.raw.log`.

## Phát hiện

| Mục | Vị trí | Loại | Phát hiện | Tình huống bác bỏ | Câu hỏi / cách giải quyết |
| --- | --- | --- | --- | --- | --- |
| F-01 | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:93` | 3 | Bước 3 cho vào khu theo vai ngay khi nhập đúng, trong khi SPEC-1/R-14 dòng 103 yêu cầu đi thẳng tới màn đổi mật khẩu khi dùng mật khẩu tạm, và SPEC-1/R-01 dòng 115–122 còn kiểm khóa, trạng thái tài khoản và hub. | Inference: một alias dùng đúng mật khẩu tạm được đưa vào Inbox. AC-01 và AC-03 ghi Covers F-01 nhưng không chạy nhánh này. SPEC-5/AC-47 bắt đầu sau khi alias đã tới trang đổi mật khẩu. | Bước 3 sẽ dẫn chiếu bảng quyết định SPEC-1/R-01 và nhánh bắt buộc đổi mật khẩu SPEC-1/R-14 như thế nào? |
| R-05 | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:69` | 3 | Cụm «mỗi lần đặt lại báo 1 lần» bỏ điều kiện đếm của SPEC-1/R-14 và R-15 dòng 103–104. SRC-59 dòng 28–30 xác nhận lần đăng nhập bằng mật khẩu tạm vẫn hiện thông báo và chưa tính là đã báo. | Inference: alias thấy thông báo khi dùng mật khẩu tạm nhưng mất thông báo ở lần đầu dùng mật khẩu tự đặt. AC-17, AC-19 và AC-20 dựng sẵn trạng thái phiên. SPEC-1/AC-113–AC-115 thực hiện chuỗi đăng nhập. | R-05 sẽ dẫn chiếu trực tiếp R-14/R-15 để bảo đảm thông báo xuất hiện ở phiên mật khẩu tạm, kể cả tài khoản admin bị đặt lại, và chỉ được đánh dấu đã báo ở thời điểm SPEC-1 quy định chứ? |
| — | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:149` | 3 | Loại chế độ tối theo SRC-26 dòng 18 xung đột với SPEC-5/R-18 dòng 107 bản duyệt và dòng 109 bản revision. SRC-157 dòng 27 duyệt thay đổi màu tối và SRC-158 dòng 74, 79–96 quy định bộ màu. | Inference: trình duyệt đã lưu Tối, người dùng đăng xuất rồi mở trang đăng nhập. AC-01 bắt buộc màu sáng mà Given không chọn Sáng. | Owner xác nhận các màn SPEC-7 áp chế độ đã lưu theo SPEC-5/R-18 và các AC ghi mã màu sáng sẽ đặt điều kiện Sáng chứ? |
| AC-15 | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:124` | 3 | AC đòi nút biến mất ở 52 dòng, còn R-04 dòng 68 và lưới dòng 59 ra điều kiện theo mốc 50 mà không nói mốc áp cho trang đầu, trang vừa tải hay tổng số dòng. | Inference: 50 dòng đầu cộng 2 dòng cuối cho tổng 52. AC-15 bác bỏ cách giữ nút theo tổng. Chưa có AC cho đúng 50 bản ghi và đã hết lịch sử. | Nút Xem thêm phụ thuộc vào dấu hiệu còn trang tiếp hay số bản ghi của lần tải gần nhất, và với đúng 50 bản ghi tổng cộng người dùng thấy gì? |
| R-04 | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:77` | 2 | Bảng quyết định lỗi luôn bỏ bảng, trong khi SRC-158 dòng 69 yêu cầu «giữ dữ liệu đã tải». Lưới dòng 54–59 kết thúc ở S-02 dù AC-15 cho bấm Xem thêm tại đó. | Inference: trang đầu đã hiện 50 dòng, tải thêm lỗi rồi người dùng bấm Thử lại hai lần. AC-14 thử lỗi tải đầu rồi hồi phục. AC-15 thử tải thêm thành công. | Khi tải thêm đang chờ, thất bại hoặc được thử lại, 50 dòng cũ và nút cuối danh sách hiển thị thế nào, và lần bấm lặp được xử lý ra sao? |
| P-01 | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:85` | 3 | Hai ô Y lặp quyền trên chính mình của SPEC-1/P-03 và P-08 dòng 144 và 149, nhưng gộp hai hành động vào một hàng. P-01 không có ô N để đối chiếu ngược. | Inference: admin mở lịch sử của chính mình được nhưng giao diện cũng hiển thị lịch sử người khác. AC-06 và AC-18 chỉ mở trang đổi mật khẩu. SPEC-1/AC-88 thử từ chối admin xem lịch sử người khác. | Có thể dẫn chiếu riêng SPEC-1/P-03, P-08 và P-10, rồi chỉ rõ AC giao diện nào chứng minh mỗi vai thấy trang của mình và không thấy dữ liệu của người khác không? |
| R-01 | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:65` | 3 | R-01 lặp gợi ý quên mật khẩu của SPEC-1/R-13 dòng 102 nhưng chỉ nêu một dòng chữ. R-13 còn yêu cầu link email tới địa chỉ liên hệ cấu hình được. | Inference: trang có dòng đúng chữ nhưng người dùng không thể mở trình gửi thư từ đó. AC-01 và AC-02 vẫn có thể đạt. SPEC-1/AC-25 kiểm tra hai địa chỉ cấu hình. | R-01 và AC-01 sẽ dẫn chiếu và kiểm tra link liên hệ của SPEC-1/R-13 chứ? |
| DF-01 | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:42` | 8 | SRC-158 dòng 70 nói về tiêu đề, snippet và tên người gửi thư, còn dòng 19 chỉ nêu bề rộng. Hai dòng này chưa quy định cách hiện tên người thực hiện trong lịch sử bảo mật. | Inference: tên dài 100 ký tự liền nhau đẩy trường địa chỉ nguồn khỏi thẻ ở 375 px. AC-16 không có dữ liệu dài. Cũng chưa có AC cho trường thiếu. | Với tên người thực hiện dài liền mạch hoặc thiếu, nội dung nào phải hiện ở 375 và 1280, và nguồn nào chốt cách trình bày đó? |
| R-02 | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:66` | 1 | SRC-158 dòng 40 và 44 định nghĩa màu, SRC-32 dòng 16 chỉ yêu cầu làm phần tiếp theo. Các dòng này chưa quy định banner dưới ô nhập, câu đang gửi hay khóa nút. | Inference: người dùng nhấn Enter lần nữa trong khi nút bị khóa, hoặc mất kết nối và nút kẹt ở trạng thái đang gửi. AC-04 chỉ quan sát nút cho tới khi có phản hồi. | Nguồn nào chốt trạng thái gửi và người dùng phải thấy gì sau lỗi kết nối hoặc lần gửi lặp? |
| R-04 | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:68` | 1 | SRC-158 dòng 57 và 67–69 có chiều cao dòng cùng mẫu tải, rỗng và lỗi. Dòng 67 nói về thẻ thư, dòng 68 có hình minh họa, còn các dòng được trích chưa quy định bảng lịch sử bốn cột, thẻ ở 375 hay mốc 50. SPEC-1/DF-14 dòng 55 mô tả dữ liệu, chưa chốt bố cục hoặc phân trang. | Inference: danh sách rỗng chỉ có chữ và danh sách 1280 có hàng cao 44 px. AC-13 và AC-12 vẫn có thể đạt. | Nguồn nào chốt bố cục lịch sử, mốc phân trang và việc có hay không có hình minh họa ở trạng thái rỗng? |
| F-02 | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:97` | 3 | Kiểm yêu cầu theo từng ký tự lặp SPEC-1/R-04 dòng 93. SRC-32 dòng 16 chưa nêu bảy chỉ báo, dù AC-07 và AC-08 đòi kết quả chính xác cho cả bảy. | Inference: nhập chuỗi 128 rồi 129 ký tự hoặc xóa về rỗng, nhưng chỉ báo vẫn giữ kết quả cũ. AC-07 và AC-08 chỉ thử 7 và 8 ký tự. SPEC-1/AC-63 và AC-65 thử dấu cách, ký tự điều khiển và biên trên khi đặt mật khẩu. | Bảy chỉ báo ánh xạ chính xác vào những điều kiện nào của SPEC-1/R-04, và chỉ báo đổi thế nào khi xóa về rỗng hoặc vượt 128 ký tự? |
| R-07 | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:71` | 3 | Yêu cầu giữ nguyên chữ thiếu điều kiện ngôn ngữ của SPEC-5/R-18 dòng 107 bản duyệt và dòng 109 bản revision. Hai mục này giới hạn việc giữ chữ tiếng Việt vào lúc chọn Tiếng Việt. SRC-32 dòng 16 chưa nêu quy tắc giữ chữ. | Inference: người dùng lưu English rồi đăng xuất. SPEC-5/AC-63 yêu cầu «Sign in», trong khi SPEC-7/AC-01 yêu cầu «Đăng nhập» mà không đặt ngôn ngữ. | R-07 sẽ dẫn chiếu SPEC-5/R-18 và các AC kiểm chữ tiếng Việt sẽ đặt Given là Tiếng Việt chứ? |
| R-05 | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:69` | 5 | R-05 không nói vị trí dưới 768 px khi không có hàng chọn view lẫn thanh thao tác đọc thư. SPEC-5/R-22 dòng 111 bản duyệt nêu Lịch không có hàng chọn view, còn SRC-153 dòng 17–18 chốt thứ tự ở 375 px cho danh sách và màn đọc thư. | Inference: phiên có thông báo ở màn bắt buộc đổi mật khẩu tại 375 px, hoặc người dùng kéo cửa sổ từ 767 lên 768 px. AC-17 và AC-20 chỉ thử Inbox ở 375 và 1280. | Khi cả hai thanh phụ đều vắng mặt, thông báo nằm ở đâu, và vị trí nào phải thấy ở chính xác 767 và 768 px? |
| F-03 | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:103` | 3 | Bước mở Lịch sử bảo mật qua menu lặp SPEC-5/R-09 dòng 98 bản duyệt và dòng 100 bản revision. SRC-158 dòng 64 xác nhận chip tài khoản có avatar, còn SPEC-5/R-09 và SRC-54 dòng 16–20 xác nhận đường vào qua menu. | Inference: menu mất mục Lịch sử bảo mật nhưng mở URL trực tiếp vẫn được. AC-12 vẫn đạt. SPEC-5/AC-45 và AC-47 thử đi qua menu. | AC-12 sẽ đi qua menu hay chỉ giữ Covers cho tải dữ liệu và giao toàn bộ kiểm tra điều hướng cho SPEC-5/AC-45 và AC-47? |
| AC-05 | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:114` | 6 | Given dựng sẵn việc đổi mật khẩu thành công, còn When tự mở trang đăng nhập. AC chưa chứng minh điều hướng của F-02 bước 3 theo SPEC-1/R-10 dòng 99. | Inference: banner hiện nếu mở trang thủ công nhưng sau khi đổi mật khẩu người dùng vẫn ở form. AC-05 có thể đạt. SPEC-1/AC-16 thử hành động đổi thật và điều hướng. | AC-05 sẽ thực hiện đổi mật khẩu rồi quan sát điều hướng tự động, hay chỉ giữ Covers cho cách trình bày banner? |
| AC-10 | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:119` | 6 | SPEC-1/R-04 dòng 93 yêu cầu nêu từng luật vi phạm, còn AC-10 chỉ kiểm số dòng và không định danh hai luật. | Inference: hệ thống trả thiếu chữ hoa và ký tự đặc biệt nhưng banner lặp «thiếu chữ hoa» ở cả hai dòng. AC vẫn có thể đạt. | Hai luật vi phạm cụ thể và hai dòng người dùng phải thấy là gì? |
| AC-01 | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:110` | 1 | SRC-158 dòng 55–58, 60 và 63 hỗ trợ các thông số chung của thẻ, ô và nút. Các dòng đó và SRC-32 dòng 16 chưa chốt căn giữa, mốc 400 px, bố cục không có shell hay chiều rộng nút của trang đăng nhập. Bản 0.7.0 dòng 63 và 108 có các lựa chọn kế thừa này. | Inference: thẻ rộng 401 px ở viewport 1280 thì AC-01 bác bỏ được, nhưng người đọc phải tìm bản 0.7.0 để truy ra mốc đó. | R-01 và AC-01 sẽ trỏ dòng nào của baseline đã duyệt cho giới hạn 400 px và bố cục riêng của trang đăng nhập? |
| AC-09 | `specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md:118` | 7 | Điều kiện «0 request» không chỉ rõ request đổi mật khẩu và dùng cơ chế vận chuyển làm tiêu chí. SPEC-1/R-11 dòng 100 đã quy định từ chối trước khi gửi form, còn spec-logic.md dòng 105 đặt endpoint và chi tiết công nghệ ở lớp thiết kế hoặc kế hoạch. | Inference: giao diện từ chối đúng và không gửi đổi mật khẩu, nhưng một request nền không liên quan vẫn xảy ra. Cách đọc nguyên văn có thể đánh trượt AC. | Owner muốn AC chứng minh người dùng thấy lỗi và thao tác đổi chưa được gửi, hay thực sự cấm cả request nền không liên quan? |

## Ba điểm hàng đầu

- F-01 bước 3 có thể đưa phiên mật khẩu tạm vào khu theo vai, trái yêu cầu đi thẳng tới Đổi mật khẩu của SPEC-1/R-14.
- R-05 lược mất điều kiện đếm lần báo theo SPEC-1/R-14 và R-15. Ba AC thông báo của SPEC-7 đều bắt đầu với trạng thái phiên đã dựng sẵn.
- Loại chế độ tối ở dòng 149 xung đột với SPEC-5/R-18 và quyết định màu tối của SRC-157. Các AC mã màu chưa đặt điều kiện Sáng.

## Chưa kiểm

- Artifact khai parent: [] ở dòng 11. Bản SPEC-7 0.7.0 được đọc làm baseline vì dòng 16 khai revises.
- SPEC-1, SPEC-5 bản duyệt và revision, cùng BRIEF-1 được đối chiếu ở các mục liên quan. Chưa xác minh trọn các tài liệu đối chiếu này hoặc toàn bộ nguồn bậc sâu do chúng và các SRC dẫn tiếp. SPEC-6 chỉ xuất hiện trong changelog và được kiểm tra ở mục chữ giao diện để phân biệt phạm vi.
- Review tĩnh trên tệp. Chưa chạy AC hoặc kiểm giao diện thực tế.

## Bị loại

0 finding thiếu path:line hợp lệ. Đầu ra thô: `/Users/honda/.skyline-guard/reports/mailalias/2026-12-07-codex-SPEC-7-1.0.0.raw.log`
