---
review_of: SPEC-3
version: 1.1.0
reviewed_hash: sha256:cbb99941aa16db3c6e38bcdf
---

# Review SPEC-3 1.1.0 (thử lại khi Gmail giới hạn tần suất)

- Reviewer: subagent Claude mới, chỉ đọc
- Ngày: 2026-12-24
- Báo cáo Codex cùng ngày: `specs/review/SPEC-3-1.1.0.md` (47 phát hiện). Tệp này ghi cách giải quyết của cả hai.
- Cả hai lượt review đọc nguồn khi nó còn mang số SRC-165. Nguồn đó nay là SRC-167, vì nhánh change/domain-email-inapps-net đã dùng SRC-165; nội dung không đổi.

## Tệp đã đọc

SPEC-3 rev, DSN-1 rev và bản đã duyệt của chúng, SPEC-4, SPEC-5, SRC-167, SRC-17, SRC-86, mã `thread-metadata.service.ts`, `search.service.ts`, `google-errors.ts`.

## Phát hiện

| # | Mục | Vị trí | Loại | Phát hiện | Tình huống bác bỏ | Cách giải quyết |
| --- | --- | --- | --- | --- | --- | --- |
| S-1 | R-38 | `specs/spec/SPEC-3-mail.rev.md:131` | 3 | Buộc hiện lỗi khi hết lượt, trái SPEC-5/R-19 (tự làm mới lỗi thì giữ danh sách cũ, im lặng) | Tới mốc 5 phút, Gmail từ chối cả ba lượt | Đã sửa R-38: làm mới theo SPEC-5/R-19 |
| S-2 | R-38, N-01 | `specs/spec/SPEC-3-mail.rev.md:131` | 3, 5 | Không rõ lần tải có thử lại có nằm trong mẫu p95; revision_reason nêu R-30 dù R-30 không đổi | 30 trong 500 lần đo phải thử lại, p95 vượt 1,5 giây | Đã sửa: vẫn nằm trong mẫu, mốc N-01 không đổi; bỏ R-30 khỏi revision_reason |
| S-3 | R-38 | `specs/spec/SPEC-3-mail.rev.md:131` | 3 | SPEC-4/N-08 không có ngoại lệ tương ứng | Load test 180 alias gây 429 | Không đổi: SPEC-4/N-08 giữ nguyên, R-38 không miễn mốc đó |
| S-4 | AC-167 | `specs/spec/SPEC-3-mail.rev.md:439` | 4, 1 | "500 thì không thử lại" không có trong R-38, owner chưa trả lời riêng về 5xx | Gmail trả 503 cho một thư rồi hết ngay | R-38 nay nói rõ lỗi khác giữ như F-01 bước 5, là hành vi đã duyệt ở 1.0.0; nêu với owner khi đưa lệnh duyệt |
| S-5 | R-38 | `specs/spec/SPEC-3-mail.rev.md:131` | 2 | Chỉ nói "một phần thư" | Cả lệnh batch bị 429 | Đã sửa: một phần hay toàn bộ |
| S-6 | R-38 | `specs/spec/SPEC-3-mail.rev.md:131` | 2 | Không nói khi lỗi trộn | Hai thư 429 và một thư 500 | Đã sửa R-38 và AC-167: báo lỗi ngay |
| S-7 | R-38 | `specs/spec/SPEC-3-mail.rev.md:131` | 5 | "Danh sách thiếu" có thể hiểu là phải bỏ các dòng đã tải khi Load more lỗi | Đã có 20 dòng, Load more hết lượt | Đã sửa: giữ các dòng đã hiện theo SPEC-5/R-02 |
| S-8 | AC-165 tới AC-167 | `specs/spec/SPEC-3-mail.rev.md:437` | 6 | Chỉ thử trang đầu Inbox | Bản hiện thực chỉ thử lại ở trang đầu | Đã thêm AC-168 (Load more của Sent, 26 thư, tập hỏi lại thu hẹp) |
| S-9 | R-38 | `specs/spec/SPEC-3-mail.rev.md:131` | 5 | 3 giây là thời gian chờ hay toàn bộ phần chậm thêm | Chờ 3 giây cộng thời gian gọi lại | Đã sửa: chỉ tính thời gian chờ, theo chữ "chờ tổng cộng" của SRC-167#L18 |
| S-10 | R-38 | `specs/spec/SPEC-3-mail.rev.md:131` | 5 | Không rõ tìm thư trong hay ngoài phạm vi | Tìm thư gặp 429 | Đã sửa: tìm thư và màn hình hội thoại ngoài phạm vi |

## Kiểm lại sau khi sửa

Subagent Claude thứ hai, chỉ đọc, chỉ soát các mục đã đổi. Số học của các AC đúng, không mâu thuẫn SPEC-5. Phát hiện và cách giải quyết (các sửa đổi này do phiên soạn thực hiện, chưa có lượt review thứ ba):

- R-38 và RZ-107 lệch nhau khi Gmail yêu cầu chờ quá 3 giây (chặn duyệt): đã thêm vế này vào R-38, thêm AC-170, AC-165 ghi rõ không kèm thời gian chờ yêu cầu.
- R-38 nói mọi lỗi khác báo ngay, trong khi thư 404 được bỏ qua (chặn duyệt): đã đổi thành "lỗi tạm thời khác", đúng chữ F-01 bước 5.
- Vế "toàn bộ" chưa có AC: đã thêm AC-169.
- AC-167 thiếu "ở lần hỏi đầu", AC-168 thiếu điều kiện không có thư mới: đã sửa.
- Cách tính p95 và việc 3 giây không gồm thời gian Gmail trả lời vượt nguồn: đã liệt vào DSN-1/DEC-24 là phần owner chưa trả lời riêng.
- RZ-107 mơ hồ với 429 kèm `quotaExceeded`: đã ghi rõ là 403.

## Ba điểm hàng đầu

S-1, S-2 cùng S-3, S-4.

## Cách giải quyết các phát hiện của Codex

- Mười dòng đầu của bảng Codex (R-38, F-01, N-01, AC-165, AC-167): đã sửa trong R-38 và AC-165 tới AC-168 như bảng trên. Cỡ lô 25 và mã 503 đã ghi trong R-38; AC-165 và AC-168 kiểm cỡ lô, AC-166 kiểm 503.
- Phạm vi năm view và Load more: danh sách hội thoại của năm view là một chức năng (F-01), nên giữ; nêu với owner khi đưa lệnh duyệt.
- 37 dòng còn lại (từ R-27 trở xuống) nói về các mục không đổi từ bản 1.0.0 đã duyệt. Không sửa trong revision này, chưa kiểm chứng, báo owner thành việc riêng. Đáng xem trước: AC-82, R-01, R-27.
