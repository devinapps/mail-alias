---
id: SRC-115
title: Mockup SPEC-11: Đăng nhập Google qua app và mở file trong Google
version: 1.0.0
status: approved
owner: HoaNguyen
kind: mockup
received: 2026-11-25
from: Claude
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-25
approved_hash: sha256:9a5c25ca0a8b37ab88a1f308
---
Mockup SPEC-11: Đăng nhập Google qua app và mở file trong Google. Bố cục do Claude đề xuất; hành vi lấy từ SPEC-11 0.1.0 đã duyệt. Màn hình Drive hiện có dựng từ code:apps/web/src/drive/DriveScreen.tsx#L160, code:apps/web/src/drive/ItemMenu.tsx#L6, hộp thoại hiện có ở code:apps/web/src/drive/DriveScreen.tsx#L269.

## Màn hình: Nút Mở trong Google (SPEC-11/F-01, SPEC-11/F-04)
- title: Drive, một dòng file Docs của alias (code:apps/web/src/drive/DriveScreen.tsx#L160)
- table: Tên, Chủ sở hữu, Sửa lần cuối (code:apps/web/src/drive/DriveScreen.tsx#L160)
- section: Menu của dòng file (code:apps/web/src/drive/ItemMenu.tsx#L6)
  - button: Mở trong Google → Hộp đồng ý lộ địa chỉ (SPEC-11/F-01, SPEC-11/R-15)
  - text: Sẽ mở dưới tên an.nguyen.doc@inapps.net, nhãn nằm ngay dưới nút, trước khi rời app (SPEC-11/R-18)
  - text: Địa chỉ trong nhãn là địa chỉ danh tính suy ra từ alias (SPEC-10/R-01)
- button: Tạo Doc mới → Nút Mở trong Google (SPEC-11/F-04, SPEC-11/P-02)
- loading: nút Mở trong Google bị khóa, chữ "Đang mở…", không bấm lần hai cho tới khi tab mới mở hoặc có lỗi (SPEC-11/F-01)
- empty: không áp dụng, màn hình này là một nút trên dòng file đã có (SRC-116#L19, SRC-116#L24)
- error: bấm Mở gặp lỗi thì hiện Hộp thoại lỗi mở file ngay tại nút đã bấm (SPEC-11/R-17)
- long: tên danh tính hoặc tên file dài cắt một dòng (SRC-78#L62, SPEC-11/R-17)

## Màn hình: Hộp đồng ý lộ địa chỉ (SPEC-11/F-01)
- title: Mở file của người khác trong Google (SRC-116#L19, SRC-116#L24)
- text: File này thuộc ngoài hub. Chủ file sẽ thấy địa chỉ an.nguyen.doc@inapps.net khi bạn mở (SPEC-11/R-18)
- text: Chỉ hỏi ở lần cấp đầu tiên trên file này, lần sau không hỏi lại (SPEC-11/R-18)
- row:
  - button: Đồng ý và mở → Link mở tay (SPEC-11/R-18)
  - button: Không đồng ý → Nút Mở trong Google (SPEC-11/F-01)
- loading: nút Đồng ý và mở bị khóa, chữ "Đang mở…" trong lúc app cấp quyền và cấp ticket (SPEC-11/F-01)
- empty: không áp dụng, hộp luôn có nội dung (SRC-116#L19, SRC-116#L24)
- error: cấp quyền lỗi thì đóng hộp và hiện Hộp thoại lỗi mở file (SPEC-11/R-17)
- long: địa chỉ hoặc tên file dài cắt một dòng (SRC-78#L62)

## Màn hình: Hộp thoại lỗi mở file (SPEC-11/F-05, SPEC-11/F-06)
- title: Không mở được file trong Google (SPEC-11/R-17)
- text: Chủ tắt chia sẻ lại: nêu tên file và tên chủ, không trách người dùng, gợi ý hỏi chủ file (SPEC-11/F-06, SPEC-11/R-17)
- text: Hết hạn mức miễn phí: thông báo nêu đã chạm hạn mức tạo danh tính (SPEC-10/R-06, SPEC-11/F-01)
- text: Không suy ra được địa chỉ danh tính: "không mở được trong Google", đề nghị dùng trình xem trong app (SPEC-10/R-01, SPEC-11/F-01)
- text: Địa chỉ bị chiếm: thông báo nêu địa chỉ bị chiếm, không cấp ticket (SPEC-10/R-05)
- text: Đăng nhập Google không dùng được: không chuyển hướng sang Google (SPEC-11/F-05, SPEC-11/R-17)
- text: File không có hoặc không đọc được: "không tìm thấy", giống hệt file không tồn tại (SPEC-11/F-05, SPEC-11/R-13)
- row:
  - button: Xem trong app (chỉ khi loại file xem trước được) → Nút Mở trong Google (SPEC-11/F-06, SPEC-9/R-16)
  - button: Đóng → Nút Mở trong Google (SRC-116#L19, SRC-116#L24)
- loading: không áp dụng, hộp chỉ hiện khi đã có kết quả (SRC-116#L19, SRC-116#L24)
- empty: không áp dụng (SRC-116#L19, SRC-116#L24)
- error: chính màn hình này là trạng thái lỗi của Nút Mở trong Google (SPEC-11/R-17)
- long: tên file và tên chủ dài cắt một dòng (SRC-78#L62, SPEC-11/R-17)

## Màn hình: Link mở tay (SPEC-11/F-05)
- title: Trình duyệt chặn tab mới (SRC-116#L19, SRC-116#L24)
- text: Link để bạn tự bấm mở file trong tab mới, không mở trong tab hiện tại (SPEC-11/R-15)
- button: Mở file trong Google → Trang lỗi SSO (SPEC-11/R-15)
- button: Đóng → Nút Mở trong Google (SRC-116#L19, SRC-116#L24)
- loading: không áp dụng (SRC-116#L19, SRC-116#L24)
- empty: không áp dụng (SRC-116#L19, SRC-116#L24)
- error: link dùng ticket đã hết hạn thì tab mới hiện Trang lỗi SSO (SPEC-11/F-05)
- long: tên file dài cắt một dòng (SRC-78#L62)

## Màn hình: Trang lỗi SSO (SPEC-11/F-05)
- title: Không thể tiếp tục đăng nhập (SPEC-11/R-17)
- text: Ticket không hợp lệ, phiên đăng nhập hết hạn hoặc không đủ điều kiện, mỗi lỗi có câu riêng (SPEC-11/F-05, SPEC-11/R-17)
- button: Về app → Nút Mở trong Google (SPEC-11/R-17)
- loading: không áp dụng, trang lỗi hiện ngay (SRC-116#L19, SRC-116#L24)
- empty: không áp dụng (SRC-116#L19, SRC-116#L24)
- error: chính trang này là trang lỗi (SPEC-11/F-05)
- long: không áp dụng, câu thông báo ngắn (SRC-116#L19, SRC-116#L24)
