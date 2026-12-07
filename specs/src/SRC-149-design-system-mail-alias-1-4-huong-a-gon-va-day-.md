---
id: SRC-149
title: Design system Mail Alias 1.4 hướng A gọn và dày thông tin
version: 1.0.0
status: superseded
owner: HoaNguyen
kind: design-system
received: 2026-12-01
from: Claude
supersedes: SRC-78
approved_by: HoaNguyen
approved_at: 2026-12-01
approved_hash: sha256:bc7ea55fb031c7621497ee98
---
Design system Mail Alias 1.4: thiết kế lại giao diện web theo Hướng A, gọn và dày thông tin (SRC-148#L24). Thay SRC-78 (bản 1.3). Màu, font, thang chữ, khoảng cách, chế độ tối giữ như SRC-78; đổi bố cục điều hướng, mật độ hàng, bán kính và cách dùng màu nhấn. Giá trị đề xuất theo trang mẫu /Users/honda/Design/mockup-a/index.html mà owner đã duyệt (SRC-148#L26 và SRC-148#L27). Phạm vi chỉ phần nhìn (SRC-148#L18, SRC-148#L21).

## Cấu hình
- lang: vi, en; mặc định vi (SRC-78#L18)
- widths: w375, w1280 (SRC-78#L19)
- contrast: 4.5 (SRC-78#L20)
- font-subset: cần ký tự tiếng Việt (SRC-78#L21)
- time-format: "vừa xong", "N phút trước", "N giờ trước", rồi dd/mm hoặc dd/mm/yyyy (SRC-78#L22)
- component RecipientField: apps/web/src/mail/RecipientField.tsx (SRC-78#L23)
- component ThreadRow: apps/web/src/mail/ThreadRow.tsx (SRC-78#L24)
- component MessageCard: apps/web/src/mail/MessageCard.tsx (SRC-78#L25)
- component UndoBar: apps/web/src/mail/UndoBar.tsx, hiện 10 giây (SRC-78#L26)
- component UploadList: apps/web/src/mail/UploadList.tsx (SRC-78#L27)
- component SafeText, SafeLink, SafeHtml: apps/web/src/security (SRC-78#L28)
- component Button: apps/web/src/ui/Button.tsx (code:apps/web/src/ui/Button.tsx)
- component EmptyState: apps/web/src/ui/EmptyState.tsx (code:apps/web/src/ui/EmptyState.tsx)
- paging: 20 mỗi trang, nút Load more (SRC-78#L29)

## Hướng A: Gọn và dày thông tin (owner chọn, SRC-148#L24)
- surface: #ffffff (SRC-78#L34)
- page: #f7f7f7 (SRC-78#L35)
- surface-muted: #f0f0f0, nền sidebar, tiêu đề cột, hover (SRC-78#L36)
- text: #2b2c2c (SRC-78#L37)
- muted: #5c5d5d (SRC-78#L38)
- primary: #3f4040, hover #2b2c2c; nền nút chính, chữ #ffffff (SRC-78#L39)
- accent: #b8380f, hover #9a2f0c; tương phản 5.8 trên surface, 5.4 trên page, 5.1 trên surface-muted (SRC-78#L40)
- accent-soft: #fff4ed nền (token accent-soft), #9a3412 chữ (token accent-soft-text) (SRC-78#L41)
- accent-use: màu nhấn chỉ cho chấm và chữ đậm của thư chưa đọc, mục đang chọn (nền accent-soft, vạch trái 3px accent ở hàng thư), link, viền focus và dải brand-gradient; nút chính giữ màu primary (đề xuất: Claude, trang mẫu hướng A; SRC-148#L24)
- brand-gradient: #f39748 → #ec503e, dải 2px dưới thanh trên cùng (SRC-78#L42; đề xuất: Claude, trang mẫu hướng A)
- danger: #b91c1c (SRC-78#L43)
- danger-soft: #fef2f2 nền, #991b1b chữ (SRC-78#L44)
- border: #e5e5e5 (SRC-78#L45)
- focus: viền accent kèm vòng 0 0 0 3px rgb(201 63 26 / 20%) (SRC-78#L46)
- font: Plus Jakarta Sans, system-ui (SRC-78#L47)
- scale: 12, 14, 16, 20, 24 (SRC-78#L48)
- body-min: 14 (SRC-78#L49)
- spacing: 4, 8, 12, 16, 24 (SRC-78#L50)
- gutter: 16 (SRC-78#L51)
- radius: 6 cho nút và ô nhập, 8 cho thẻ, 999 cho badge (đề xuất: Claude, trang mẫu hướng A; thay SRC-78#L52)
- row-height: hàng thư 40px ở w1280; hàng bảng 44px (đề xuất: Claude, trang mẫu hướng A)
- shadow: thẻ 0 1px 2px rgb(15 23 42 / 6%); popup 0 10px 30px rgb(15 23 42 / 15%); nút chính 0 1px 2px rgb(15 23 42 / 20%) (SRC-78#L53; nút chính: đề xuất Claude, trang mẫu hướng A)
- transition: 150ms cho nền và bóng của nút, ô nhập, dòng bảng, mục điều hướng; tắt khi người dùng bật giảm chuyển động (SRC-78#L54; đề xuất: Claude, trang mẫu hướng A)
- card: nội dung chính (bảng, danh sách) nằm trong thẻ surface trên nền page (SRC-78#L55)
- badge: dạng pill, nền soft, chữ đậm màu, chấm tròn 6px trước chữ; trung tính dùng surface-muted và muted (SRC-78#L56)
- table: tiêu đề cột nền surface-muted, chữ 12 in hoa; dòng đổi nền khi hover (SRC-78#L57)
- button: chính nền primary có bóng nhẹ, chữ #ffffff; phụ dạng ghost, nền trong, hover surface-muted (SRC-78#L64)
- shell: thanh trên 52px nền surface, viền dưới border, dải brand-gradient 2px bên dưới; từ trái sang: logo, bộ chuyển ứng dụng (Thư, Lịch, Drive, Quản trị; mục đang mở nền accent-soft), ô tìm kiếm, nút sáng/tối, avatar; dùng chung cho mọi ứng dụng (đề xuất: Claude, trang mẫu hướng A; SRC-148#L24)
- nav w1280: dưới thanh trên là sidebar 208px nền surface-muted với icon lucide-react 18px và nhãn bên phải, mục đang chọn nền accent-soft chữ accent-soft-text; Thư là ba cột: sidebar, danh sách 340-420px, khung đọc; Quản trị là hai cột: sidebar và nội dung; thay ba cột icon 72px và menu 256px của SRC-78#L65 (đề xuất: Claude, trang mẫu hướng A; SRC-148#L24)
- nav w375: một cột; thanh điều hướng dưới 56px bốn mục (Thư, Lịch, Drive, Quản trị) icon và nhãn 11px; nút Soạn thư tròn nổi góc phải dưới; mở thư thì khung đọc phủ toàn màn hình với nút quay lại ở thanh trên; thay ngăn kéo ☰ của SRC-78#L58 (đề xuất: Claude, trang mẫu hướng A; SRC-148#L24)
- loading: skeleton 5 dòng thư, cao bằng row-height (SRC-78#L59)
- empty: câu giải thích ngắn theo view, không nút (SRC-78#L60)
- error: banner trên danh sách, nền danger-soft, giữ dữ liệu đã tải, có nút Thử lại (SRC-78#L61)
- long: tiêu đề và snippet cắt một dòng, tên người gửi tối đa ba rồi "+N" (SRC-78#L62)
- scope: chỉ phần nhìn; hành vi, nút, cột và dữ liệu của mọi SPEC giữ nguyên (SRC-78#L63)

Quyết định đã chốt:
- theme: sáng, tối, theo hệ thống; mặc định theo hệ thống, lựa chọn nhớ trên trình duyệt (SRC-78#L68)
- font-source: tải từ Google Fonts (SRC-78#L69)
- font-subset-check: css2 của Plus Jakarta Sans có khối vietnamese phủ U+1EA0-1EF9 (SRC-78#L70)
- icon: lucide-react (SRC-78#L71)

## Chế độ tối
Cùng tên token với chế độ sáng; chỉ đổi giá trị màu, giữ nguyên SRC-78#L74-L89. Hàng thư đang chọn và mục điều hướng đang chọn dùng accent-soft tối; vạch trái 3px dùng accent tối (đề xuất: Claude, trang mẫu hướng A).
- page: #141515 (SRC-78#L75)
- surface: #1f2020 (SRC-78#L76)
- surface-muted: #2a2b2b (SRC-78#L77)
- text: #e8e6e3 (SRC-78#L78)
- muted: #a6a8a8 (SRC-78#L79)
- border: #3a3b3b (SRC-78#L80)
- primary: #cf4416, hover #b83c13; nền nút chính, chữ #ffffff (SRC-78#L81)
- accent: #f0754f, hover #f48a6a (SRC-78#L83)
- accent-soft: #3a2119 nền, #ffb59a chữ (SRC-78#L84)
- danger: #f87171 (SRC-78#L85)
- danger-soft: #3b1515 nền, #fca5a5 chữ (SRC-78#L86)
- focus: viền accent kèm vòng 0 0 0 3px rgb(240 117 79 / 35%) (SRC-78#L87)
- logo: giữ ảnh logo gốc, đặt trên nền surface, không đảo màu (SRC-78#L88)
- shadow: thẻ 0 1px 2px rgb(0 0 0 / 40%); popup 0 10px 30px rgb(0 0 0 / 50%) (SRC-78#L89)
