---
reviewer: codex
model: gpt-6.2-sol (config.toml)
rules: sha256:e8d149303fa3
date: 2026-12-24
---

# Review DSN-1 0.11.0

- Reviewer: codex (codex-cli 0.180.0-alpha.5.1), model gpt-6.2-sol (config.toml), bộ luật sha256:e8d149303fa3
- Ngày: 2026-12-24
- Kết quả: **cần sửa**

## Tệp đã đọc

- specs/design/DSN-1-kien-truc-alias-mail-app.rev.md
- specs/spec/SPEC-1-dang-nhap-phien-mat-khau-va-vai-tro.md
- specs/spec/SPEC-2-quan-ly-alias-hub-va-cap-phat-tren-google.md
- specs/spec/SPEC-3-mail.rev.md
- specs/spec/SPEC-4-nen-tang-va-van-hanh.md
- specs/brief/BRIEF-1-alias-mail-app.md
- specs/src/SRC-165-owner-answers-2026-12-24-danh-sach-hoi-thoai-khi.md
- specs/src/SRC-5-owner-answers-2026-10-27-deadline-approach.md
- specs/src/SRC-2-owner-answers-2026-10-27-project-setup.md
- specs/src/SRC-20-owner-answers-2026-10-27-dsn-1-side-questions.md
- specs/src/SRC-21-owner-answers-2026-10-27-dsn-1-round-6.md
- specs/src/SRC-63-owner-chuyen-hop-thu-nhan-vien-thanh-alias-ten-c.md
- specs/src/SRC-68-owner-chieu-nguoc-chay-lai-thu-hong.md
- specs/src/SRC-67-owner-gop-chuyen-dia-chi-ve-spec-2.md
- specs/src/SRC-1-alias-mail-app-product-requirements-v2-google-sh.md
- specs/src/SRC-18-owner-answers-2026-10-27-dsn-1-round-5.md
- specs/src/SRC-84-bang-chung-production-2026-11-09-probe-inbound-h.md
- specs/src/SRC-69-owner-xoa-tai-khoan-cu-co-thu-bo-qua-file-va-lic.md
- specs/src/SRC-70-owner-mat-khau-tai-khoan-tao-lai-khi-tro-lai-hop.md
- specs/src/SRC-17-owner-answers-2026-10-27-dsn-1-round-4.md
- specs/src/SRC-12-owner-answers-2026-10-27-after-review-round-4.md
- specs/src/SRC-23-owner-answers-2026-10-28-dsn-1-revision-0-1-1.md
- specs/src/SRC-19-owner-answers-2026-10-27-r-09-alert-details.md
- specs/src/SRC-146-mockup-spec-3-chu-ky-theo-alias-chep-tu-src-139-.md
- specs/src/SRC-14-owner-answers-2026-10-27-dsn-1-stack-round-1.md
- specs/src/SRC-15-owner-answers-2026-10-27-dsn-1-stack-round-2.md
- specs/src/SRC-16-owner-answers-2026-10-27-dsn-1-stack-round-3.md
- specs/src/SRC-3-owner-answers-2026-10-27-refactoring-scope.md
- specs/src/SRC-59-owner-thong-bao-dat-lai-mat-khau-chi-hien-1-lan-.md
- specs/src/SRC-65-owner-chep-mail-chuyen-dia-chi-tro-lai-hop-thu-t.md
- specs/src/SRC-66-owner-sau-review-chep-mail-va-tro-lai-hop-thu-th.md
- specs/src/SRC-71-owner-bat-convert-va-tro-lai-chi-chep-mail.md
- specs/src/SRC-81-owner-khong-ghi-audit-khi-mo-hop-thoai-xoa-tai-k.md
- specs/src/SRC-83-owner-bug-report-2026-11-09-tao-alias-cham-va-th.md
- specs/src/SRC-85-owner-yeu-cau-2026-11-10-them-nut-xoa-han-hub-ro.md
- specs/src/SRC-142-owner-tra-loi-2026-11-05-ve-noi-dung-thu-dang-ri.md
- specs/src/SRC-143-owner-tra-loi-2026-11-05-sau-review-noi-dung-ric.md
- specs/src/SRC-144-owner-tra-loi-2026-11-30-chu-ky-html-co-logo-the.md
- specs/src/SRC-147-owner-yeu-cau-2026-11-30-gom-ba-nhanh-len-main-g.md
- specs/src/SRC-4-owner-answers-2026-10-27-brief-1-open-questions.md
- specs/src/SRC-6-owner-answers-2026-10-27-spec-1-and-release-orde.md
- specs/src/SRC-7-owner-answers-2026-10-27-detail-spec-1-to-spec-4.md
- specs/src/SRC-8-owner-answers-2026-10-27-after-review-spec-1-to-.md
- specs/src/SRC-9-owner-answers-2026-10-27-after-applying-src-8.md
- specs/src/SRC-10-owner-answers-2026-10-27-after-review-round-2.md
- specs/src/SRC-11-owner-answers-2026-10-27-after-review-round-3.md
- specs/src/SRC-13-owner-answers-2026-10-27-final-round.md
- ⚠ Codex khai đã đọc 1 tệp ngoài repo; đường dẫn không ghi ở đây, xem đầu ra thô `/Users/honda/.skyline-guard/reports/mailalias/2026-12-24-codex-DSN-1-0.11.0.raw.log`.

## Phát hiện

| Mục | Vị trí | Loại | Phát hiện | Tình huống bác bỏ | Câu hỏi / cách giải quyết |
| --- | --- | --- | --- | --- | --- |
| RZ-54 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:261` | 3 | RZ-54 yêu cầu khóa dòng bản soạn để chống gửi trùng, nhưng DM-31 dòng 86 nói rõ bản soạn không có bảng riêng. SPEC-3/R-10 dòng 103 và SRC-10 dòng 36, 53 yêu cầu gửi đúng một lần. | Hai request Send cùng idempotencyKey cho thư không có đính kèm chạy đồng thời. inference: Không có dòng bản soạn để khóa nên cả hai có thể gửi thư. SPEC-3/AC-21 dòng 300 thử bấm hai lần nhưng chưa kiểm hai request đồng thời trước khi có kết quả gửi. | Chủ dự án chọn lưu bản ghi gửi có khóa duy nhất theo alias và idempotencyKey hay cơ chế nào khác để tuần tự hóa cả thư không có đính kèm? |
| RZ-17 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:224` | 3 | Điều kiện thu hồi và COUNT(admin) = 1 trả 409 trước khi kiểm thao tác không đổi gì, trái API-10 dòng 120 và SPEC-1/R-17 dòng 106, 125–131. SRC-9 dòng 26–27 xác nhận thu hồi của người không phải admin là thao tác không đổi gì. | A là admin duy nhất, D là alias có hub. A thu hồi vai trò admin của D. RZ-17 trả 409 dù D không phải admin. SPEC-1/AC-85 dòng 279 chỉ thử khi có ba admin. | Có phải chỉ áp dụng điều kiện admin cuối cùng khi chính tài khoản đích đang là admin, còn D phải nhận 200 changed:false và giữ phiên? |
| RZ-17 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:224` | 2 | RZ-17 khóa dòng đích trước rồi khóa mọi dòng admin nhưng không quy định cách xử lý khi hai giao dịch giữ hai dòng đích khác nhau. SPEC-1/AC-34 dòng 228 yêu cầu đúng một lần thu hồi thành công và lần kia bị từ chối. | A thu hồi B và B thu hồi A đồng thời. inference: Giao dịch thứ nhất giữ B, giao dịch thứ hai giữ A, mỗi giao dịch chờ dòng còn lại. Một giao dịch có thể bị hủy do deadlock mà API-10 dòng 120 không quy định cách chuyển lỗi này thành kết quả nghiệp vụ. AC-34 có thử đúng tình huống này. | Có thống nhất khóa tập admin theo cùng thứ tự trước khi khóa đích và kiểm lại điều kiện thu hồi, hoặc quy định thử lại giao dịch bị deadlock không? |
| RZ-12 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:219` | 3 | RZ-12 quy định dùng $t đọc sau khi lấy khóa cho mọi mốc nhưng lại đặt locked_until = now() + lock_duration. SPEC-1/R-12 dòng 101 yêu cầu khóa ít nhất 15 phút kể từ lần thất bại đạt ngưỡng. | inference: Giao dịch bắt đầu lúc 10:00:00, chờ khóa 30 giây rồi ghi lần sai thứ năm lúc 10:00:30. Với now() của PostgreSQL, khóa hết lúc 10:15:00, sớm 30 giây. SPEC-1/AC-67 dòng 261 thử biên cửa sổ đếm, AC-68 dòng 262 thử lần thứ sáu, chưa thử thời gian chờ khóa. | Có dùng $t + lock_duration cho cả khóa tài khoản và khóa nguồn để thời hạn luôn tính từ lần thất bại thực tế không? |
| RZ-107 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:314` | 3 | RZ-107 cho phép bỏ qua thư trả 404 nhưng không quy định bù dòng hoặc tính lại hội thoại. SPEC-3/R-07 dòng 100 yêu cầu mọi trang trừ trang cuối có đúng 20 hội thoại. SRC-165 dòng 17–22 không quyết định cách xử lý 404. | Trang đầu chọn 20 trong 25 hội thoại, thư duy nhất của một hội thoại trả 404 khi lấy metadata. inference: Bỏ qua thư có thể khiến trang đầu chỉ còn 19 dòng hoặc để lại dòng thiếu dữ liệu. SPEC-3/AC-14 dòng 293 và AC-165–167 dòng 437–439 không thử 404 giữa lúc dựng trang. | Khi 404 làm hội thoại mất thư cuối cùng, có phải loại hội thoại, lấy bù từ chỉ mục và cập nhật cursor để vẫn đủ 20 dòng không? |
| RZ-51 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:258` | 2 | Điều kiện newSince dùng internalDate > listed_at chưa bao phủ thư đã được hub nhận trước lúc tải trang đầu nhưng được lập chỉ mục sau đó. SPEC-3/R-07 dòng 100 và SRC-8 dòng 50, 80 yêu cầu Load more không trùng, không sót. | inference: H21 đang dưới cursor. Hub nhận thư mới của H21 lúc 09:59:59, trang đầu tải lúc 10:00:00, chỉ mục cập nhật lúc 10:00:01. H21 chuyển lên trên cursor nhưng internalDate nhỏ hơn listed_at nên không thuộc newSince. SPEC-3/AC-91 dòng 367 chỉ thử 45 hội thoại tĩnh. | Có dùng mốc thay đổi của chỉ mục hoặc cơ chế snapshot để thu nhận cả hội thoại được đồng bộ muộn và hội thoại có internalDate bằng listed_at không? |
| RZ-107 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:314` | 5 | RZ-107 gom lỗi nhiều thư và nhiều lô vào một lượt thử lại nhưng không xác định Retry-After nào chi phối khi các phản hồi khác nhau. SRC-165 dòng 22 xác nhận owner chưa quyết định Retry-After. DEC-24 dòng 343 chỉ nêu dùng giá trị dài hơn. | Lô thứ nhất trả Retry-After 1 giây, lô thứ hai trả 4 giây. inference: Chọn giá trị nhỏ nhất dẫn tới thử lại sớm đối với lô thứ hai, chọn lớn nhất dẫn tới 503 ngay cho toàn trang. SPEC-3/AC-165–167 dòng 437–439 không phân biệt hai kết quả. | Khi nhiều phản hồi có Retry-After khác nhau, có lấy thời điểm được thử lại muộn nhất của toàn bộ thư lỗi và trả 503 nếu vượt ngân sách chờ còn lại không? |
| RZ-107 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:314` | 6 | SPEC-3/R-38 dòng 131 áp dụng mọi view, trang đầu và Load more, nhưng AC-165–167 dòng 437–439 đều chỉ thử trang đầu Inbox. Chưa có AC chứng minh việc chia lô tối đa 25 thư và thu hẹp tập lỗi sau mỗi lượt theo SRC-165 dòng 18, 20. | Load more của Sent cần 26 thư, hai lô ban đầu đều có lỗi 429. Lượt thử lại thứ nhất thành công một thư và còn một thư lỗi. inference: Triển khai gửi lại cả hai thư ở lượt thứ hai hoặc chỉ xử lý lỗi lô cuối vẫn có thể qua bộ AC hiện tại. | Có bổ sung ca 25 và 26 thư, lỗi ở nhiều lô, một phần phục hồi sau lượt đầu, cùng một ca Load more ngoài Inbox để kiểm đúng tập thư của từng lượt không? |
| API-60 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:159` | 8 | API-60 và RZ-107 dòng 314 quy định 503 khi tải danh sách thất bại nhưng chưa chốt trạng thái danh sách đã hiển thị khi Load more thất bại. SPEC-3/R-38 dòng 131 và F-01 dòng 204 yêu cầu lỗi kèm Try again, không hiện danh sách rỗng hoặc thiếu. | Alias đang xem 20 hội thoại, Load more bị 429 hết lượt khi đang lấy cả trang tiếp và newSince. inference: Client có thể xóa 20 dòng cũ, ghép một phần trang mới hoặc tiến cursor trước khi người dùng thử lại. SPEC-3/AC-166 dòng 438 chỉ thử trang đầu. | Khi Load more lỗi, có giữ nguyên các dòng cũ và cursor, hiện Try again tại vị trí tải thêm và chỉ ghép trang cùng newSince sau khi toàn bộ thành công không? |
| RZ-74 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:281` | 5 | RZ-74 cho phép lần tải phải thử lại vượt 1,5 giây theo SPEC-3/R-38 dòng 131, nhưng chưa xác định cách tính các mẫu đó trong p95 của SPEC-3/N-01 dòng 445 và AC-118 dòng 394. SRC-165 dòng 18 chỉ xác nhận trang gặp 429 có thể chậm thêm. | Trong 500 lượt đo, 30 lượt gặp 429 và mất 3 giây, 470 lượt còn lại mất 1 giây. inference: Tính chung thì p95 vượt ngưỡng, loại các lượt thử lại thì đạt. AC-118 không quy định phân nhóm mẫu. | Owner muốn tính p95 trên toàn bộ 500 lượt hay trên các lượt không phải thử lại và báo riêng tỷ lệ cùng độ trễ của các lượt gặp 429? |

## Ba điểm hàng đầu

- 1. RZ-54 dòng 261 yêu cầu khóa một dòng bản soạn mà DM-31 xác nhận không tồn tại, ảnh hưởng trực tiếp cam kết gửi đúng một lần.
- 2. RZ-17 dòng 224 trả sai kết quả khi admin duy nhất thu hồi quyền của alias vốn không phải admin, đồng thời thiếu xử lý tranh chấp khi hai admin thu hồi nhau.
- 3. RZ-51 dòng 258 có thể bỏ sót hội thoại được lập chỉ mục muộn trong Load more dù SPEC-3/R-07 yêu cầu không sót.

## Chưa kiểm

- Không có công cụ graph codebase-memory trong phiên này. Đã dùng nội dung tệp trực tiếp để đối chiếu.
- Đã đọc dữ liệu các tệp được liệt kê, nhưng chưa hoàn tất đối chiếu thủ công từng dòng của toàn bộ 107 RZ, mọi transition, từng ô quyền và toàn bộ AC với nguồn gốc. Các phát hiện trên không phải xác nhận rằng những mục còn lại đều đạt.
- Không chạy ứng dụng, kiểm thử đồng thời hoặc đo staging. Các tình huống suy ra từ thiết kế được đánh dấu inference.

## Bị loại

0 finding thiếu path:line hợp lệ. Đầu ra thô: `/Users/honda/.skyline-guard/reports/mailalias/2026-12-24-codex-DSN-1-0.11.0.raw.log`
