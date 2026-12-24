---
review_of: DSN-1
version: 0.11.0
reviewed_hash: sha256:2fea9a5a1de9764bff88c168
---

# Review DSN-1 0.11.0 (thử lại khi Gmail giới hạn tần suất)

- Reviewer: subagent Claude mới, chỉ đọc
- Ngày: 2026-12-24
- Báo cáo Codex cùng ngày: `specs/review/DSN-1-0.11.0.md` (10 phát hiện). Tệp này ghi cách giải quyết của cả hai.
- Cả hai lượt review đọc nguồn khi nó còn mang số SRC-165; nguồn đó nay là SRC-167, nội dung không đổi.

## Tệp đã đọc

DSN-1 rev, SPEC-3 rev và bản đã duyệt của chúng, SPEC-4, SPEC-5, SRC-167, SRC-17, mã `thread-metadata.service.ts`, `google-errors.ts`.

## Phát hiện

| # | Mục | Vị trí | Loại | Phát hiện | Tình huống bác bỏ | Cách giải quyết |
| --- | --- | --- | --- | --- | --- | --- |
| D-1 | RZ-107, DEC-24 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:314` | 4 | Không nêu hệ quả của Retry-After dài | Retry-After 5 giây: không thử lại lần nào | Đã ghi hệ quả vào RZ-107; nêu với owner khi đưa lệnh duyệt |
| D-2 | RZ-107 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:314` | 5 | Nhiều Retry-After khác nhau thì chọn giá trị nào | Thư a 1 giây, thư b 3 giây | Đã sửa: lấy giá trị lớn nhất trong lượt |
| D-3 | DEC-18 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:342` | 1 | Cột nguồn chỉ có SRC-17, vốn nói một lệnh batch | Đối chiếu nguồn | Đã thêm SRC-167#L18, SRC-167#L20 |
| D-4 | RZ-74 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:281` | 2 | Lô gọi lần lượt làm chậm trang trên 25 thư kể cả khi không có 429 | Trang 60 thư: ba lượt gọi nối tiếp | RZ-74 đã nêu mỗi lô thêm là một lượt gọi trong ngân sách; mức chậm chưa đo |
| D-5 | RZ-107 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:314` | 2 | Không giới hạn số lô khi có `newSince[]` | 360 thư thành 15 lô | Đã ghi rõ: không có trần riêng, chỉ trần 100 hội thoại của `newSince[]` |
| D-6 | RZ-107 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:314` | 2 | Không có độ lệch ngẫu nhiên | Hai alias cùng hub thử lại cùng lúc | Chấp nhận, đã ghi lý do trong RZ-107 |
| D-7 | RZ-107 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:314` | 5 | `quotaExceeded`, `dailyLimitExceeded` không nêu | 403 `quotaExceeded` | Đã ghi cố ý loại hai reason này |
| D-8 | RZ-74 | `specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:281` | 2 | Mở hội thoại chưa chia lô và chưa thử lại | 60 thư thu gọn gặp 429 | Ngoài phạm vi SRC-167; SPEC-3/R-38 ghi rõ, báo owner thành việc riêng |

## Ba điểm hàng đầu

D-1, D-4, D-3.

## Cách giải quyết các phát hiện của Codex

- RZ-107 (Retry-After), RZ-74 (mẫu p95): đã sửa như D-2 và SPEC-3/R-38.
- RZ-107 (AC cho nhiều lô và Load more): đã thêm SPEC-3/AC-168.
- API-60 (Load more lỗi): SPEC-3/R-38 trỏ SPEC-5/R-02 và SPEC-5/R-19, DSN không lặp lại.
- RZ-107 (404 làm trang thiếu dòng): hành vi thư mồ côi có từ trước, revision này không đổi.
- RZ-54, RZ-17 (hai dòng), RZ-12, RZ-51 (`newSince` với thư lập chỉ mục muộn): các phần không đổi từ 0.10.0 đã duyệt. Không sửa trong revision này, chưa kiểm chứng, báo owner thành việc riêng.
