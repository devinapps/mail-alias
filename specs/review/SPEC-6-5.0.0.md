---
reviewer: codex
model: gpt-6.1-sol (config.toml)
rules: sha256:e8d149303fa3
date: 2026-12-07
review_of: SPEC-6
version: 5.0.0
reviewed_hash: sha256:9af52346a03ea803942dde6a
---

# Review SPEC-6 5.0.0

- Reviewer: codex (codex-cli 0.174.0-alpha.17), model gpt-6.1-sol (config.toml), bộ luật sha256:e8d149303fa3
- Ngày: 2026-12-07
- Kết quả: **cần sửa**

## Tệp đã đọc

- specs/spec/SPEC-6-giao-dien-quan-tri.rev.md
- specs/spec/SPEC-1-dang-nhap-phien-mat-khau-va-vai-tro.md
- specs/spec/SPEC-2-quan-ly-alias-hub-va-cap-phat-tren-google.md
- specs/spec/SPEC-5-giao-dien-hop-thu-mail.md
- specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md
- specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.rev.md
- specs/src/SRC-158-design-system-mail-alias-1-5-huong-b-than-thien.md
- specs/src/SRC-157-owner-answers-2026-12-07-design-system-1-5-huong.md
- specs/src/SRC-30-yeu-cau-giao-dien-admin.md
- specs/src/SRC-80-owner-admin-dung-shell-chung-du-man-hinh.md
- specs/src/SRC-36-yeu-cau-reset-password-dang-popup-bo-nut-chi-tie.md
- specs/src/SRC-33-owner-answers-2026-11-02-man-hinh-hub-cua-giao-d.md
- specs/src/SRC-150-owner-answers-2026-12-01-review-spec-5-va-spec-6.md
- specs/src/SRC-31-yeu-cau-chi-tiet-tai-khoan-dang-popup.md
- specs/src/SRC-34-yeu-cau-form-tao-alias-dang-popup.md
- specs/src/SRC-1-alias-mail-app-product-requirements-v2-google-sh.md
- specs/src/SRC-68-owner-chieu-nguoc-chay-lai-thu-hong.md
- specs/src/SRC-151-owner-answers-2026-12-01-13-cau-clarify-cua-spec.md
- specs/src/SRC-152-owner-answers-2026-12-01-clarify-spec-5-spec-6.md
- specs/src/SRC-82-owner-rail-cua-admin-hien-bon-icon-ba-icon-app-m.md
- specs/src/SRC-37-owner-tra-loi-2026-11-05-ve-reset-password-va-di.md
- specs/src/SRC-61-owner-doi-mau-giao-dien-theo-logo-inapps.md
- specs/src/SRC-35-owner-tra-loi-2026-11-05-ve-popup-tao-alias.md
- specs/src/SRC-85-owner-yeu-cau-2026-11-10-them-nut-xoa-han-hub-ro.md
- specs/src/SRC-155-owner-answers-2026-12-02-change-spec-6-ac-161-ac.md
- specs/src/SRC-38-owner-answers-2026-11-05-lam-moi-giao-dien.md
- specs/src/SRC-78-design-system-mail-alias-1-3-che-do-toi.md
- specs/src/SRC-149-design-system-mail-alias-1-4-huong-a-gon-va-day-.md
- specs/src/SRC-148-owner-answers-2026-12-01-chon-huong-a-thiet-ke-l.md
- specs/src/SRC-72-owner-giao-dien-ba-cot-theo-kieu-gmail.md
- ⚠ Codex khai đã đọc 1 tệp ngoài repo; đường dẫn không ghi ở đây, xem đầu ra thô `/Users/honda/.skyline-guard/reports/mailalias/2026-12-07-codex-SPEC-6-5.0.0.raw.log`.

## Phát hiện

| Mục | Vị trí | Loại | Phát hiện | Tình huống bác bỏ | Câu hỏi / cách giải quyết |
| --- | --- | --- | --- | --- | --- |
| R-21 | `specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:209` | 3 | R-21 vừa ghi Hủy không gọi API, vừa yêu cầu gửi lệnh xóa chưa xác nhận ngay khi mở hộp thoại. SRC-80#L29 và L33 duyệt luồng gửi hai lần, còn SPEC-2/R-18 ở dòng 130 quy định thiếu xác nhận thì không xóa. | Admin mở hộp thoại rồi hủy. AC-91 chỉ đếm 0 lời gọi có xác nhận, nên vẫn đạt nếu giao diện tự dựng hộp thoại và bỏ qua lời gọi lấy cảnh báo từ server. | Owner xác nhận Hủy nghĩa là không gọi thêm API và AC-91 phải thấy đúng một lời gọi chưa xác nhận ngay khi mở hộp thoại chứ? |
| R-27 | `specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:215` | 3 | R-27 mở rộng điều kiện hiện nút thành mọi hub đã tắt. SRC-85#L22 ghi “chỉ cho hub đã tắt và không còn alias”, và SPEC-2/R-24 ở dòng 136 xét cả tài khoản disabled, setup incomplete và clean-up pending. | Hub đã tắt vẫn còn một tham chiếu clean-up pending. AC-129 không nêu số tài khoản còn trỏ tới hub. AC-131 giả lập mã từ chối nhưng không phân biệt tải Google bằng 0 với hub thật sự rỗng. | Với hub đã tắt còn một tài khoản trỏ tới, owner muốn ẩn nút hay hiện nút và để server từ chối? Hai trường hợp hub còn tham chiếu từ lúc tải và hub phát sinh tham chiếu sau lúc tải có khác nhau không? |
| AC-01 | `specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:371` | 3 | AC-01 và AC-02 yêu cầu avatar tài khoản dùng một trong năm màu với chữ #2a2420, trong khi R-01 giao nền avatar cho SPEC-5/R-09. SPEC-5 bản 5.0.0, dòng 100, yêu cầu nền primary và chữ trắng ở chế độ sáng. SRC-158#L50 mô tả năm màu chọn theo băm địa chỉ gửi. | Admin Cường mở Tài khoản ở chế độ sáng. Avatar nền primary chữ trắng đạt SPEC-5/R-09 nhưng trượt AC-01 và AC-02. Cả hai AC đã có dữ liệu để bộc lộ xung đột. | Avatar nút tài khoản admin dùng cùng token với SPEC-5/R-09 hay dùng bảng năm tông của avatar người gửi? |
| AC-03 | `specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:373` | 3 | AC-03 và R-01 yêu cầu mục sidebar đang chọn có nền accent-soft. SPEC-5/R-17 bản 5.0.0 ở dòng 108 dùng thẻ surface có bóng cho mục sidebar hiện tại, khớp ngoại lệ sidebar ở SRC-158#L42 và mô tả ở L65. | Ở 1280px, mở Tài khoản và áp cùng kiểu mục sidebar đã chọn như shell dùng chung. AC-03 sẽ đòi một kiểu khác. | Owner muốn sidebar Quản trị theo kiểu surface có bóng của shell chung hay có ngoại lệ accent-soft riêng? |
| R-04 | `specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:192` | 5 | R-04 gắn nút chính với chữ #ffffff, R-06 chỉ chỉ rõ cách đổi token màu nền, còn SRC-158#L87 và AC-124 đòi chữ #1c120d trên nền primary tối #b9795a. | Inference: nút Tạo alias giữ chữ trắng sau khi đổi sang Tối thì tỷ lệ tương phản với #b9795a khoảng 3,53:1, dưới N-02. AC-124 đo nút chính trên trang nhưng không mở popup Tạo alias. | Owner xác nhận mọi nút dùng primary, kể cả trong popup, lấy cả màu nền và màu chữ từ cùng bộ token của chế độ đang dùng chứ? |
| R-09 | `specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:197` | 1 | R-09 trích SRC-158 nhưng chỉ mô tả cột Tải bằng số tải/sức chứa và nhãn. SRC-158#L62 ghi riêng “thanh tải 8px gradient trong cột Tải”, còn SRC-33#L24–25 xác nhận tải lấy từ Google. | Hub tải 10/30 hiện đúng số và huy hiệu nhưng thiếu thanh tải. AC-29 và AC-159 đều có thể đạt. | Thanh tải 8px trong SRC-158#L62 có bắt buộc ở bảng Hub không, và thẻ Hub ở 375px có dùng cùng thanh đó không? |
| AC-29 | `specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:399` | 3 | AC-29 ghi hub đã tắt có hai nút Bật hub và Sửa sức chứa, trong khi R-27 và AC-129 yêu cầu thêm Xóa hẳn hub. SRC-85#L22 duyệt nút xóa cho hub đã tắt và rỗng. | Cho hub-2 đã tắt, tải 0 và không còn bất kỳ tài khoản nào trỏ tới. AC-29 mong hai nút, trong khi AC-129 mong thấy thêm nút xóa. | Owner muốn bổ sung nút Xóa hẳn hub vào kỳ vọng AC-29 hay dùng một fixture còn tài khoản trỏ tới để kiểm riêng điều kiện ẩn nút? |
| R-23 | `specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:211` | 2 | R-23 cho chạy đối soát ở mọi trạng thái trừ đang tải, nhưng máy trạng thái chỉ có đường chạy thành công từ S-38, S-39 và S-45. SRC-80#L23 và L27 duyệt thao tác chạy lại, còn SPEC-2/R-14 ở dòng 126 cho chạy theo yêu cầu. | Đọc báo cáo trả 500, admin chọn Chạy đối soát ngay trên banner lỗi và lần chạy thành công. AC-102 chỉ bấm Thử lại, AC-104 và AC-117 bắt đầu từ ba trạng thái khác. | Khi đang ở S-40, Chạy đối soát thành công có chuyển sang S-37 như X-63, X-64 và X-72 không? |
| AC-97 | `specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:467` | 6 | AC-97 dùng sẵn n = 1 nên chưa chứng minh điều kiện lọc khi gửi lại. SRC-80#L29 và L33 giới hạn N ở alias lỗi còn bật, còn SPEC-2/R-17 ở dòng 129 giới hạn gửi lại ở các alias lỗi. | Inference: hai alias gửi lỗi, một alias bị tắt trước lần gửi lại và một alias đã nhận thư thành công vẫn đang bật. AC-97 chỉ kiểm hộp thoại và mã đợt gốc, nên không phân biệt được tập người nhận đúng. | Owner xác nhận AC cần quan sát chỉ alias vừa lỗi vừa còn bật nhận thư, và cần kỳ vọng gì khi alias cuối cùng bị tắt giữa lúc xem số người nhận và lúc xác nhận? |
| R-22 | `specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:210` | 8 | R-22 yêu cầu chuỗi dán chứa CR hoặc LF tới server để hiện lỗi riêng theo SPEC-2/R-17 ở dòng 129, nhưng AC-98 chỉ đặt trước mã lỗi trả về. | Inference: admin dán `Nghỉ\nlễ` vào ô tiêu đề một dòng, UI làm mất ký tự xuống dòng trước khi gửi rồi mở hộp thoại xác nhận. AC-98 vẫn đạt khi stub luôn trả ANNOUNCEMENT_SUBJECT_LINE_BREAK. | Khi dán tiêu đề chứa LF hoặc CRLF, owner muốn người dùng thấy lỗi ngay lúc dán hay sau khi bấm Gửi, và hộp thoại có phải luôn không xuất hiện trong cả hai ca? |
| AC-171 | `specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:541` | 8 | AC-171 yêu cầu phản hồi nhìn thấy được khi tự tắt login, nhưng với tự xóa chỉ kiểm tài khoản còn trong danh sách. SPEC-2/R-08 ở dòng 120 quy định tự xóa bị từ chối. | Admin xác nhận xóa chính mình, server từ chối và hộp thoại biến mất mà không báo gì. AC-171 vẫn đạt vì dòng tài khoản còn nguyên. | Sau khi tự xóa bị từ chối, hộp thoại có giữ mở không và admin phải thấy chính xác câu nào, ở vị trí nào? |
| R-05 | `specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:193` | 5 | R-05 ghi điều kiện Xem thêm là “từ bản ghi thứ 50 trở đi” và còn chờ owner. SRC-80#L35 và L39 đã chốt điều kiện dựa trên lần tải vừa rồi trả đủ 50, đúng như ASM-22. | AC-21 đã phân biệt hai cách hiểu bằng lần tải 50 rồi 2 bản ghi. Theo tổng tích lũy vẫn còn nút ở 52, theo quyết định của owner thì nút biến mất. | Owner xác nhận điều kiện duy nhất là lần tải gần nhất trả đủ 50, bất kể tổng số dòng đang hiện? |
| AC-08 | `specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:378` | 6 | AC-08 rê lên hàng Đang bật rồi kiểm viền huy hiệu trung tính ở hàng khác. SRC-158#L47 cho giá trị màu viền và L62 quy định nền hover, còn R-03 yêu cầu huy hiệu trung tính tách khỏi nền trên chính hàng đang hover. | Inference: CSS bỏ viền chỉ trên hàng trung tính đang hover. AC-08 vẫn đạt vì hàng trung tính chưa từng được rê chuột. | AC có cần rê trực tiếp lên Đã tắt và Thiết lập chưa xong rồi kiểm viền trong cả Sáng và Tối không? |
| R-08 | `specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:196` | 7 | R-08 đưa tên hằng ACCOUNT_PAGE_SIZE và đường dẫn tệp triển khai vào SPEC dù SRC-152#L36 đã xác nhận hành vi 50 tài khoản một trang. | Inference: đổi tên hoặc chuyển chỗ hằng, giữ nguyên giao diện. AC-10 và AC-11 vẫn đạt đúng ở biên 50 và 51, còn tham chiếu triển khai trong rule trở nên lỗi thời. | Owner có cần truy vết hằng triển khai ở artifact thiết kế hay chỉ cần giữ quyết định 50 mỗi trang và nguồn SRC-152#L36 trong SPEC? |

## Ba điểm hàng đầu

- R-21, dòng 209. Làm rõ lần lấy cảnh báo khi mở hộp thoại xóa tài khoản cũ và lần xác nhận thực sự xóa. AC-91 hiện có thể đạt khi bỏ qua lần lấy cảnh báo.
- R-27, dòng 215, và AC-29, dòng 399. Chốt khi nào nút Xóa hẳn hub hiện, gồm hub tải Google bằng 0 nhưng vẫn còn tài khoản trỏ tới.
- AC-01, dòng 371, và AC-03, dòng 373. Token avatar và kiểu mục sidebar đang chọn xung đột với shell dùng chung của SPEC-5 bản 5.0.0.

## Chưa kiểm

- Review chưa hoàn tất theo phạm vi yêu cầu. Chưa xác minh trọn từng dòng của bản cha theo revises 4.1.0, mọi nguồn được trích và mọi SPEC liên quan. Một số đầu ra đọc tệp bị cắt, bao gồm các phần của artifact và nguồn.
- Chưa có đối chiếu hai câu cho từng R, X, P và AC. Các mục chưa xuất hiện trong findings hoặc spec chưa có kết luận riêng.
- Chưa kiểm hết chuỗi trích dẫn gián tiếp qua các SRC, BRIEF-1 và mockup, cũng như toàn bộ các trường hợp biên thời gian, cạnh tranh giữa hai admin và chuyển trạng thái khi API lỗi.

## Bị loại

0 finding thiếu path:line hợp lệ. Đầu ra thô: `/Users/honda/.skyline-guard/reports/mailalias/2026-12-07-codex-SPEC-6-5.0.0.raw.log`
