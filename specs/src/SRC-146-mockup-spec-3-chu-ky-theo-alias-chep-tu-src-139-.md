---
id: SRC-146
title: Mockup SPEC-3: chữ ký theo alias (chép từ SRC-139 nhánh change/alias-signature)
version: 1.0.0
status: approved
owner: HoaNguyen
kind: mockup
received: 2026-11-30
from: Claude
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-30
approved_hash: sha256:ab574236a2d8bf7de3ee24a1
---
Mockup chữ ký theo alias (SPEC-3 1.1.0, R-33 tới R-37): màn hình "Cài đặt → Chữ ký" và khối chữ ký trong bản soạn.

## Màn hình: Cài đặt chữ ký (SPEC-3/F-03)
- nav: Bản soạn thư (SRC-145#L17, SRC-145#L20)
- title: Chữ ký (SPEC-3/R-33)
- text: Mở từ mục "Chữ ký" trong menu tài khoản ở thanh phiên (SPEC-3/R-33)
- section: Thẻ chữ ký (SRC-78#L55)
  - row:
    - button: Đậm (SPEC-3/R-34)
    - button: Nghiêng (SPEC-3/R-34)
    - button: Màu chữ (SPEC-3/R-34)
    - button: Link (SPEC-3/R-34)
    - button: Chèn logo (SPEC-3/R-34)
  - field: Ô soạn chữ ký, dán được từ Gmail hay Outlook (SPEC-3/R-34)
  - text: Logo PNG hoặc JPG, tối đa 200 KB (SPEC-3/R-35)
  - field: Công tắc "Tự chèn chữ ký", mặc định bật (SPEC-3/R-36)
  - row:
    - button: Lưu (SRC-145#L17, SRC-145#L20)
    - button: Quay lại bản soạn → Bản soạn thư (SPEC-3/R-36)
- loading: skeleton ô soạn khi đang tải chữ ký (SRC-145#L17, SRC-145#L20)
- empty: ô soạn trống, gợi ý "Thêm tên, số điện thoại, công ty…" (SRC-145#L17, SRC-145#L20)
- error: banner lỗi khi lưu lỗi, nội dung đang soạn giữ nguyên (SPEC-3/AC-164)
- long: chữ ký tối đa 10 000 ký tự; vượt thì báo và giữ chữ ký cũ (SPEC-3/R-34)
- text: Sau khi lưu mà bộ lọc gỡ bớt: "Một số định dạng không được hỗ trợ đã bị bỏ." (SPEC-3/R-34)
- text: Logo sai: "Logo phải là PNG hoặc JPG, tối đa 200 KB." (SPEC-3/R-35)

## Màn hình: Bản soạn thư (SPEC-3/F-03, SPEC-3/F-07)
- field: To, Cc, Bcc, Tiêu đề (SPEC-3/R-10)
- field: Thân thư văn bản thuần (SPEC-3/R-36)
- section: Khối chữ ký xem trước, không sửa trực tiếp (SPEC-3/R-36)
  - text: Lan Nguyễn – 0901 234 567 – InApps, kèm logo (SPEC-3/AC-150)
  - row:
    - button: Sửa → Cài đặt chữ ký (SPEC-3/R-36)
    - button: Gỡ khỏi thư này (SPEC-3/R-36)
- button: Chèn chữ ký, chỉ hiện sau khi đã gỡ (SPEC-3/R-36)
- text: Trả lời và chuyển tiếp: phần trích thư gốc nằm dưới khối chữ ký (SPEC-3/R-36)
- text: Đính kèm (SPEC-3/R-19)
- button: Gửi (SPEC-3/R-10)
