---
review_of: SPEC-3
version: 1.0.0
reviewed_hash: sha256:03b9d50cac87d667ecf17844
---

# Review SPEC-3 1.0.0 (revision major: R-21 ưu tiên HTML đã làm sạch)

- Reviewer: subagent Claude mới, chỉ đọc (không có lịch sử hội thoại); review cùng bộ với DSN-1 1.0.0
- Ngày: 2026-11-05
- Tệp đã đọc: specs/spec/SPEC-3-mail.rev.md, specs/spec/SPEC-3-mail.md (diff 0.2.1 → 1.0.0), specs/design/DSN-1 (rev và bản duyệt), specs/src/SRC-44, SRC-1#L141, SRC-8#L59, SRC-8#L80; reference/spec-logic.md

## Phát hiện lượt 1

| Mục | path:line | Loại | Phát hiện | Tình huống bác bỏ | Cách giải quyết |
|---|---|---|---|---|---|
| R-21 | specs/spec/SPEC-3-mail.rev.md:113 | 1 Unsupported / 3 Contradiction | R-21 trích SRC-1#L141, dòng nói văn bản thuần trước HTML | Truy nguồn thấy rule ngược nguồn | Giữ SRC-1#L141 chỉ cho phần "không hiện đính kèm hay HTML thô"; ghi rõ phần thứ tự được SRC-44#L25 thay |
| R-21 | specs/spec/SPEC-3-mail.rev.md:113 | 4 Hidden decision | "HTML rỗng tính là không có" không có nguồn | AC-138 khẳng định điều không nguồn nào nói | Hỏi owner; owner chọn "Vẫn hiện HTML" (SRC-45#L18): bỏ quy ước HTML rỗng, bỏ AC-138 |
| R-21 / DSN-1 RZ-65 | specs/spec/SPEC-3-mail.rev.md:159 | 2 Missing path | Xét rỗng trước hay sau làm sạch | HTML chỉ có ảnh hay script thì hiện trắng | Theo SRC-45#L18: dùng HTML kể cả khi làm sạch xong không còn chữ; thêm AC-141 |
| AC-139 | specs/spec/SPEC-3-mail.rev.md:406 | 8 Missing screen state | Chỗ ảnh bị gỡ hiện gì | Thư toàn ảnh | Owner chọn "Hiện chữ alt của ảnh" (SRC-45#L20): R-22 và AC-139 nêu chữ alt |
| R-21 | specs/spec/SPEC-3-mail.rev.md:113 | 4 Hidden decision | Nhiều phần HTML | Phần sau bị bỏ không AC | Owner chọn phần đầu tiên (SRC-45#L22); thêm AC-140 |
| AC-111 | specs/spec/SPEC-3-mail.rev.md:379 | 6 Weak AC | Nay thừa | Không áp dụng | Giữ làm regression |
| R-21 dòng N/N | specs/spec/SPEC-3-mail.rev.md:162 | 2 Missing path | Cả hai rỗng ra snippet chưa có AC riêng | Hiện trắng vẫn đạt | AC-47 (thư chỉ có đính kèm) phủ dòng N/N; HTML rỗng nay tính là có HTML theo SRC-45#L18 |
| R-23 | specs/spec/SPEC-3-mail.rev.md:115 | 6 Weak AC (inference) | Tự tạo link chỉ chạy ở nhánh dự phòng | Không có | Không đổi |

## Ba điểm hàng đầu

1. Thời điểm xét rỗng so với làm sạch (đã chốt theo SRC-45#L18).
2. R-21 trích SRC-1#L141 nói ngược (đã ghi rõ phần được thay).
3. "HTML rỗng tính là không có" không nguồn (đã bỏ).

Số phát hiện làm artifact đổi: 6 trên 8.

## Lượt 2: reviewer Claude mới kiểm lại R-21, bảng R-21, R-22, AC-47, AC-137, AC-139..AC-141, RZ-65, RZ-66

Các cách giải quyết lượt 1 được xác nhận. Phát hiện lượt 2:

| # | Mục | path:line | Loại | Phát hiện | Cách giải quyết |
|---|---|---|---|---|---|
| 1 | R-21, AC-140, RZ-65 | specs/spec/SPEC-3-mail.rev.md:113 | 3 Contradiction (chặn) | Mô tả lựa chọn ở SRC-45#L22 nói "phần HTML đầu tiên có nội dung", R-21 nói "phần đầu tiên" | Hỏi owner; owner chọn "Phần đầu còn chữ" (SRC-45#L25): R-21, RZ-65 lấy phần HTML đầu tiên còn chữ, không phần nào còn chữ thì phần đầu tiên dù trắng; thêm AC-142 |
| 2 | Bảng R-21 | specs/spec/SPEC-3-mail.rev.md:159 | 2 Missing path | Điều kiện không loại phần đính kèm | Hai cột điều kiện thêm "không phải đính kèm"; AC-142 thử tệp .html đính kèm |
| 3 | RZ-65 | specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:262 | 3 Contradiction nhẹ | Văn bản thuần lấy phần đầu có chữ, SPEC chưa nói | R-21 nêu "phần văn bản thuần đầu tiên có chữ" (SRC-45#L24, SRC-45#L25) |
| 4 | Báo cáo | AC-139 | 7 Trace | Số dòng sai | Sửa :407 thành :406 |
