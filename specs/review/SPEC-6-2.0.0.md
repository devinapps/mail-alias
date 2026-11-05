---
review_of: SPEC-6
version: 2.0.0
reviewed_hash: sha256:4574aa4344859a4090da9d1b
---

# Review SPEC-6 2.0.0 (revision major: đặt lại mật khẩu dạng popup, bỏ nút Chi tiết, bấm địa chỉ)

- Reviewer: subagent Claude mới, chỉ đọc (không có lịch sử hội thoại)
- Ngày: 2026-11-05
- Tệp đã đọc: specs/spec/SPEC-6-giao-dien-quan-tri.rev.md, specs/spec/SPEC-6-giao-dien-quan-tri.md (diff 1.1.0 → 2.0.0), specs/src/SRC-36, SRC-37, SRC-25; SPEC-1 (R-04, R-14, P-04, F-03, AC-26..AC-29, AC-58, AC-80); DSN-1 (API-08, RZ-04, RZ-14); reference/spec-logic.md

## Phát hiện lượt 1

| Mục | path:line | Loại | Phát hiện | Tình huống bác bỏ | Cách giải quyết |
|---|---|---|---|---|---|
| AC-51 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:217 | 3 Contradiction | "abc" vi phạm bốn luật của SPEC-1/R-04, không phải hai | Giao diện đúng hiện bốn dòng mà AC đánh trượt | Đổi sang "temp1234" (thiếu chữ hoa và ký tự đặc biệt): đúng hai dòng |
| R-11 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:103 | 2 Missing path | Lỗi ngoài chính sách (404, 403, mạng, 5xx, 401) không có chữ hay AC | Admin khác xóa tài khoản khi popup đang mở | R-11 thêm một dòng chung "Không đặt lại được mật khẩu. Hãy thử lại." (ASM-08) và 401 về trang đăng nhập; AC-51 thêm ca 404 |
| R-11 / F-05 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:103 | 2 Missing path | Ô rỗng bấm Đặt lại chưa nêu | Hai cách hiện thực khác nhau đều qua | R-11: ô trống thì khóa nút theo khuôn R-10 (ASM-08); AC-49 kiểm |
| R-11 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:103 | 4 Hidden decision | Ô che ký tự hay không chưa nêu | Bản hiện rõ mật khẩu vẫn qua | R-11: che ký tự như ô Mật khẩu của form tạo alias (R-04, ASM-08) |
| R-11 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:103 | 2 Missing path | Mở lại popup còn mật khẩu cũ | Mật khẩu tạm đọng lại sang tài khoản khác | R-11: mỗi lần mở ô trống; thêm AC-56 |
| R-11 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:103 | 1 Unsupported (nhẹ) | Popup nêu địa chỉ không có ở SRC-37#L18 | Không áp dụng | Ghi vào ASM-08 (khuôn hộp thoại xóa, R-04) |
| ASM-08 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:241 | 1 Unsupported (nhẹ) | "Mật khẩu tạm" đã có nguyên văn ở SRC-37#L18 | Không áp dụng | Bỏ khỏi ASM-08; giữ "Đang đặt lại…" và chữ lỗi chung |
| R-03 / AC-48 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:214 | 2 Missing path | Dòng admin khác, dòng đã tắt chưa có AC | Ẩn nút sai dòng vẫn qua | AC-48 thêm admin khác và alias đã tắt (SPEC-1/R-14 cho phép tài khoản bị tắt) |
| R-07 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:99 | 3 Contradiction (nhẹ) | R-07 giữ chữ nút nhưng bỏ "Chi tiết" | Đọc R-07 thì phải giữ nút | R-07 thêm ngoại lệ (SRC-36#L17) |
| Scope | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:26 | 5 Ambiguity (nhẹ) | P-03 có phải quyền mới | Không áp dụng | Không đổi: P-03 ghi rõ "hành vi theo SPEC-1/R-14 và SPEC-1/P-04" |
| AC-54 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:220 | 6 Weak AC (nhẹ) | Chỉ thử Enter; liên kết hay nút chưa rõ | span có tabindex không xử lý Space | AC-54 thêm Space và đòi trình đọc màn hình đọc là nút |
| AC-50 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:216 | 8 Missing screen state (nhẹ) | Địa chỉ dài ở 375; danh sách có tải lại không | Dòng xác nhận tràn | AC-49 thêm địa chỉ 80 ký tự ở 375; R-11 nêu danh sách không tải lại |

AC-55, AC-52, AC-53 được reviewer đánh giá là ổn.

## Ba điểm hàng đầu

1. AC-51 mâu thuẫn SPEC-1/R-04 (đã sửa).
2. R-11 thiếu đường lỗi ngoài chính sách mật khẩu (đã sửa, chữ ở ASM-08).
3. Ô "Mật khẩu tạm": che ký tự, trống khi mở lại, ô rỗng (đã sửa, AC-49 và AC-56).

Số phát hiện làm artifact đổi: 11 trên 12.

## Lượt 2: reviewer Claude mới kiểm lại R-03, R-07, R-11, AC-48, AC-49, AC-51, AC-54, AC-56, ASM-08

Không có phát hiện chặn; mọi cách giải quyết lượt 1 được xác nhận. Bốn điểm nhẹ, đều đã sửa:

| Mục | path:line | Loại | Phát hiện | Cách giải quyết |
|---|---|---|---|---|
| R-11 / ASM-08 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:103 | 5 Ambiguity | "Khóa như R-10" có thể hiểu là cắt dấu cách, trái SPEC-1/R-04 | R-11: chỉ khóa khi ô rỗng hoàn toàn, gửi nguyên văn không cắt dấu cách |
| R-11 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:103 | 1 Unsupported | "Danh sách không tải lại" không có nguồn | Đưa vào ASM-08 |
| R-03 / AC-54 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:95 | 4 Hidden decision | Nút hay liên kết chưa chọn | R-03 và ASM-08 nêu địa chỉ là nút (Enter và Space) |
| AC-54 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:220 | 6 Weak AC | Ý "là nút" nằm ở cột hành động | Chuyển sang cột kết quả |
