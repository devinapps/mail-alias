---
review_of: SPEC-3
version: 1.0.0
reviewed_hash: sha256:7c0898b09bfc26aac0fa03ea
---

# Review SPEC-3 1.0.0 (main: rich-content và chữ ký)

- Ngày: 2026-11-30
- Nội dung đã được review trước ở hai nhánh khác:
  - R-21, R-22, AC-47, AC-137..AC-142 (nay AC-145..AC-149): review SPEC-3 1.0.0 nhánh change/rich-content (subagent Claude, 2026-11-05).
  - DF-10, R-33..R-37, P-10, AC-150..AC-164: review SPEC-3 1.1.0 nhánh change/alias-signature (codex và subagent Claude, 2026-11-30); mọi phát hiện về chữ ký đã được sửa ở đó trước khi chép.
- Lượt này: subagent Claude mới, chỉ đọc, soát phần chép sang main (trích dẫn SRC-142..SRC-147, đánh số lại, mâu thuẫn với dòng có sẵn trên main).

## Tệp đã đọc

- specs/spec/SPEC-3-mail.rev.md và specs/spec/SPEC-3-mail.md (0.4.0)
- specs/src/SRC-142..SRC-147
- specs/brief/BRIEF-1-alias-mail-app.rev.md

## Phát hiện

| Mục | Vị trí | Loại | Phát hiện | Cách giải quyết |
| --- | --- | --- | --- | --- |
| Trích dẫn | SPEC-3 rev | — | Mọi SRC-142..146#Lnn trỏ đúng dòng; AC-145..164 không trùng AC của main | Không cần sửa |
| SRC-147 | SPEC-3 rev:17 | 1 | SRC-147 chỉ nêu ở revision_reason, không có #L | Đã sửa: trích SRC-147#L26, SRC-147#L30 |
| R-33/R-36 | SPEC-3 rev:126 | 5 | Phiên bị buộc đổi mật khẩu có vào trang Chữ ký không | SPEC-5/R-09 3.1.0: phiên đó không có mục "Chữ ký"; route của phiên đó chỉ mở đổi mật khẩu và lịch sử bảo mật (SPEC-1/R-14) |
| AC-164 | SPEC-3 rev:435 | 6 | Không AC cho lỗi khi tải chữ ký (GET 500) | Còn mở: hiện web hiện "Chưa tải được chữ ký." và nút Thử lại (TK-73), chưa có AC; owner quyết có thêm AC không |

## Ba điểm hàng đầu

1. Phần chép đúng trích dẫn và số mục.
2. Lối vào cho phiên bị buộc đổi mật khẩu đã chốt ở SPEC-5.
3. Lỗi tải chữ ký chưa có AC (còn mở).
