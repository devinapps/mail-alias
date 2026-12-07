---
id: SRC-78
title: Design system Mail Alias 1.3 chế độ tối
version: 1.0.0
status: superseded
owner: HoaNguyen
kind: design-system
received: 2026-11-07
from: Claude
supersedes: SRC-62
approved_by: HoaNguyen
approved_at: 2026-11-07
approved_hash: sha256:6626a7a71f7b14e50eca296e
---
Design system Mail Alias 1.3: thêm chế độ tối và tiếng Anh (SRC-76#L16), điều hướng ba cột (SRC-72#L45). Thay SRC-62; các dòng khác giữ nguyên giá trị và trích dẫn của SRC-62. SRC-62 là bản 1.2: màu theo logo InApps (SRC-61#L18, SRC-61#L20), thay SRC-39; mọi dòng không phải màu giữ nguyên giá trị của SRC-39 và trích nó. Owner chọn Hướng B (SRC-61#L26); font, thang chữ, khoảng cách, bán kính, bóng giữ như SRC-39 vì owner chỉ yêu cầu đổi màu (SRC-61#L18).

## Cấu hình
- lang: vi, en; mặc định vi (SRC-39#L18; SRC-76#L16, SRC-76#L26, SRC-76#L28)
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

## Hướng B: Than và điểm cam (owner chọn, SRC-61#L26)
- surface: #ffffff (SRC-39#L35)
- page: #f7f7f7 (SRC-61#L26; đề xuất: Claude, neutral xám trung tính)
- surface-muted: #f0f0f0, nền sidebar, tiêu đề cột, hover (SRC-61#L26; đề xuất: Claude, neutral xám)
- text: #2b2c2c (SRC-61#L26; đề xuất: Claude, than đậm hơn chữ logo)
- muted: #5c5d5d (SRC-61#L26; đề xuất: Claude, tương phản 6.7 trên #ffffff)
- primary: #3f4040, hover #2b2c2c; nền nút chính, chữ #ffffff (SRC-61#L20)
- accent: #b8380f, hover #9a2f0c; link, mục đang chọn, viền focus, badge chưa đọc; tương phản 5.8 trên surface #ffffff, 5.4 trên page #f7f7f7, 5.1 trên surface-muted #f0f0f0 (đề xuất: Claude, thay #c93f1a của SRC-62 vì #c93f1a chỉ đạt 4.38 trên surface-muted; #EF5023 làm tối (SRC-61#L20))
- accent-soft: #fff4ed nền (token accent-soft), #9a3412 chữ (token accent-soft-text) (SRC-61#L26; đề xuất: Claude, palette cam)
- brand-gradient: #f39748 → #ec503e, chỉ cho dải trang trí mỏng dưới thanh phiên (SRC-61#L20)
- danger: #b91c1c (SRC-61#L26; đề xuất: Claude)
- danger-soft: #fef2f2 nền, #991b1b chữ (SRC-61#L26; đề xuất: Claude)
- border: #e5e5e5 (SRC-61#L26; đề xuất: Claude, neutral xám)
- focus: viền accent kèm vòng 0 0 0 3px rgb(201 63 26 / 20%) (SRC-61#L26; đề xuất: Claude, theo accent)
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
- nav w375: ẩn cột icon và cột menu, nút ☰ ở thanh trên mở ngăn kéo chứa ba ứng dụng và menu của ứng dụng (SRC-72#L29, SRC-72#L31)
- loading: skeleton 5 dòng thư (SRC-39#L61)
- empty: câu giải thích ngắn theo view, không nút (SRC-39#L62)
- error: banner trên danh sách, nền danger-soft, giữ dữ liệu đã tải, có nút Thử lại (SRC-39#L63)
- long: tiêu đề và snippet cắt một dòng, tên người gửi tối đa ba rồi "+N" (SRC-39#L64)
- scope: chỉ phần nhìn; hành vi, nút, cột và dữ liệu của mọi SPEC giữ nguyên (SRC-39#L65)
- button: chính nền primary (than) có bóng nhẹ, chữ #ffffff; phụ dạng ghost, nền trong, hover surface-muted (SRC-39#L57)
- nav w1280: ba cột: cột icon 72px (icon lucide-react 24px, nhãn nhỏ dưới), cột menu 256px, cột nội dung; mục đang mở và mục menu đang chọn nền accent-soft chữ accent-soft-text (SRC-72#L43, SRC-72#L45)

Quyết định đã chốt:
- theme: sáng, tối, theo hệ thống; mặc định theo hệ thống, lựa chọn nhớ trên trình duyệt (SRC-76#L16, SRC-76#L26, SRC-76#L28)
- font-source: tải từ Google Fonts (SRC-39#L69)
- font-subset-check: css2 của Plus Jakarta Sans có khối vietnamese phủ U+1EA0-1EF9 (SRC-39#L70)
- icon: lucide-react (SRC-60#L31)

## Chế độ tối
Cùng tên token với chế độ sáng ở trên; chỉ đổi giá trị màu. Font, thang chữ, khoảng cách, bán kính giữ nguyên. Tương phản tính theo WCAG 2.1.
- page: #141515 (đề xuất: Claude, dẫn từ chữ logo #3F4040 làm tối)
- surface: #1f2020 (đề xuất: Claude, dẫn từ #3F4040 làm tối)
- surface-muted: #2a2b2b, nền hover và tiêu đề cột (đề xuất: Claude, dẫn từ #3F4040)
- text: #e8e6e3, tương phản 13.1 trên surface, 14.7 trên page (đề xuất: Claude, trung tính ấm)
- muted: #a6a8a8, tương phản 6.8 trên surface (đề xuất: Claude, trung tính)
- border: #3a3b3b (đề xuất: Claude, dẫn từ #3F4040)
- primary: #cf4416, hover #b83c13; nền nút chính, chữ #ffffff (cam logo #EF5023 làm đậm để chữ đạt 4.5: SRC-76#L42, SRC-76#L46); tương phản chữ 4.68 (hover 5.6), nút trên surface 3.5, trên page 3.9 (giá trị cụ thể và hover: đề xuất Claude)
- brand-gradient: #f39748 → #ec503e như chế độ sáng (SRC-61#L20)
- accent: #f0754f, hover #f48a6a; tương phản 5.7 trên surface (đề xuất: Claude, dẫn từ #EF5023 làm sáng)
- accent-soft: #3a2119 nền (token accent-soft), #ffb59a chữ (token accent-soft-text), tương phản 8.7 (đề xuất: Claude, dẫn từ #EF5023)
- danger: #f87171, tương phản 5.9 trên surface (đề xuất: Claude)
- danger-soft: #3b1515 nền, #fca5a5 chữ, tương phản 8.5 (đề xuất: Claude)
- focus: viền accent kèm vòng 0 0 0 3px rgb(240 117 79 / 35%) (đề xuất: Claude, theo accent tối)
- logo: giữ ảnh logo gốc; ở chế độ tối đặt trên nền surface, không đảo màu (đề xuất: Claude, SPEC-5/R-09 dùng ảnh logo gốc)
- shadow: thẻ 0 1px 2px rgb(0 0 0 / 40%); popup 0 10px 30px rgb(0 0 0 / 50%) (đề xuất: Claude)
