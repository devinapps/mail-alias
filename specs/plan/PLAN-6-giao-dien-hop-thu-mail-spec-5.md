---
id: PLAN-6
title: Giao diện hộp thư mail (SPEC-5)
version: 0.1.0
status: draft
owner: HoaNguyen
parent: [SPEC-5@1.3.1]
supersedes:
approved_by:
approved_at:
approved_hash:
---

# PLAN-6: Giao diện hộp thư mail (SPEC-5)

<!-- Skyline PLAN: how and in which order. A working document: never approved, edit it freely as the work evolves. The checker still requires an RZ row for every rule and a DM row for every data field of the SPEC (unless a DSN holds them), a task for every acceptance criterion, and the owner's words (SRC) behind every decision. -->

## 1. Scope

Dựng giao diện cho khung ứng dụng mail, danh sách thư và màn hình hội thoại theo design system hướng A (SRC-39), chỉ đổi tệp giao diện trong `apps/web` và e2e; không đổi API hay hành vi của SPEC-3 (SPEC-5/ASM-01).

## 2. Components

| Code | Component | Change | Path |
| --- | --- | --- | --- |
| CMP-01 | Token, font và nền | thêm | apps/web/src/styles/tokens.css, apps/web/src/styles/base.css |
| CMP-02 | Thành phần dùng chung Button, Skeleton, EmptyState, ErrorBanner | thêm | apps/web/src/ui/ |
| CMP-03 | Khung ứng dụng mail | sửa | apps/web/src/mail/MailLayout.tsx, apps/web/src/mail/mail-layout.css |
| CMP-04 | Màn hình danh sách thư | sửa | apps/web/src/mail/ThreadListScreen.tsx, apps/web/src/mail/thread-list.css |
| CMP-05 | Dòng thư | sửa | apps/web/src/mail/ThreadRow.tsx, apps/web/src/mail/thread-row.css |
| CMP-06 | Màn hình hội thoại | sửa | apps/web/src/mail/ConversationScreen.tsx, apps/web/src/mail/MessageCard.tsx, apps/web/src/mail/conversation.css |
| CMP-07 | Kiểm e2e giao diện theo hai bề rộng | thêm | e2e/mail-ui.spec.ts, e2e/support/mock-api.ts |
| CMP-08 | Thanh phiên (header) | sửa | apps/web/src/auth/RequireSession.tsx, apps/web/src/auth/session-bar.css, apps/web/src/i18n/vi.ts |

## 3. Data mapping

| Code | Spec field | Storage | Notes |
| --- | --- | --- | --- |
| DM-01 | SPEC-5/DF-01 | CSS của dòng thư (`thread-row.css`): `overflow: hidden; text-overflow: ellipsis; white-space: nowrap` cho tiêu đề và snippet | Không lưu dữ liệu; chỉ cách hiển thị |

## 4. Interfaces

| Code | Operation | Input | Output | Errors | Covers |
| --- | --- | --- | --- | --- | --- |

## 5. Rule realization

| Code | Spec rule | Component | Enforcement |
| --- | --- | --- | --- |
| RZ-01 | SPEC-5/R-01 | CMP-03 | CSS media query tại 768px: từ 768px trở lên sidebar trái chứa năm view và ô tìm kiếm trên cùng; dưới 768px thanh dưới cố định chứa năm view và nút Soạn thư nổi |
| RZ-02 | SPEC-5/R-02 | CMP-02, CMP-04 | ThreadListScreen chọn đúng một nhánh theo bảng quyết định của SPEC-5/R-02: Skeleton năm dòng, ErrorBanner với nút Thử lại, EmptyState theo view, hoặc danh sách; lỗi tải thêm giữ các dòng đã tải |
| RZ-03 | SPEC-5/R-03 | CMP-05 | CSS cắt tiêu đề và snippet một dòng; ghép "+N" người gửi giữ nguyên logic hiện có |
| RZ-04 | SPEC-5/R-04 | CMP-01 | Biến CSS trong tokens.css, chỉ `color-scheme: light`, font Plus Jakarta Sans qua `<link>` Google Fonts trong index.html với fallback system-ui, cỡ chữ thân 14px trở lên |
| RZ-05 | SPEC-5/R-05 | CMP-01 | Test đơn vị tính tỷ lệ tương phản của mọi cặp chữ và nền trong tokens.css, fail khi dưới 4.5 |
| RZ-06 | SPEC-5/R-06 | CMP-01, CMP-03 | `min-width: 0` cho vùng nội dung, `overflow-wrap: anywhere` cho chữ dài; e2e đo `scrollWidth` của trang |
| RZ-07 | SPEC-5/R-07 | CMP-02, CMP-06 | ConversationScreen dùng Skeleton, ErrorBanner và token của CMP-01 |
| RZ-08 | SPEC-5/R-08 | CMP-04 | Nút Load more đặt cuối danh sách, dùng Button của CMP-02 |
| RZ-09 | SPEC-5/R-09 | CMP-08 | RequireSession dựng `<header className="session-bar">` với tên ứng dụng (`strings.appName`), tên hiển thị cắt một dòng, liên kết Lịch sử bảo mật và LogoutButton; CSS dùng token, `min-width: 0` cho tên, hàng không xuống dòng ở 375; thông báo lỗi đăng xuất nằm dưới thanh |
| RZ-10 | SPEC-5/R-10 | CMP-03 | `compose.css` mới, lớp `compose-card` trên `<section>` của ComposeScreen: thẻ dùng token, nhãn `display: block` phía trên ô, ô `width: 100%` viền `--border` bo 8px `min-height: 40px`, textarea `min-height: 240px`, focus viền `--accent`, fieldset viền `--border` bo 8px, nút gửi dùng Button biến thể primary; giữ nguyên chữ và logic của ComposeScreen |
| RZ-11 | SPEC-5/R-11 | CMP-02 | ThreadRow: cả `li` bắt sự kiện bấm và Enter, điều hướng tới hội thoại; `tabIndex=0`, vai trò link; nút "Chuyển vào Trash" chặn lan sự kiện; tiêu đề là `span` cùng màu #0f172a của dòng, không còn `Link` |
| RZ-12 | SPEC-5/R-12 | CMP-02 | MailLayout: ô "Tìm thư" là `input type=search` trong `form role=search`; Enter với từ khóa đã cắt dấu cách khác rỗng thì điều hướng `/mail/search?q=`; SearchScreen đọc `q` từ URL, không còn form riêng, tiêu đề "Kết quả cho "<q>""; đổi view thì ô trống |
| RZ-13 | SPEC-5/R-13 | CMP-02 | MessageCard: ba liên kết Reply, Reply all, Forward chuyển thành `Button` (Reply `variant=primary`) ở cuối `message-card-body`, điều hướng tới `/mail/compose/:id?mode=` như cũ |
| RZ-14 | SPEC-5/R-14 | CMP-02 | MessageCard: lưới thẻ tệp dưới nội dung; bấm "Tải về" hay thẻ thì gọi `POST /api/mail/messages/:messageId/attachments/:attachmentId/link` (PLAN-4/TK-43) rồi điều hướng trình duyệt tới link trả về để tải; lỗi thì dòng lỗi trong thẻ |
| RZ-15 | SPEC-5/R-15 | CMP-02 | IconButton dùng Button với `aria-label` và `title` là tên nút, nội dung là SVG nội tuyến 18px `stroke="currentColor"` `stroke-width="2"` (MailIcon); ThreadRow và thanh trên ConversationScreen dùng IconButton |
| RZ-16 | SPEC-5/R-16 | CMP-02 | `.message-card-footer` bọc phần đính kèm và hàng nút: `border-top: 1px solid var(--border)`, `margin-top` và `padding-top` 12px (tổng 24px), hàng nút `margin-top` 16px, `gap` 8px |
| RZ-17 | SPEC-5/R-09 | CMP-02 | SessionBar: `Link` tới /inbox (alias) hay /admin (admin) bọc `img` src logo inapps.net, `alt="InApps"`, cao 24px |
| RZ-18 | SPEC-5/R-09 | CMP-02 | SessionBar: AccountMenu là nút `aria-haspopup="menu"` `aria-expanded` mở `role="menu"` với ba `role="menuitem"`; đóng khi bấm ngoài (mousedown trên document), Esc (trả tiêu điểm về nút) hay chọn mục; lỗi đăng xuất vẫn hiện dưới thanh |
| RZ-19 | SPEC-5/R-17 | CMP-02 | `AppShell`: lưới CSS ba cột (cột icon cố định hẹp, cột menu, nội dung) dưới thanh trên; trạng thái cột menu (hiện/ẩn) giữ trong state của khung; dưới 768px cột icon và cột menu ẩn, nút ☰ mở ngăn kéo `role="dialog"` chứa `AppNav` và menu, đóng khi chọn mục, bấm nền hay Esc; ô tìm là prop do từng ứng dụng truyền (Hộp thư, Drive), Lịch không truyền |

## 6. Decisions

| Code | Question | Options | Chosen | Source |
| --- | --- | --- | --- | --- |
| DEC-01 | Cách viết style cho web | CSS thuần với biến CSS; Tailwind CSS | CSS thuần với biến CSS, không thêm dependency | SRC-28#L16 |
| DEC-02 | Chữ của câu giải thích khi danh sách rỗng | Owner cung cấp; Claude viết rồi owner xem lại | Claude viết, owner xem lại khi duyệt giao diện: Inbox "Hộp thư đến trống. Thư mới gửi tới alias của bạn sẽ hiện ở đây."; Sent "Bạn chưa gửi thư nào."; Spam "Không có thư rác."; Trash "Thùng rác trống. Thư đã xóa được giữ 30 ngày."; Imported "Chưa có thư nào được nhập vào." | SRC-28#L18 |

## 7. Tasks

| Done | Code | Task | Covers | Files | Depends |
| --- | --- | --- | --- | --- | --- |
| [x] | TK-01 | Token hướng A, font Plus Jakarta Sans và nền CSS; test tương phản | SPEC-5/AC-13, SPEC-5/AC-14, SPEC-5/AC-18 | apps/web/index.html, apps/web/src/styles/tokens.css, apps/web/src/styles/base.css, apps/web/src/main.tsx, apps/web/src/styles/tokens.test.ts | |
| [x] | TK-02 | Thành phần dùng chung Button, Skeleton, EmptyState, ErrorBanner | PLAN-6/CMP-02 | apps/web/src/ui/Button.tsx, apps/web/src/ui/Skeleton.tsx, apps/web/src/ui/EmptyState.tsx, apps/web/src/ui/ErrorBanner.tsx, apps/web/src/ui/ui.css, apps/web/src/ui/ui.test.tsx | TK-01 |
| [x] | TK-03 | Khung ứng dụng: sidebar 1280, thanh dưới 375, ô tìm kiếm, nút Soạn thư; thông báo admin; e2e giả API và bề rộng 375 | SPEC-5/AC-01, SPEC-5/AC-02, SPEC-5/AC-03, SPEC-5/AC-19 | apps/web/src/mail/MailLayout.tsx, apps/web/src/mail/mail-layout.css, apps/web/src/mail/MailLayout.test.tsx, e2e/mail-ui.spec.ts, e2e/support/mock-api.ts, playwright.config.ts, .gitignore | TK-02 |
| [x] | TK-04 | Danh sách thư: skeleton, rỗng theo view, banner lỗi, Thử lại, lỗi tải thêm, Load more, đổi view | SPEC-5/AC-04, SPEC-5/AC-05, SPEC-5/AC-06, SPEC-5/AC-07, SPEC-5/AC-08, SPEC-5/AC-09, SPEC-5/AC-10, SPEC-5/AC-12 | apps/web/src/mail/ThreadListScreen.tsx, apps/web/src/mail/ThreadListScreen.test.tsx, apps/web/src/mail/thread-list-state.ts, apps/web/src/mail/thread-list-state.test.ts, apps/web/src/mail/thread-list.css, e2e/mail-ui.spec.ts, e2e/support/mock-api.ts | TK-03 |
| [x] | TK-05 | Dòng thư: cắt một dòng, ba tên người gửi rồi "+N", dấu chưa đọc theo token | SPEC-5/AC-11, SPEC-5/AC-17 | apps/web/src/mail/ThreadRow.tsx, apps/web/src/mail/ThreadRow.test.tsx, apps/web/src/mail/thread-row.css, e2e/mail-ui.spec.ts | TK-04 |
| [x] | TK-06 | Màn hình hội thoại: skeleton, banner lỗi, thư theo token | SPEC-5/AC-16 | apps/web/src/mail/ConversationScreen.tsx, apps/web/src/mail/ConversationScreen.test.tsx, apps/web/src/mail/MessageCard.tsx, apps/web/src/mail/conversation.css, e2e/mail-ui.spec.ts | TK-05 |
| [x] | TK-07 | Kiểm không cuộn ngang ở 375 và 1280 trên mọi view | SPEC-5/AC-15 | e2e/mail-ui.spec.ts, e2e/support/mock-api.ts, .skyline/config.json | TK-06 |
| [x] | TK-08 | Thanh phiên: tên ứng dụng, tên hiển thị cắt một dòng, liên kết, nút Đăng xuất; lỗi đăng xuất dưới thanh | SPEC-5/AC-20, SPEC-5/AC-21, SPEC-5/AC-22, SPEC-5/AC-23 | apps/web/src/auth/RequireSession.tsx, apps/web/src/auth/RequireSession.test.tsx, apps/web/src/auth/session-bar.css, apps/web/src/i18n/vi.ts, e2e/mail-ui.spec.ts | TK-07 |
| [x] | TK-09 | Đổi token viền thành #e2e8f0 và nền nhạt thành #f1f5f9 theo SRC-62#L36, SRC-62#L45 | SPEC-5/AC-20 | apps/web/src/styles/tokens.css, apps/web/src/styles/tokens.test.ts, e2e/mail-ui.spec.ts | TK-08 |
| [x] | TK-10 | Giao diện màn soạn thư: thẻ, nhãn trên ô, ô rộng bằng form, focus, khối đính kèm, nút gửi; không cuộn ngang ở 375 | SPEC-5/AC-24, SPEC-5/AC-25, SPEC-5/AC-26, SPEC-5/AC-27 | apps/web/src/mail/ComposeScreen.tsx, apps/web/src/mail/compose.css, e2e/mail-ui.spec.ts, e2e/support/mock-api.ts | TK-09 |
| [x] | TK-11 | Bấm cả dòng thư mở hội thoại, tiêu đề không còn kiểu link, Tab rồi Enter mở; ô "Tìm thư" nhập tại chỗ, Enter tìm, màn kết quả không có form thứ hai, đổi view thì ô trống (SPEC-5/R-11, SPEC-5/R-12) | SPEC-5/AC-28, SPEC-5/AC-29, SPEC-5/AC-30, SPEC-5/AC-31, SPEC-5/AC-32, SPEC-5/AC-33, SPEC-5/AC-34 | apps/web/src/mail/ThreadRow.tsx, apps/web/src/mail/ThreadRow.test.tsx, apps/web/src/mail/MailLayout.tsx, apps/web/src/mail/MailLayout.test.tsx, apps/web/src/mail/SearchScreen.tsx, apps/web/src/mail/SearchScreen.test.tsx, apps/web/src/mail/mail-layout.css, apps/web/src/mail/thread-row.css, apps/web/src/i18n/vi.ts, e2e/mail-ui.spec.ts | TK-10 |
| [x] | TK-12 | Ba nút Reply, Reply all, Forward ở cuối thư đang mở thay cho liên kết chữ (SPEC-5/R-13) | SPEC-5/AC-35, SPEC-5/AC-36 | apps/web/src/mail/MessageCard.tsx, apps/web/src/mail/ConversationScreen.test.tsx, apps/web/src/mail/conversation.css, e2e/mail-ui.spec.ts | TK-11 |
| [x] | TK-13 | Thẻ tệp đính kèm có biểu tượng theo loại, tên, kích thước, nút "Tải về"; bấm nút hay thẻ thì tải qua link ký của PLAN-4/TK-43; lỗi thì báo trong thẻ (SPEC-5/R-14) | SPEC-5/AC-37, SPEC-5/AC-38, SPEC-5/AC-39 | apps/web/src/mail/MessageCard.tsx, apps/web/src/mail/AttachmentCard.tsx, apps/web/src/mail/api.ts, apps/web/src/mail/conversation-state.ts, apps/web/src/mail/conversation.css, apps/web/src/mail/ConversationScreen.test.tsx, e2e/mail-ui.spec.ts | TK-12 |
| [x] | TK-14 | Nút thao tác dạng icon ở thanh trên hội thoại và dòng thư; đường kẻ và lề tách phần cuối thư (SPEC-5/R-15, SPEC-5/R-16) | SPEC-5/AC-40, SPEC-5/AC-41, SPEC-5/AC-42, SPEC-5/AC-43 | apps/web/src/ui/IconButton.tsx, apps/web/src/ui/ui.css, apps/web/src/mail/MailIcon.tsx, apps/web/src/mail/ThreadRow.tsx, apps/web/src/mail/ConversationScreen.tsx, apps/web/src/mail/MessageCard.tsx, apps/web/src/mail/conversation.css, apps/web/src/mail/thread-row.css, apps/web/src/mail/ThreadRow.test.tsx, apps/web/src/mail/ConversationScreen.test.tsx, apps/web/src/mail/ThreadListScreen.test.tsx, e2e/mail-ui.spec.ts | TK-13 |
| [x] | TK-15 | Logo InApps ở thanh phiên thay chữ "Mail Alias"; bấm về /inbox hay /admin theo vai trò (SPEC-5/R-09) | SPEC-5/AC-20, SPEC-5/AC-44 | apps/web/src/auth/RequireSession.tsx, apps/web/src/auth/session-bar.css, apps/web/src/auth/RequireSession.test.tsx, apps/web/src/i18n/vi.ts, e2e/mail-ui.spec.ts, e2e/web-shell.spec.ts | TK-14 |
| [x] | TK-16 | Menu tài khoản ở thanh phiên: nút tên và "▾" mở menu Đổi mật khẩu, Lịch sử bảo mật, Đăng xuất; đóng khi bấm ngoài, Esc hay chọn mục (SPEC-5/R-09) | SPEC-5/AC-20, SPEC-5/AC-21, SPEC-5/AC-22, SPEC-5/AC-23, SPEC-5/AC-45, SPEC-5/AC-46, SPEC-5/AC-47 | apps/web/src/auth/RequireSession.tsx, apps/web/src/auth/AccountMenu.tsx, apps/web/src/auth/session-bar.css, apps/web/src/auth/RequireSession.test.tsx, apps/web/src/i18n/vi.ts, e2e/mail-ui.spec.ts, e2e/admin-ui.spec.ts | TK-15 |
| [x] | TK-17 | Khung chung ba ứng dụng (SRC-60#L22, SRC-60#L27, SRC-60#L31): component `AppNav` (Hộp thư, Lịch, Drive) có icon lucide-react, đặt ở thanh bên của khung hộp thư thay cho hai link Lịch, Drive hiện có; năm view thư có icon (SRC-39 nav w1280); thêm dependency lucide-react (owner chọn ở SRC-60#L31); test đỏ: 'SPEC-5/AC-01' sidebar năm view có icon, AppNav có ba mục, mục đang mở có aria-current | SPEC-5/AC-01 | apps/web/package.json, pnpm-lock.yaml, apps/web/src/ui/AppNav.tsx, apps/web/src/ui/AppNav.test.tsx, apps/web/src/ui/ui.css, apps/web/src/mail/MailLayout.tsx, apps/web/src/mail/MailLayout.test.tsx, apps/web/src/mail/mail-layout.css | TK-16 |
| [x] | TK-18 | Danh sách và đọc thư theo SRC-60#L23, SRC-60#L27: dòng thư chưa đọc chữ đậm nền surface, đã đọc nền page; tiêu đề đậm và snippet muted trên một dòng; nút xóa chỉ hiện khi rê chuột hoặc focus trong dòng (vẫn bấm được bằng bàn phím); màn đọc thư có nút quay lại danh sách của view, tiêu đề cỡ 20; test đỏ: 'SPEC-5/AC-11' dòng chưa đọc có lớp đậm, tiêu đề và snippet một dòng; nút quay lại về view | SPEC-5/AC-11 | apps/web/src/mail/ThreadRow.tsx, apps/web/src/mail/ThreadRow.test.tsx, apps/web/src/mail/thread-row.css, apps/web/src/mail/ConversationScreen.tsx, apps/web/src/mail/ConversationScreen.test.tsx, apps/web/src/mail/conversation.css, e2e/mail-ui.spec.ts | TK-17 |
| [x] | TK-19 | Bảng màu theo SRC-62 (Hướng B, SRC-61#L26): tokens.css đổi surface-muted #f0f0f0, text #2b2c2c, muted #5c5d5d, accent #c93f1a, danger #b91c1c, border #e5e5e5, thêm --page #f7f7f7, --primary #3f4040 (hover #2b2c2c), --accent-soft #fff4ed/--accent-soft-text #9a3412, --danger-soft; nút chính dùng --primary; thay mọi mã màu viết thẳng của hướng cũ (#2563eb, #1d4ed8, #eff6ff, #f8fafc, rgb(37 99 235 / 20%)...) trong CSS web bằng token; cập nhật test kiểm màu ở unit và e2e; test đỏ: 'SPEC-5/AC-13' token mới và tương phản, 'SPEC-5/AC-14' chữ chính và phụ trên nền surface đạt 4.5 | SPEC-5/AC-13, SPEC-5/AC-14 | apps/web/src/styles/tokens.css, apps/web/src/styles/tokens.test.ts, apps/web/src/ui/ui.css, apps/web/src/calendar/calendar.css, apps/web/src/mail/thread-row.css, apps/web/src/mail/mail-layout.css, apps/web/src/mail/conversation.css, apps/web/src/mail/compose.css, apps/web/src/admin/hubs/hubs.css, apps/web/src/drive/drive.css, apps/web/src/auth/session-bar.css, apps/web/src/auth/auth-form.css, apps/web/src/auth/reset-notices.css, apps/web/src/auth/security-history.css, apps/web/src/admin/accounts/dialogs.css, apps/web/src/admin/accounts/accounts.css, e2e/admin-ui.spec.ts, e2e/mail-ui.spec.ts, e2e/auth-ui.spec.ts | TK-18 |
| [x] | TK-20 | Nút tạo nằm dưới mục ứng dụng của nó trong thanh bên (SRC-61#L24): "Soạn thư" dưới mục Hộp thư, trước năm view; "New" dưới mục Drive, trước My Drive; "Tạo sự kiện" dưới mục Lịch; dùng `children` của AppNav; thanh dưới 375 giữ nút nổi Soạn thư (SPEC-5/AC-02) và nút nổi Tạo sự kiện; test đỏ: 'SPEC-5/AC-01' nút Soạn thư nằm trong khối ứng dụng ngay sau mục Hộp thư | SPEC-5/AC-01 | apps/web/src/mail/MailLayout.tsx, apps/web/src/mail/MailLayout.test.tsx, apps/web/src/mail/mail-layout.css, apps/web/src/drive/DriveScreen.tsx, apps/web/src/drive/DriveScreen.test.tsx, apps/web/src/drive/drive.css, apps/web/src/calendar/CalendarScreen.tsx, apps/web/src/calendar/CalendarScreen.test.tsx, apps/web/src/calendar/calendar.css, apps/web/src/ui/ui.css, e2e/mail-ui.spec.ts | TK-19 |
| [x] | TK-21 | Bố cục ba cột kiểu Gmail (SRC-72#L18): component khung chung `AppShell` (thanh trên có nút ☰, logo, ô tìm của ứng dụng đang mở, menu tài khoản; cột icon Hộp thư, Lịch, Drive có nhãn nhỏ và tooltip; cột menu nhận `children` gồm nút tạo và view; cột nội dung); `AppNav` thành cột icon; Hộp thư, Lịch, Drive dùng `AppShell` thay thanh bên hiện có; nút ☰ ẩn hay hiện cột menu ở 1280, mở ngăn kéo ở 375 (đóng khi chọn mục); bỏ thanh dưới năm view và nút nổi Soạn thư, Tạo sự kiện; ô "Tìm thư" và ô tìm Drive chuyển lên thanh trên, giữ hành vi; Lịch không có ô tìm; giữ nguyên chữ; test đỏ: 'SPEC-5/AC-48' đến 'SPEC-5/AC-53', sửa 'SPEC-5/AC-01', 'SPEC-5/AC-02', 'SPEC-5/AC-19'; ảnh chụp e2e ở 1280 và 375 | SPEC-5/AC-48, SPEC-5/AC-49, SPEC-5/AC-50, SPEC-5/AC-51, SPEC-5/AC-52, SPEC-5/AC-53, SPEC-5/AC-54, SPEC-5/AC-55, SPEC-5/AC-56, SPEC-5/AC-57, SPEC-5/AC-58, SPEC-5/AC-01, SPEC-5/AC-02, SPEC-5/AC-03, SPEC-5/AC-19, SPEC-5/AC-20 | apps/web/src/ui/AppShell.tsx, apps/web/src/ui/AppShell.test.tsx, apps/web/src/ui/AppNav.tsx, apps/web/src/ui/AppNav.test.tsx, apps/web/src/ui/ui.css, apps/web/src/mail/MailLayout.tsx, apps/web/src/mail/MailLayout.test.tsx, apps/web/src/mail/mail-layout.css, apps/web/src/drive/DriveScreen.tsx, apps/web/src/drive/DriveScreen.test.tsx, apps/web/src/drive/drive.css, apps/web/src/calendar/CalendarScreen.tsx, apps/web/src/calendar/CalendarScreen.test.tsx, apps/web/src/calendar/calendar.css, apps/web/src/auth/RequireSession.tsx, apps/web/src/auth/RequireSession.test.tsx, apps/web/src/auth/ChangePasswordPage.tsx, apps/web/src/auth/SecurityHistoryPage.tsx, apps/web/src/auth/ResetNotices.tsx, e2e/mail-ui.spec.ts, e2e/web-shell.spec.ts, e2e/auth-ui.spec.ts | TK-20 |
| [x] | TK-22 | Đồng nhất kiểu ba ứng dụng trong khung ba cột (SRC-73#L18, SRC-73#L19): nút tạo ở đầu cột menu cùng một kiểu cho cả ba ứng dụng: viên thuốc nền tối có icon "+" trước chữ ("Soạn thư", "Tạo sự kiện", "New"; giữ nguyên chữ); nền và kiểu danh sách của cột nội dung Hộp thư, Lịch và Drive cùng một kiểu (cùng nền trang, cùng khung bảng hay danh sách, cùng tiêu đề); ô tìm ở thanh trên bắt đầu thẳng mép trái cột nội dung khi cột menu hiện (328px, sau cột icon 72px và cột menu 256px) và giữ nguyên vị trí đó khi cột menu thu gọn như Gmail, vì thanh trên còn ☰ và logo (SPEC-5/R-09); ở 375 giữ hàng thứ hai của SPEC-5/R-12; nút ☰ nằm ngay bên phải logo (SRC-73#L22, SPEC-5/R-09); test đỏ (thêm khẳng định vào test của AC đã có, theo SRC-73): SPEC-5/AC-48 (mép trái ô tìm bằng mép trái cột nội dung ở 1280 khi cột menu hiện), SPEC-5/AC-49 (nút tạo của ba ứng dụng cùng kiểu và cùng icon "+"); ảnh chụp e2e ở 1280 và 375 | SPEC-5/AC-48, SPEC-5/AC-49, SPEC-5/AC-20 | apps/web/src/auth/RequireSession.tsx, apps/web/src/auth/RequireSession.test.tsx, apps/web/src/auth/session-bar.css, apps/web/src/ui/AppShell.tsx, apps/web/src/ui/AppShell.test.tsx, apps/web/src/ui/ui.css, apps/web/src/mail/MailLayout.tsx, apps/web/src/mail/mail-layout.css, apps/web/src/mail/thread-row.css, apps/web/src/drive/DriveScreen.tsx, apps/web/src/drive/drive.css, apps/web/src/calendar/CalendarScreen.tsx, apps/web/src/calendar/calendar.css, e2e/mail-ui.spec.ts | TK-21 |
| [ ] | TK-23 | (đã chuẩn bị mã, chờ duyệt SRC-75) Bỏ tiêu đề "Hộp thư" và tên view trên danh sách thư (SRC-75#L18): cột nội dung Hộp thư bắt đầu ngay bằng danh sách; tiêu đề h1 "Hộp thư" và h2 tên view vẫn có trong trang cho trình đọc màn hình nhưng không hiện (lớp `ui-visually-hidden`); tiêu đề kết quả tìm và màn soạn thư, hội thoại giữ nguyên; test đỏ: SPEC-5/AC-48 (ở /inbox không có tiêu đề nào hiện phía trên danh sách, danh sách bắt đầu ngay dưới thanh trên) | SPEC-5/AC-48 | apps/web/src/mail/MailLayout.tsx, apps/web/src/mail/MailLayout.test.tsx, apps/web/src/mail/mail-routes.tsx, e2e/mail-ui.spec.ts | TK-22 |

## 8. Notes

- Repo chưa khai `lanes`, nên PLAN chạy một luồng; mọi task chạm `apps/web` và `e2e` (SPEC-5/ASM-01 kiểm bằng cột Files: không tệp nào của `apps/api`).
- Các task TK-03 tới TK-07 cùng sửa `e2e/mail-ui.spec.ts`, nên chạy lần lượt, không chạy song song.
- Không có CSP trong cấu hình hiện có (`infra`, `apps/api/src`, `apps/web/index.html`), nên font từ Google Fonts tải được; nếu sau này thêm CSP phải cho phép `fonts.googleapis.com` và `fonts.gstatic.com`.
- Chuỗi hiện có "Đang tải…" và "Không có hội thoại nào." giữ làm chữ cho trình đọc màn hình của skeleton và cho view không có chữ riêng, để test cũ vẫn đúng.
- Chữ trạng thái rỗng theo view ở DEC-02 là đề xuất của Claude, chờ owner xem khi duyệt giao diện.
- TK-03: SPEC-5/AC-03 và SPEC-5/AC-19 được kiểm theo bản sửa SPEC-5 0.1.1 (admin bị guard chuyển về /admin; thông báo chỉ hiện khi API mail trả 403), chờ owner duyệt bản sửa; bản 0.1.0 đang hiệu lực còn viết khác và sai so với hành vi đã duyệt của SPEC-3.
- TK-03: ô tìm kiếm là liên kết tới /mail/search dạng ô (không thêm ô nhập), vì thêm ô nhập đổi hành vi tìm kiếm của SPEC-3.
- TK-03: hai `test.skip` trong e2e/mail-ui.spec.ts chỉ chọn bề rộng (SPEC-5/AC-01 chạy ở w1280, SPEC-5/AC-02 ở w375), cùng cách với e2e/mail-perf.spec.ts.
- Còn lại ngoài Files của PLAN này: thanh phiên (tên, Lịch sử bảo mật, Đăng xuất) do `auth/RequireSession.tsx` dựng vẫn chưa có style; sẽ thấy ở đầu mọi màn hình trong ảnh chụp và cần một task riêng.
- TK-04: e2e/support/mock-api.ts được sửa để bộ giả danh sách thư trả lời bất đồng bộ (chờ một cổng), cần cho kiểm skeleton của SPEC-5/AC-04 và SPEC-5/AC-10.
- TK-04: SPEC-5/AC-08 được kiểm theo bản sửa 0.1.1: lỗi Load more hiện banner có Thử lại thay chỗ nút Load more (hành vi SPEC-3/R-09 đã duyệt).
- TK-04: chữ rỗng theo view (DEC-02) đặt ở `threadListStrings.emptyByView`; chuỗi `empty` cũ được thay.
- TK-05: dấu chưa đọc và chữ đậm của hội thoại chưa đọc chuyển từ style trực tiếp sang thuộc tính `data-unread` và CSS; nút thao tác của dòng dùng Button của CMP-02.
- TK-06: hội thoại không tìm thấy (404) dùng ErrorBanner không nút; lỗi tải nội dung từng thư dùng ErrorBanner có Thử lại; các route e2e của hội thoại đặt ngay trong e2e/mail-ui.spec.ts, không thêm vào mock-api.ts.
- TK-07: e2e/support/mock-api.ts thêm trường recipients và moreRecipients cho dòng thư giả (view Sent hiện người nhận), nên được thêm vào Files của task.
- Sau code-review: dòng thư ở 768px làm hai cột tiêu đề và snippet co về 0 (thấy qua e2e đo bề rộng tiêu đề), sửa bằng bố cục dọc dưới 1100px (TK-05). `e2e/web-shell.spec.ts` fail cả trên commit trước PLAN-6 (kiểm bằng build của commit gốc), nên không do PLAN-6; cần một task riêng sửa test hoặc giả phiên.
- TK-07: `.skyline/config.json` thêm `e2e` vào `testDirs` theo xác nhận của owner, để máy kiểm quét test e2e của các AC SPEC-5/AC-02, SPEC-5/AC-10, SPEC-5/AC-15 và SPEC-5/AC-19 (bốn AC chỉ có test e2e).
- TK-08: thanh phiên dùng `data-session-part` để test nhận từng phần; SPEC-5/AC-21 chỉ kiểm ở 375 vì ở 1280 tên 80 ký tự còn đủ chỗ. Thông báo đăng xuất lỗi chuyển ra ngoài `<header>` nhưng ngay sau nó (SPEC-5/AC-23).

