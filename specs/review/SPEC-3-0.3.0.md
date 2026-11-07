---
review_of: SPEC-3
version: 0.3.0
reviewed_hash: sha256:2189996f66628fbf997bedc8
---

# Review SPEC-3 0.3.0 (R-27, R-32, F-04, F-11, AC-55, AC-128, AC-139, AC-140, AC-143; SRC-65..69)

- Reviewer: subagent Claude mới, chỉ đọc, bốn lượt (2026-11-07), chung với SPEC-2 0.4.0 và DSN-1 0.4.0
- Tệp đã đọc: SPEC-3, SPEC-2, DSN-1 (revision), SRC-1, SRC-10, SRC-11, SRC-13, SRC-65..69, reference/spec-logic.md

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Giải quyết |
|---|---|---|---|---|
| R-27 | 3 Contradiction | Đường chuyển địa chỉ riêng lệch SPEC-2/R-18 | Hai quy tắc dừng | Bỏ, trỏ SPEC-2/R-18 (SRC-67#L20) |
| R-27 / AC-55 | 3 / 6 | Ba số đếm mâu thuẫn AC-55; thư lưu trữ không trong tổng | 100 = 97 + 0? | Tổng gồm đã chép, bỏ qua, lỗi, draft, thư lưu trữ (SRC-65#L29, #L31); AC-55 viết lại |
| R-32 thứ tự | 3 Contradiction | Tài khoản cũ đã xóa thì không chép trước được | AC-128 không làm được | Owner: gỡ alias, tạo lan@, rồi chép (SRC-66#L23) |
| R-32 thư trùng | 2 Missing path | Bỏ qua thư trùng ở .old làm mất trạng thái | Thư đã xóa vẫn ở Inbox | Owner: cập nhật bản gốc (SRC-66#L19); AC-140 |
| R-32 sao | 1 / 4 | Nguồn sao | — | Owner: STARRED trên hub (SRC-65#L23) |
| R-32 thư đã xóa hẳn | 2 Missing path | Bản gốc ở .old sống lại | Purged rồi hiện lại ở Inbox | Owner: chuyển vào Trash (SRC-69#L27); AC-143 |
| R-32 file, lịch | 1 | SRC-1#L356 | — | Owner: sau MVP (SRC-69#L23) |
| AC-56, AC-82, AC-83, AC-126 | 6 Weak AC | Covers R-27 trong khi hành vi nay ở SPEC-2/R-18 | — | Giữ (không trích chéo được, R07); AC tương đương ở SPEC-2 AC-166, AC-167 |

## Ba điểm hàng đầu
1. Một đường chuyển địa chỉ: đã giải quyết.
2. Trở lại hộp thư thật khi tài khoản cũ còn hay đã xóa: đã giải quyết.
3. Số đếm và AC-55: đã giải quyết.
