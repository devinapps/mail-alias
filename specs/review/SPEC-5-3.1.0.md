---
review_of: SPEC-5
version: 3.1.0
reviewed_hash: sha256:a4e630c1dadbb314f6f85e6c
---

# Review SPEC-5 3.1.0 (mục "Chữ ký" trong menu tài khoản)

- Reviewer: subagent Claude mới, chỉ đọc
- Ngày: 2026-11-30

## Tệp đã đọc

- specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md và bản 3.0.0
- specs/src/SRC-144, SRC-146

## Phát hiện

| Mục | Vị trí | Loại | Phát hiện | Cách giải quyết |
| --- | --- | --- | --- | --- |
| AC-45 | SPEC-5 rev:201 | 3 | Vẫn ghi ba mục cho alias | Đã sửa: bốn mục, "Chữ ký" sau "Đổi mật khẩu" |
| R-09/AC-47 | SPEC-5 rev:99 | 5 | Phiên bị buộc đổi mật khẩu có "Chữ ký" không | Đã sửa R-09: phiên đó không có "Chữ ký"; AC-47 giữ ba mục |
| T-06 | SPEC-5 rev:37 | 3 | Glossary thiếu "Chữ ký" | Đã sửa |
| R-18/AC-62 | SPEC-5 rev:216 | 2 | Thiếu nhãn tiếng Anh | Đã sửa: "Signature" trong AC-62; en.ts có khóa signature |
| R-17 | SPEC-5 rev:107 | 8 | Trang Cài đặt chữ ký có nằm trong khung ba cột không | Còn mở: hiện trang nằm trong route mail; owner quyết có cần AC không |

## Ba điểm hàng đầu

1. Số mục menu nay nhất quán (R-09, T-06, AC-21, AC-45, AC-47).
2. Nhãn tiếng Anh "Signature" chưa có trong bản dịch đã duyệt SRC-77 (ghi trong i18n.test.ts như các chữ khác chưa có).
3. Khung ba cột của trang Chữ ký chưa có AC (còn mở).
