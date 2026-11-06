---
review_of: SPEC-5
version: 1.0.0
reviewed_hash: sha256:3b9a009485003f881374cef7
---

# Review SPEC-5 1.0.0 (revision major: menu tài khoản ở thanh phiên)

- Reviewer: subagent Claude mới, chỉ đọc (không có lịch sử hội thoại)
- Ngày: 2026-11-05
- Tệp đã đọc: specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md, bản duyệt 0.8.0, specs/src/SRC-53, SRC-50, SRC-29, SRC-39; SPEC-1 (R-14, AC-27, AC-60); SPEC-7 (F-03, AC-06, AC-12); reference/spec-logic.md

## Phát hiện lượt 1

| Mục | path:line | Loại | Phát hiện | Cách giải quyết |
|---|---|---|---|---|
| T-06 | specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:37 | 3 Contradiction (chặn) | Glossary vẫn mô tả liên kết và nút trực tiếp trên thanh | T-06 nay mô tả logo và nút menu tài khoản, trích SRC-53 |
| R-09 / SPEC-1 R-14 | specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:83 | 2 Missing path (chặn) | Phiên phải đổi mật khẩu chưa có AC với menu | R-09 nêu thanh và menu vẫn có, các trang khác về /change-password (theo SPEC-1/R-14 và hành vi hiện có); thêm AC-47 |
| R-09 | specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:83 | 4 Hidden decision | Mã màu không trích nguồn token | Trích SRC-39#L42 (danger) và SRC-39#L44 (border) |
| R-09 / AC-46 | specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:178 | 5 Ambiguity | "Dùng được bằng bàn phím" chưa định nghĩa | R-09 nêu Tab tới nút, Enter mở, Tab tới mục, Enter chọn; AC-46 thử chọn "Đăng xuất" bằng bàn phím |
| AC-45 | specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:177 | 6 Weak AC | Chưa kiểm menu đóng sau "Lịch sử bảo mật" | AC-45 thêm "menu đóng" |
| AC-23 | specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:155 | 2 Missing path | Bỏ mất "Đăng xuất bị khóa khi chờ" của 0.8.0 | R-09 và AC-23 giữ khóa trong lúc chờ |
| AC-21 | specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:153 | 6 Weak AC | Tên 80 ký tự chỉ thử ở 375 | AC-21 thử 375 rồi 1280, "▾" trong thanh |
| AC-22 | specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:154 | 6 Weak AC | Menu admin chỉ kiểm "có" ba mục | AC-22 kiểm thứ tự, màu, đích như AC-45 |
| R-09 | specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:83 | 2 Missing path | Mục ứng với trang hiện tại | Mở, không chặn: chọn lại mục điều hướng tới cùng trang |
| SPEC-7 F-03 | specs/spec/SPEC-7-giao-dien-dang-nhap-va-tai-khoan-ca-nhan.md:101 | 3 Contradiction (nhẹ) | F-03 ghi bấm "Lịch sử bảo mật" ở thanh phiên | Mở, ngoài phạm vi revision này; sửa SPEC-7 F-03 ở revision sau |

## Ba điểm hàng đầu

1. T-06 mâu thuẫn R-09 (đã sửa).
2. Phiên phải đổi mật khẩu chưa có AC (đã thêm AC-47).
3. Bàn phím chưa định nghĩa (đã định nghĩa, AC-46 thử chọn mục).

Số phát hiện làm artifact đổi: 8 trên 10.

## Lượt 2: reviewer Claude mới kiểm lại T-06, R-09, AC-20..AC-23, AC-45..AC-47

| Mục | path:line | Loại | Phát hiện | Cách giải quyết |
|---|---|---|---|---|
| R-09 / AC-47 | specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:83 | 4 Hidden decision (chặn) | "Các trang khác (kể cả đích của logo) đưa về /change-password" chỉ dựa vào mã | Bỏ câu đó; R-09 chỉ nêu thanh và menu vẫn có để xem lịch sử bảo mật và đăng xuất (SPEC-1/R-14, AC-60); AC-47 bỏ bước bấm logo |
| AC-46 | specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:178 | 4 Hidden decision | "Tiêu điểm về nút menu sau Esc" không có trong R-09 | Bỏ khỏi AC-46 |
| R-09 / AC-46 | specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md:83 | 4 Hidden decision (không chặn, inference) | Tab và Enter thay vì phím mũi tên là cách Claude định nghĩa "dùng được bằng bàn phím" (SRC-53#L19) | Giữ; owner xác nhận khi duyệt |
