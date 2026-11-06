---
id: SRC-62
title: Design system Mail Alias 1.2 màu theo logo
version: 1.0.0
status: draft
owner: HoaNguyen
kind: design-system
received: 2026-11-06
from: Claude
supersedes: SRC-39
approved_by:
approved_at:
approved_hash:
---
Design system Mail Alias 1.2: màu theo logo InApps (SRC-61#L18, SRC-61#L20). Thay SRC-39; mọi dòng không phải màu giữ nguyên giá trị của SRC-39 và trích nó. Hai hướng dưới đây chỉ khác nhau ở màu; font, thang chữ, khoảng cách, bán kính, bóng giữ như SRC-39 vì owner chỉ yêu cầu đổi màu (SRC-61#L18).

## Cấu hình
- lang: vi (SRC-39#L18)
- widths: w375, w1280 (BRIEF-1/C-83: chạy trên máy tính và điện thoại) (SRC-39#L19)
- contrast: 4.5 (SRC-39#L20)
- font-subset: cần ký tự tiếng Việt (BRIEF-1/C-83) (SRC-39#L21)
- time-format: "vừa xong", "N phút trước", "N giờ trước", rồi dd/mm hoặc dd/mm/yyyy (SRC-39#L22)
- component RecipientField: apps/web/src/mail/RecipientField.tsx (SRC-39#L23)
- component ThreadRow: apps/web/src/mail/ThreadRow.tsx (SRC-39#L24)
- component MessageCard: apps/web/src/mail/MessageCard.tsx (SRC-39#L25)
- component UndoBar: apps/web/src/mail/UndoBar.tsx, hiện 10 giây (SRC-39#L26)
- component UploadList: apps/web/src/mail/UploadList.tsx (SRC-39#L27)
- component SafeText, SafeLink, SafeHtml: apps/web/src/security (SRC-39#L28)
- paging: 20 mỗi trang, nút Load more (SRC-39#L29)
- component Button: đề xuất (SRC-39#L30)
- component EmptyState: đề xuất (SRC-39#L31)

## Hướng A: Cam thương hiệu
- surface: #ffffff (SRC-39#L35)
- page: #faf8f6, nền trang ấm theo logo (đề xuất: Claude, neutral ấm cạnh SRC-61#L20)
- surface-muted: #f5f2ef, nền sidebar, tiêu đề cột, hover (đề xuất: Claude, neutral ấm)
- text: #3f4040, màu chữ của logo (SRC-61#L20)
- muted: #5f5c5a (đề xuất: Claude, neutral ấm, tương phản 6.6 trên #ffffff)
- accent: #c93f1a, hover #b93a16; nút chính, link, mục đang chọn (đề xuất: Claude, #EF5023 của logo làm tối để đạt contrast 4.99 trên #ffffff (SRC-61#L20))
- accent-soft: #fff4ed nền, #9a3412 chữ (đề xuất: Claude, palette cam)
- brand-gradient: #f39748 → #ec503e, chỉ cho dải trang trí mỏng dưới thanh phiên, không dùng cho chữ (SRC-61#L20)
- danger: #b91c1c (đề xuất: Claude, đỏ tách khỏi accent cam)
- danger-soft: #fef2f2 nền, #991b1b chữ (đề xuất: Claude)
- border: #e7e3df (đề xuất: Claude, neutral ấm)
- focus: viền accent kèm vòng 0 0 0 3px rgb(201 63 26 / 20%) (đề xuất: Claude, theo accent)
- font: Plus Jakarta Sans, system-ui (SRC-39#L45)
- scale: 12, 14, 16, 20, 24 (SRC-39#L46)
- body-min: 14 (SRC-39#L47)
- spacing: 4, 8, 12, 16, 24 (SRC-39#L48)
- gutter: 16 (SRC-39#L49)
- radius: 8 cho nút và ô nhập, 12 cho thẻ, 999 cho badge (SRC-39#L50)
- shadow: thẻ 0 1px 2px rgb(15 23 42 / 6%); popup 0 10px 30px rgb(15 23 42 / 15%) (SRC-39#L51)
- transition: 150ms cho nền và bóng của nút, ô nhập, dòng bảng (SRC-39#L53)
- card: nội dung chính (bảng, danh sách) nằm trong thẻ surface trên nền page (SRC-39#L54)
- badge: dạng pill, nền soft, chữ đậm màu, chấm tròn 6px trước chữ; trung tính dùng surface-muted và muted (SRC-39#L55)
- table: tiêu đề cột nền surface-muted, chữ 12 in hoa; dòng đổi nền surface-muted khi hover (SRC-39#L56)
- nav w375: bottom bar năm view, nút Soạn thư nổi (SRC-39#L58)
- loading: skeleton 5 dòng thư (SRC-39#L61)
- empty: câu giải thích ngắn theo view, không nút (SRC-39#L62)
- error: banner trên danh sách, nền danger-soft, giữ dữ liệu đã tải, có nút Thử lại (SRC-39#L63)
- long: tiêu đề và snippet cắt một dòng, tên người gửi tối đa ba rồi "+N" (SRC-39#L64)
- scope: chỉ phần nhìn; hành vi, nút, cột và dữ liệu của mọi SPEC giữ nguyên (SRC-39#L65)
- button: chính nền accent có bóng nhẹ, chữ #ffffff; phụ dạng ghost, nền trong, hover surface-muted (SRC-39#L57)
- nav w1280: sidebar nền surface-muted, mỗi mục có icon lucide-react, mục đang chọn nền accent-soft (SRC-39#L59; SRC-60#L31)

## Hướng B: Than và điểm cam
- surface: #ffffff (SRC-39#L35)
- page: #f7f7f7 (đề xuất: Claude, neutral xám trung tính)
- surface-muted: #f0f0f0, nền sidebar, tiêu đề cột, hover (đề xuất: Claude, neutral xám)
- text: #2b2c2c (đề xuất: Claude, than đậm hơn chữ logo)
- muted: #5c5d5d (đề xuất: Claude, tương phản 6.7 trên #ffffff)
- primary: #3f4040, hover #2b2c2c; nền nút chính, chữ #ffffff (SRC-61#L20)
- accent: #c93f1a; link, mục đang chọn, viền focus, badge chưa đọc (đề xuất: Claude, #EF5023 làm tối (SRC-61#L20))
- accent-soft: #fff4ed nền, #9a3412 chữ (đề xuất: Claude, palette cam)
- brand-gradient: #f39748 → #ec503e, chỉ cho dải trang trí mỏng dưới thanh phiên (SRC-61#L20)
- danger: #b91c1c (đề xuất: Claude)
- danger-soft: #fef2f2 nền, #991b1b chữ (đề xuất: Claude)
- border: #e5e5e5 (đề xuất: Claude, neutral xám)
- focus: viền accent kèm vòng 0 0 0 3px rgb(201 63 26 / 20%) (đề xuất: Claude, theo accent)
- font: Plus Jakarta Sans, system-ui (SRC-39#L45)
- scale: 12, 14, 16, 20, 24 (SRC-39#L46)
- body-min: 14 (SRC-39#L47)
- spacing: 4, 8, 12, 16, 24 (SRC-39#L48)
- gutter: 16 (SRC-39#L49)
- radius: 8 cho nút và ô nhập, 12 cho thẻ, 999 cho badge (SRC-39#L50)
- shadow: thẻ 0 1px 2px rgb(15 23 42 / 6%); popup 0 10px 30px rgb(15 23 42 / 15%) (SRC-39#L51)
- transition: 150ms cho nền và bóng của nút, ô nhập, dòng bảng (SRC-39#L53)
- card: nội dung chính (bảng, danh sách) nằm trong thẻ surface trên nền page (SRC-39#L54)
- badge: dạng pill, nền soft, chữ đậm màu, chấm tròn 6px trước chữ; trung tính dùng surface-muted và muted (SRC-39#L55)
- table: tiêu đề cột nền surface-muted, chữ 12 in hoa; dòng đổi nền surface-muted khi hover (SRC-39#L56)
- nav w375: bottom bar năm view, nút Soạn thư nổi (SRC-39#L58)
- loading: skeleton 5 dòng thư (SRC-39#L61)
- empty: câu giải thích ngắn theo view, không nút (SRC-39#L62)
- error: banner trên danh sách, nền danger-soft, giữ dữ liệu đã tải, có nút Thử lại (SRC-39#L63)
- long: tiêu đề và snippet cắt một dòng, tên người gửi tối đa ba rồi "+N" (SRC-39#L64)
- scope: chỉ phần nhìn; hành vi, nút, cột và dữ liệu của mọi SPEC giữ nguyên (SRC-39#L65)
- button: chính nền primary (than) có bóng nhẹ, chữ #ffffff; phụ dạng ghost, nền trong, hover surface-muted (SRC-39#L57)
- nav w1280: sidebar nền surface-muted, mỗi mục có icon lucide-react, mục đang chọn nền accent-soft chữ #9a3412 (SRC-39#L59; SRC-60#L31)

Quyết định đã chốt:
- theme: chỉ chế độ sáng, không có chế độ tối (SRC-39#L68)
- font-source: tải từ Google Fonts (SRC-39#L69)
- font-subset-check: css2 của Plus Jakarta Sans có khối vietnamese phủ U+1EA0-1EF9 (SRC-39#L70)
- icon: lucide-react (SRC-60#L31)
