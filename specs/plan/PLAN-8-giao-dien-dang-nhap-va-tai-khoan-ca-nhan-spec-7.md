---
id: PLAN-8
title: Giao diện đăng nhập và tài khoản cá nhân (SPEC-7)
version: 0.1.0
status: draft
owner: HoaNguyen
parent: [SPEC-7@1.2.0]
supersedes:
approved_by:
approved_at:
approved_hash:
---

# PLAN-8: Giao diện đăng nhập và tài khoản cá nhân (SPEC-7)

<!-- Skyline PLAN: how and in which order. A working document: never approved, edit it freely as the work evolves. -->

## 1. Scope

Dựng giao diện cho đăng nhập, đổi mật khẩu, lịch sử bảo mật và khối thông báo đặt lại mật khẩu theo design system hướng A (SRC-39), dùng lại token, Button, Skeleton, EmptyState và ErrorBanner của PLAN-6. Chỉ đổi tệp giao diện trong `apps/web` và e2e; không đổi API, quyền hay chữ thông báo (SPEC-7/ASM-01).

## 2. Components

| Code | Component | Change | Path |
| --- | --- | --- | --- |
| CMP-01 | Trang đăng nhập (thẻ biểu mẫu) | sửa | apps/web/src/auth/LoginPage.tsx, apps/web/src/auth/auth-form.css |
| CMP-02 | Trang đổi mật khẩu | sửa | apps/web/src/auth/ChangePasswordPage.tsx |
| CMP-03 | Trang lịch sử bảo mật | sửa | apps/web/src/auth/SecurityHistoryPage.tsx, apps/web/src/auth/security-history.css |
| CMP-04 | Khối thông báo đặt lại mật khẩu | sửa | apps/web/src/auth/ResetNotices.tsx, apps/web/src/auth/reset-notices.css |
| CMP-05 | Kiểm e2e giao diện đăng nhập và tài khoản cá nhân | thêm | e2e/auth-ui.spec.ts, e2e/support/auth-mock.ts |

## 3. Data mapping

| Code | Spec field | Storage | Notes |
| --- | --- | --- | --- |
| DM-01 | SPEC-7/DF-01 | CSS của bảng và thẻ lịch sử bảo mật (`security-history.css`): `overflow-wrap: anywhere` cho người thực hiện | Không lưu dữ liệu; chỉ cách hiển thị |

## 4. Interfaces

| Code | Operation | Input | Output | Errors | Covers |
| --- | --- | --- | --- | --- | --- |

## 5. Rule realization

| Code | Spec rule | Component | Enforcement |
| --- | --- | --- | --- |
| RZ-01 | SPEC-7/R-01 | CMP-01 | LoginPage dựng `<main className="auth-page">` với thẻ `auth-card` rộng tối đa 400px canh giữa, nút chính toàn bề rộng; vì không nằm dưới RequireSession, trang không có thanh phiên (thanh trên của shell). Bản 0.6.0 (design system 1.4): thẻ bo `--radius-card` 8px, ô nhập và nút chính bo `--radius-control` 6px |
| RZ-02 | SPEC-7/R-02 | CMP-01 | Lỗi bằng ErrorBanner, thông báo thành công bằng khối `auth-notice` màu accent; nút khóa và đổi chữ khi `pending` như hiện có |
| RZ-03 | SPEC-7/R-03 | CMP-02 | ChangePasswordPage dùng `auth-card` và `auth-form.css` của CMP-01; yêu cầu đạt hay chưa đạt tô bằng `data-met`; lỗi bằng ErrorBanner; ô lỗi theo trường có `aria-invalid` và viền danger; bản 0.6.0 dùng chung bán kính 8px cho thẻ và 6px cho ô và nút như RZ-01 |
| RZ-04 | SPEC-7/R-04 | CMP-03 | SecurityHistoryPage chọn đúng một nhánh theo bảng quyết định: Skeleton, ErrorBanner có Thử lại, EmptyState hoặc bảng; dưới 768px dòng thành thẻ bằng `data-label`; bản 0.6.0 thêm hàng bảng cao `--row-height-table` 44px từ 768px |
| RZ-05 | SPEC-7/R-05 | CMP-04 | ResetNotices dựng khối nền surface-muted viền border, mỗi lần đặt lại một dòng, không có nút đóng; bản 0.6.0 đặt khối ngay dưới thanh trên 52px của shell (PLAN-6/CMP-09), ở đầu vùng nội dung |
| RZ-06 | SPEC-7/R-06 | CMP-01, CMP-02, CMP-03 | `min-width: 0`, `overflow-wrap: anywhere`, thẻ rộng 100% trong khung có lề 16px; e2e đo `scrollWidth` |
| RZ-07 | SPEC-7/R-07 | CMP-01, CMP-02, CMP-03, CMP-04 | Không đổi chuỗi trong `i18n/vi.ts`; test hiện có tiếp tục xanh |
| RZ-08 | SPEC-7/R-08 | CMP-01, CMP-02 | Các trang dùng token tối của PLAN-6/TK-41 (page, surface, border, text, primary, danger-soft, accent) qua biến CSS, không thêm màu cứng riêng cho chế độ Tối; e2e kiểm màu ở chế độ Tối |

## 6. Decisions

| Code | Question | Options | Chosen | Source |
| --- | --- | --- | --- | --- |
| DEC-01 | Cách viết style cho web | CSS thuần với biến CSS; Tailwind CSS | CSS thuần với biến CSS, không thêm dependency (như PLAN-6) | SRC-28#L16 |

## 7. Tasks

| Done | Code | Task | Covers | Files | Depends |
| --- | --- | --- | --- | --- | --- |
| [x] | TK-01 | Trang đăng nhập: thẻ giữa trang, banner lỗi, thông báo thành công, nút khóa khi gửi; API giả cho e2e | SPEC-7/AC-01, SPEC-7/AC-02, SPEC-7/AC-03, SPEC-7/AC-04, SPEC-7/AC-05 | apps/web/src/auth/LoginPage.tsx, apps/web/src/auth/LoginPage.test.tsx, apps/web/src/auth/auth-form.css, e2e/auth-ui.spec.ts, e2e/support/auth-mock.ts | |
| [x] | TK-02 | Trang đổi mật khẩu: thẻ ba ô, danh sách yêu cầu có dấu và màu, lỗi bằng banner và viền ô; chuyển về đăng nhập khi chưa có phiên | SPEC-7/AC-06, SPEC-7/AC-07, SPEC-7/AC-08, SPEC-7/AC-09, SPEC-7/AC-10, SPEC-7/AC-11, SPEC-7/AC-18 | apps/web/src/auth/ChangePasswordPage.tsx, apps/web/src/auth/ChangePasswordPage.test.tsx, apps/web/src/auth/auth-form.css, e2e/auth-ui.spec.ts, e2e/support/auth-mock.ts | TK-01 |
| [x] | TK-03 | Trang lịch sử bảo mật: skeleton, rỗng, banner lỗi, bảng và thẻ ở 375, Xem thêm | SPEC-7/AC-12, SPEC-7/AC-13, SPEC-7/AC-14, SPEC-7/AC-15, SPEC-7/AC-16 | apps/web/src/auth/SecurityHistoryPage.tsx, apps/web/src/auth/SecurityHistoryPage.test.tsx, apps/web/src/auth/security-history.css, e2e/auth-ui.spec.ts, e2e/support/auth-mock.ts | TK-02 |
| [x] | TK-04 | Khối thông báo đặt lại mật khẩu dưới thanh phiên | SPEC-7/AC-17 | apps/web/src/auth/ResetNotices.tsx, apps/web/src/auth/ResetNotices.test.tsx, apps/web/src/auth/reset-notices.css, e2e/auth-ui.spec.ts, e2e/support/auth-mock.ts | TK-03 |
| [x] | TK-05 | Khối thông báo dùng nền #f1f5f9 và viền #e2e8f0 sau PLAN-6/TK-09 (SPEC-7/R-05) | SPEC-7/AC-17 | e2e/auth-ui.spec.ts | TK-04 |
| [x] | TK-06 | Phiên không có thông báo đặt lại thì không có khối thông báo (SPEC-7/R-05 0.3.0, SRC-59); test đỏ: 'SPEC-7/AC-19' | SPEC-7/AC-19, SPEC-7/R-05 | apps/web/src/auth/ResetNotices.tsx, apps/web/src/auth/ResetNotices.test.tsx | TK-05 |
| [x] | TK-07 | Bán kính, hàng bảng 44px và khối thông báo dưới thanh trên theo design system 1.4 hướng A (SPEC-7 0.6.0): thẻ đăng nhập và đổi mật khẩu bo 8px, ô và nút bo 6px; bảng Lịch sử bảo mật có hàng cao 44px ở 1280; khối thông báo đặt lại mật khẩu nằm ngay dưới thanh trên của shell ở 1280 và ngay dưới hàng chọn view ở 375 (SPEC-7/R-05 0.7.0, SRC-153#L18; mã đã đúng thứ tự này từ PLAN-6/TK-38, việc của TK-07 là cập nhật e2e SPEC-7/AC-17 ở 375); chữ và hành vi không đổi; test đỏ: 'SPEC-7/AC-01' (thẻ bo 8px, ô và nút bo 6px, không thanh trên), 'SPEC-7/AC-06' (thanh trên của shell ở đầu trang đổi mật khẩu), 'SPEC-7/AC-15' (50 hàng, hàng cao 44px ở 1280), 'SPEC-7/AC-17' (1280: top của khối bằng đáy thanh trên; 375: top của khối bằng đáy hàng chọn view, sai lệch tối đa 1px; nền #f0f0f0 viền #e5e5e5) và 'SPEC-7/AC-19' (không có khối khi hết thông báo); ảnh chụp e2e ở 1280 và 375 | SPEC-7/AC-01, SPEC-7/AC-06, SPEC-7/AC-15, SPEC-7/AC-17, SPEC-7/AC-19 | apps/web/src/auth/auth-form.css, apps/web/src/auth/security-history.css, apps/web/src/auth/reset-notices.css, apps/web/src/auth/LoginPage.test.tsx, apps/web/src/auth/ChangePasswordPage.test.tsx, apps/web/src/auth/SecurityHistoryPage.test.tsx, apps/web/src/auth/ResetNotices.test.tsx, e2e/auth-ui.spec.ts | TK-06, PLAN-6/TK-31, PLAN-6/TK-32 |
| [x] | TK-08 | Khối thông báo đặt lại mật khẩu ở 375 khi đọc thư nằm ngay dưới thanh thao tác (SPEC-7/R-05 0.7.0, SRC-153#L18, SPEC-5/R-15): thanh thao tác cao 52px của khung đọc đứng ngay dưới thanh trên và khối thông báo dựng ngay dưới thanh thao tác thay vì ở trên nó (hiện `ResetNotices` dựng trong `.app-shell-content` ở `AppShell.tsx` trước `<Outlet>`, còn thanh thao tác nằm trong `<Outlet>`); ở 1280 và ở danh sách 375 giữ vị trí hiện có; không đổi chữ; test đỏ: 'SPEC-7/AC-20' (375, 2 thông báo, mở hội thoại: hàng chọn view ẩn, thanh thao tác cao 52px dưới thanh trên, top của khối bằng đáy thanh thao tác sai lệch tối đa 1px, nền #f0f0f0 viền #e5e5e5, đúng 2 dòng, không nút đóng) | SPEC-7/AC-20 | apps/web/src/ui/AppShell.tsx, apps/web/src/ui/AppShell.test.tsx, apps/web/src/mail/ConversationScreen.tsx, apps/web/src/mail/ConversationScreen.test.tsx, apps/web/src/mail/conversation.css, apps/web/src/auth/ResetNotices.tsx, apps/web/src/auth/ResetNotices.test.tsx, e2e/auth-ui.spec.ts | TK-07, PLAN-6/TK-33 |
| [x] | TK-09 | Chế độ Tối của bốn màn hình theo SRC-158 (SPEC-7/R-08, SRC-158#L81-L92): dùng token tối của PLAN-6/TK-41, không thêm CSS riêng; test đỏ: 'SPEC-7/AC-21' (chế độ Tối ở 1280: thẻ đăng nhập, nút chính, banner lỗi nền #38221f chữ #e3aaa1, dấu ✗ và ✓ ở đổi mật khẩu) | SPEC-7/AC-21 | apps/web/src/auth/LoginPage.test.tsx, apps/web/src/auth/ChangePasswordPage.test.tsx, e2e/auth-ui.spec.ts | TK-08, PLAN-6/TK-41 |
| [x] | TK-10 | Đổi giá trị 1.4 còn sót trong `e2e/auth-ui.spec.ts` sang giá trị 5.0.0 (SPEC-7/R-03; SRC-158#L39, SRC-158#L40, SRC-158#L44): mã CSS đã đúng từ PLAN-6/TK-41, do đó task chỉ sửa khẳng định, không đổi CSS hay mã ứng dụng, mỗi khẳng định lấy đúng giá trị SPEC-7 5.0.0 (nút chính nền #bd5230 chữ #ffffff dạng pill, banner lỗi và dấu ✗ màu #b4483b, dấu ✓ màu #a84627), không làm yếu khẳng định; test đỏ: 'SPEC-7/AC-01', 'SPEC-7/AC-03', 'SPEC-7/AC-06', 'SPEC-7/AC-07' ở w1280 và w375 | SPEC-7/AC-01, SPEC-7/AC-03, SPEC-7/AC-06, SPEC-7/AC-07 | e2e/auth-ui.spec.ts | TK-09, PLAN-6/TK-41 |
| [x] | TK-11 | Đổi các khẳng định còn đỏ trong `e2e/auth-ui.spec.ts` sang giá trị SPEC-7 hiện hành (SPEC-7/R-02, SPEC-7/R-05, SPEC-7/R-07; SRC-158#L39, SRC-158#L44, SRC-158#L45): task chỉ sửa khẳng định, không đổi CSS hay mã ứng dụng, mỗi khẳng định lấy đúng giá trị mà AC nêu (banner lỗi nền #f9ebe8 chữ #8f2a1f viền #b4483b), không làm yếu khẳng định; AC nào SPEC-7 không nêu giá trị hoặc trang trái với AC thì để test đỏ và ghi là phát hiện, không tick; test đỏ: 'SPEC-7/AC-05', 'SPEC-7/AC-09', 'SPEC-7/AC-10', 'SPEC-7/AC-14', 'SPEC-7/AC-17' ở w1280 và w375, 'SPEC-7/AC-20' ở w375 | SPEC-7/AC-05, SPEC-7/AC-09, SPEC-7/AC-10, SPEC-7/AC-14, SPEC-7/AC-17, SPEC-7/AC-20 | e2e/auth-ui.spec.ts | TK-10 |

## 8. Notes

- Repo chưa khai `lanes`, nên PLAN chạy một luồng; mọi task chạm `apps/web` và `e2e`.
- Các task cùng sửa `e2e/auth-ui.spec.ts`, `e2e/support/auth-mock.ts` và (TK-01, TK-02) `apps/web/src/auth/auth-form.css` nên chạy lần lượt.
- Dùng lại `Button`, `Skeleton`, `EmptyState`, `ErrorBanner` của PLAN-6/CMP-02; không thêm thành phần dùng chung mới.
- Màn hình bắt buộc đổi mật khẩu lần đầu dùng chính trang đổi mật khẩu (SPEC-7/R-03), không có thiết kế riêng.
- Soạn thư, tìm kiếm và hai hộp thoại admin nằm ngoài SPEC-7 (SPEC-7/ASM-02).
- Bản 0.6.0 (design system 1.4 hướng A): TK-07 chỉ đổi CSS và test vì chữ, trường và hành vi của SPEC-7 giữ nguyên (design system 1.4); thanh trên của shell do PLAN-6/TK-32 dựng, `RequireSession.tsx` và `AccountMenu.tsx` không thuộc Files của PLAN này.
- TK-07 giả định CSS `auth` dùng token `--radius-control` và `--radius-card` do PLAN-6/TK-31 thêm; SPEC-7/AC-12, SPEC-7/AC-14 và SPEC-7/AC-16 không đổi giá trị nên không có task mới.
