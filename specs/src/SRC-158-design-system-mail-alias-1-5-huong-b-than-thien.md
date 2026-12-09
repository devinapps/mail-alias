---
id: SRC-158
title: Design system Mail Alias 1.5 hướng B thân thiện
version: 1.0.0
status: approved
owner: HoaNguyen
kind: design-system
received: 2026-12-07
from: Claude
supersedes: SRC-149
approved_by: HoaNguyen
approved_at: 2026-12-07
approved_hash: sha256:f1543dd83998ac164e951eec
---
Design system Mail Alias 1.5: làm mới giao diện web theo Hướng B "Thân thiện", nền kem ấm, một điểm nhấn cam dịu, thẻ bo tròn, thoáng hơn (SRC-157#L18, SRC-157#L24). Thay SRC-149 (bản 1.4 hướng A). Font, thang chữ, khoảng cách, bố cục điều hướng, chế độ sáng/tối và hành vi giữ như SRC-149; đổi màu, bán kính, chiều cao hàng, bóng, nút chính, badge, thư mục, avatar và chế độ tối. Mockup đích là SRC-156 (SRC-157#L39). Phạm vi PWA (safe-area, vuốt, ngoại tuyến, cài đặt) tách thành change riêng (SRC-157#L36).

## Cấu hình
- lang: vi, en; mặc định vi (SRC-149#L18)
- widths: w375, w1280 (SRC-149#L19)
- contrast: 4.5 (SRC-149#L20)
- font-subset: cần ký tự tiếng Việt (SRC-149#L21)
- time-format: "vừa xong", "N phút trước", "N giờ trước", rồi dd/mm hoặc dd/mm/yyyy (SRC-149#L22)
- component RecipientField: apps/web/src/mail/RecipientField.tsx (SRC-149#L23)
- component ThreadRow: apps/web/src/mail/ThreadRow.tsx (SRC-149#L24)
- component MessageCard: apps/web/src/mail/MessageCard.tsx (SRC-149#L25)
- component UndoBar: apps/web/src/mail/UndoBar.tsx, hiện 10 giây (SRC-149#L26)
- component UploadList: apps/web/src/mail/UploadList.tsx (SRC-149#L27)
- component SafeText, SafeLink, SafeHtml: apps/web/src/security (SRC-149#L28)
- component Button: apps/web/src/ui/Button.tsx (SRC-149#L29)
- component EmptyState: apps/web/src/ui/EmptyState.tsx (SRC-149#L30)
- paging: 20 mỗi trang, nút Load more (SRC-149#L31)

## Hướng B: Thân thiện (owner chọn, SRC-157#L18)
- surface: #ffffff (SRC-156#L31)
- page: #fbf7f2, nền kem ấm (SRC-157#L24; SRC-156#L31)
- surface-muted: #f6efe7, nền ô tìm kiếm, tiêu đề cột, nút phụ, hover (SRC-157#L24; SRC-156#L28)
- text: #2f2a26 (SRC-157#L24); tương phản 14.2 trên surface, 13.3 trên page (đề xuất: Claude, tính theo WCAG 2.1)
- muted: #6b625a (SRC-157#L24); tương phản 6.0 trên surface, 5.6 trên page, 5.2 trên surface-muted (đề xuất: Claude)
- primary: #bd5230, hover #a84627; nền nút chính, chữ #ffffff; tương phản 4.76, hover 5.88 (SRC-157#L24; SRC-156#L30; đề xuất: Claude, thay #d4623a của mockup vì chữ trắng chỉ đạt 3.74)
- accent: #a84627, hover #8f3b20; link, chữ đậm của thư chưa đọc, chấm thư chưa đọc; tương phản 5.5 trên page, 5.9 trên surface, 5.2 trên surface-muted (SRC-157#L24; đề xuất: Claude, tối hơn primary vì #bd5230 chỉ đạt 4.46 trên page và 4.17 trên surface-muted)
- accent-soft: #fbeadf nền (token accent-soft), #8a3b1c chữ (token accent-soft-text); tương phản 6.6 (SRC-157#L24; SRC-156#L31)
- accent-use: cam chỉ cho nút chính, mục đang chọn (nền accent-soft, kể cả mục đang chọn của sidebar w1280, SRC-157#L45), chip Inbox, link; viền focus dùng primary; thư mục còn lại dùng một tông be (SRC-157#L24)
- brand-gradient: #e8a070 → #d4623a, chỉ cho logo và thanh tải (SRC-157#L24; SRC-156#L28)
- danger: #b4483b; tương phản 5.3 trên surface (SRC-157#L24; đề xuất: Claude)
- danger-soft: #f9ebe8 nền, #8f2a1f chữ; tương phản 7.2 (SRC-157#L24; đề xuất: Claude)
- badge-neutral: nền surface-muted #f6efe7, chữ muted #6b625a cho mọi badge kể cả "Đang bật", không thêm màu xanh; tương phản 5.2 (SRC-157#L42; SRC-151#L33)
- border: #eadfd3 (SRC-157#L24; SRC-156#L31)
- focus: viền primary kèm vòng 0 0 0 4px rgb(226 83 31 / 28%) (SRC-157#L24; SRC-156#L37)
- category: Inbox nền #fbeadf chữ #8a3b1c; Sent, Spam, Trash, Imported và chip nhãn cùng nền #f1ebe3 chữ #5f564d; tương phản 6.1 (SRC-157#L24; SRC-156#L29)
- avatar: tròn, nền một trong năm tông #c98a6b, #8da0b3, #a596b8, #c9ad7a, #8fae9a chọn theo băm địa chỉ gửi, chữ cái đầu #2a2420; tương phản từ 5.3 (SRC-157#L24; SRC-156#L31)
- font: Plus Jakarta Sans, system-ui (SRC-149#L48)
- scale: 12, 14, 16, 20, 24 (SRC-149#L49)
- body-min: 14 (SRC-149#L50)
- spacing: 4, 8, 12, 16, 24 (SRC-149#L51)
- gutter: 16 (SRC-149#L52)
- radius: 10 cho nút phụ và ô nhập, 16 cho thẻ, 999 cho nút chính, badge, chip, ô tìm kiếm và mục chọn; FAB 20 (SRC-157#L18; SRC-156#L30; thay SRC-149#L53)
- row-height: thẻ thư 76px ở w1280, dòng bảng 56px, nút chính 38px, nút nhỏ 34px, ô nhập 42px (SRC-157#L30, SRC-157#L33; thay SRC-149#L54)
- shadow: thẻ 0 2px 10px rgb(80 50 20 / 8%); popup 0 14px 40px rgb(80 50 20 / 18%); nút Soạn thư 0 3px 10px rgb(150 80 40 / 18%) (SRC-157#L24; SRC-156#L30; thay SRC-149#L55)
- transition: 150ms cho nền và bóng của nút, ô nhập, dòng bảng, mục điều hướng; tắt khi người dùng bật giảm chuyển động (SRC-149#L56)
- card: nội dung chính nằm trong thẻ surface bo 16 có viền border và bóng nhẹ trên nền page; mỗi thư là một thẻ riêng cách nhau 6px, thẻ cao 76px chứa một dòng (SRC-157#L30, SRC-157#L48; SRC-156#L31)
- badge: dạng pill, nền soft, chữ đậm màu, chấm tròn 6px trước chữ; mọi badge, kể cả "Đang bật", dùng trung tính surface-muted và muted (SRC-149#L58; SRC-157#L42)
- table: tiêu đề cột nền surface-muted, chữ 12 đậm; dòng đổi nền accent-soft nhạt khi hover; thanh tải 8px gradient trong cột Tải (SRC-157#L33; SRC-156#L38)
- button: chính nền primary dạng pill, chữ #ffffff; phụ nền surface-muted, chữ text, bo 10 (SRC-156#L30; thay SRC-149#L60)
- shell: thanh trên 60px nền surface, từ trái sang: ☰, logo (ảnh logo InApps gốc như SRC-149#L90; ô vuông gradient và chữ inapps trong mockup chỉ là chỗ giữ), viền dưới border, bộ chuyển ứng dụng (mục đang mở nền accent-soft dạng pill), ô tìm kiếm pill nền surface-muted, nút sáng/tối, chip tài khoản có avatar; không còn dải brand-gradient 2px (SRC-156#L28; thay SRC-149#L61)
- nav w1280: sidebar 220px nền page, nút Soạn thư dạng pill primary 46px, mục thư mục có ô icon 28px bo 9 mang màu category, mục đang chọn nền accent-soft, không bóng (SRC-157#L45); từ 1040 trở lên Thư là ba cột: sidebar, danh sách 380px, khung đọc; từ 768 đến 1039 Thư là sidebar 220px và một cột nội dung (danh sách, mở thư thì khung đọc thay danh sách, quay lại bằng nút Quay lại; đề xuất: Claude, suy ra từ ngưỡng 1040 của SRC-157#L51); Quản trị là hai cột; khung đọc trống có hình minh họa phong bì và lời "Chọn một thư để đọc" (SRC-156#L29, SRC-156#L32; thay SRC-149#L62)
- nav w375: một cột; thanh trên 56px; thanh điều hướng dưới 60px ba mục (Hộp thư, Lịch, Drive; thêm Quản trị cho admin như SRC-149#L63) mục đang chọn là viên thuốc accent-soft sau icon; FAB 56px bo 20 nổi góc phải dưới; toast Hoàn tác nằm trên thanh dưới, chừa chỗ cho FAB (SRC-156#L44, SRC-156#L45, SRC-156#L46; thay SRC-149#L63)
- loading: skeleton 5 thẻ thư, cao bằng row-height (SRC-149#L64)
- empty: câu giải thích ngắn theo view kèm hình minh họa, không nút (SRC-157#L24; thay SRC-149#L65)
- error: banner trên danh sách, nền danger-soft, giữ dữ liệu đã tải, có nút Thử lại (SRC-149#L66)
- long: tiêu đề và snippet cắt một dòng (ở w1280 chung một dòng, thời gian ở cuối, SRC-157#L48), tên người gửi tối đa ba rồi "+N" (SRC-149#L67)
- scope: chỉ phần nhìn; hành vi, nút, cột và dữ liệu của mọi SPEC giữ nguyên, trừ chiều cao hàng thư và dòng bảng (SRC-157#L30, SRC-157#L33; thay SRC-149#L68)

Quyết định đã chốt:
- theme: sáng, tối, theo hệ thống; mặc định theo hệ thống, lựa chọn nhớ trên trình duyệt (SRC-149#L71)
- font-source: tải từ Google Fonts (SRC-149#L72)
- font-subset-check: css2 của Plus Jakarta Sans có khối vietnamese phủ U+1EA0-1EF9 (SRC-149#L73)
- icon: lucide-react (SRC-149#L74)

## Chế độ tối
Cùng tên token với chế độ sáng; chỉ đổi giá trị màu và bỏ bóng của nút (SRC-157#L27).
- page: #191614 (SRC-157#L27)
- surface: #232019 (SRC-157#L27)
- surface-muted: #2c2822 (SRC-157#L27)
- text: #f1ebe4; tương phản 13.7 trên surface (SRC-157#L27; đề xuất: Claude)
- muted: #b0a69b; tương phản 6.8 trên surface, 7.5 trên page (SRC-157#L27; đề xuất: Claude)
- border: #3b352d (SRC-157#L27)
- primary: #b9795a, hover #c58767; nền nút chính, chữ #1c120d; tương phản 5.2, hover 6.2 (SRC-157#L27; đề xuất: Claude, màu đất nung thay cam sáng)
- accent: #dcb8a4, hover #e8c9b8; link và chữ đậm của thư chưa đọc; tương phản 8.9 trên surface, 9.8 trên page (SRC-157#L27; đề xuất: Claude)
- accent-soft: #33261f nền, #dcb8a4 chữ; tương phản 8.0 (SRC-157#L27; đề xuất: Claude)
- category: Inbox nền #33261f chữ #dcb8a4; các thư mục và chip khác nền #2b2723 chữ #b3a99e; tương phản 6.4 (SRC-157#L27; đề xuất: Claude)
- avatar: cùng năm tông của chế độ sáng, giảm bão hòa 40%, chữ cái đầu #2a2420; tương phản từ 5.2 (SRC-157#L27; đề xuất: Claude)
- danger: #d9867b; danger-soft #38221f nền, #e3aaa1 chữ; tương phản 7.4 (SRC-157#L27; đề xuất: Claude)
- badge-neutral: nền surface-muted #2c2822, chữ muted #b0a69b cho mọi badge kể cả "Đang bật"; tương phản 6.1 (SRC-157#L42; đề xuất: Claude)
- focus: viền primary kèm vòng 0 0 0 4px rgb(185 121 90 / 40%) (SRC-157#L27)
- logo: giữ ảnh logo gốc, đặt trên nền surface, không đảo màu; ô logo giảm bão hòa 40% (SRC-149#L90; SRC-157#L27)
- shadow: thẻ 0 2px 10px rgb(0 0 0 / 35%); popup 0 14px 40px rgb(0 0 0 / 55%) (SRC-157#L27; thay SRC-149#L91)
