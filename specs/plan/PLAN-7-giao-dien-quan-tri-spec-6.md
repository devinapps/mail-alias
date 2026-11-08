---
id: PLAN-7
title: Giao diện quản trị (SPEC-6)
version: 0.1.0
status: draft
owner: HoaNguyen
parent: [SPEC-6@3.0.0]
supersedes:
approved_by:
approved_at:
approved_hash:
---

# PLAN-7: Giao diện quản trị (SPEC-6)

<!-- Skyline PLAN: how and in which order. A working document: never approved, edit it freely as the work evolves. -->

## 1. Scope

Dựng giao diện cho các trang quản trị theo design system hướng A (SRC-39), dùng lại token, Button, Skeleton, EmptyState và ErrorBanner của PLAN-6. Chỉ đổi tệp giao diện trong `apps/web` và e2e; không đổi API, quyền hay chữ thông báo (SPEC-6/ASM-01).

## 2. Components

| Code | Component | Change | Path |
| --- | --- | --- | --- |
| CMP-01 | Khung quản trị (điều hướng, thẻ trang chủ) | thêm | apps/web/src/admin/AdminLayout.tsx, apps/web/src/admin/admin-layout.css, apps/web/src/routes.tsx |
| CMP-02 | Danh sách tài khoản (bảng, thẻ, huy hiệu, phân trang) | sửa | apps/web/src/admin/accounts/AccountsPage.tsx, apps/web/src/admin/accounts/accounts.css |
| CMP-03 | Form tạo alias, khung chi tiết, hộp thoại xóa | sửa | apps/web/src/admin/accounts/CreateAliasForm.tsx, apps/web/src/admin/accounts/AccountDetail.tsx, apps/web/src/admin/accounts/DeleteDialog.tsx, apps/web/src/admin/accounts/dialogs.css |
| CMP-04 | Trang Nhật ký audit | sửa | apps/web/src/admin/AuditPage.tsx, apps/web/src/admin/audit.css |
| CMP-05 | Kiểm e2e giao diện quản trị | thêm | e2e/admin-ui.spec.ts, e2e/support/admin-mock.ts |
| CMP-06 | Trang Hub (danh sách hub, form thêm hub) | thêm | apps/web/src/admin/hubs/HubsPage.tsx, apps/web/src/admin/hubs/AddHubForm.tsx, apps/web/src/admin/hubs/hubs.css |

## 3. Data mapping

| Code | Spec field | Storage | Notes |
| --- | --- | --- | --- |
| DM-01 | SPEC-6/DF-01 | CSS của bảng và thẻ tài khoản (`accounts.css`): `overflow-wrap: anywhere` cho địa chỉ | Không lưu dữ liệu; chỉ cách hiển thị |
| DM-02 | SPEC-6/DF-02 | CSS của bảng và thẻ hub (`hubs.css`): `overflow-wrap: anywhere` cho địa chỉ hub | Không lưu dữ liệu; chỉ cách hiển thị |

## 4. Interfaces

| Code | Operation | Input | Output | Errors | Covers |
| --- | --- | --- | --- | --- | --- |

## 5. Rule realization

| Code | Spec rule | Component | Enforcement |
| --- | --- | --- | --- |
| RZ-01 | SPEC-6/R-01 | CMP-01 | AdminLayout dựng điều hướng ba liên kết (Tài khoản, Hub, Nhật ký audit) bằng NavLink (aria-current) bọc quanh các trang con trong routes.tsx; AdminPage dựng ba thẻ lớn |
| RZ-02 | SPEC-6/R-02 | CMP-02 | AccountsPage chọn đúng một nhánh theo bảng quyết định: Skeleton, ErrorBanner có Thử lại, EmptyState, hoặc bảng |
| RZ-03 | SPEC-6/R-03 | CMP-02 | CSS: từ 768px `<table>` giữ bố cục bảng; dưới 768px `tr` thành thẻ, `td` hiện nhãn từ `data-label`; huy hiệu bằng `data-state` và token màu |
| RZ-04 | SPEC-6/R-04 | CMP-03 | Form dùng Button; hộp thoại xóa, popup chi tiết (SPEC-6 0.1.1) và popup form tạo alias (SPEC-6 1.1.0, tạo xong hoặc Hủy thì đóng) dùng chung lớp phủ cố định, nền #dc2626 cho nút xác nhận xóa; `max-width: calc(100vw - 32px)` |
| RZ-05 | SPEC-6/R-05 | CMP-04 | AuditPage dùng cùng bốn nhánh như RZ-02; dưới 768px dòng thành thẻ |
| RZ-06 | SPEC-6/R-06 | CMP-01, CMP-02, CMP-04 | `min-width: 0`, `overflow-wrap: anywhere`; e2e đo `scrollWidth` |
| RZ-07 | SPEC-6/R-07 | CMP-02, CMP-03, CMP-04 | Không đổi chuỗi hiện có trong `i18n/vi.ts`; chuỗi của trang Hub là mục mới `admin.hubs` (SPEC-6/ASM-03); test hiện có tiếp tục xanh |
| RZ-08 | SPEC-6/R-08 | CMP-02 | Nút Trang trước và Trang sau dùng Button, khóa theo `page` và `ACCOUNT_PAGE_SIZE` như hiện có |
| RZ-09 | SPEC-6/R-09 | CMP-06 | HubsPage đọc `GET /api/admin/hubs` (DSN-1/API-38, trường `items[].load_google`, `capacity`, `state`) và chọn đúng một nhánh theo bảng quyết định: Skeleton, ErrorBanner có Thử lại, EmptyState hoặc bảng; thứ tự giữ nguyên như API trả (thứ tự thêm); dưới 768px `tr` thành thẻ bằng `data-label` |
| RZ-10 | SPEC-6/R-10 | CMP-06 | AddHubForm gửi `POST /api/admin/hubs` (DSN-1/API-40) với địa chỉ đã trim; thành công thì HubsPage tải lại danh sách (về skeleton); lỗi đọc `code` và `details.explanation` của thân lỗi để chọn chữ; banner lỗi form là ErrorBanner dưới form, xóa khi gõ, gửi lại hoặc thành công |
| RZ-11 | SPEC-6/P-02 | CMP-01, CMP-06 | Route `/admin/hubs` nằm dưới RequireSession role admin như các trang quản trị khác; alias bị đưa về /inbox; quyền thật do RolesGuard của API |
| RZ-12 | SPEC-6/R-11 | CMP-03 | ResetPasswordDialog dùng chung `dialog-overlay` / `dialog-box`; gửi `POST /api/admin/accounts/:id/temporary-password` với `{temporaryPassword}` (DSN-1/API-08); 204 thì thay nội dung bằng dòng xác nhận và nút "Đóng"; 400 INVALID_ACCOUNT_INPUT hay lỗi chính sách thì mỗi luật một dòng; nút khóa khi đang gửi; không xử lý click lớp phủ hay Esc |
| RZ-13 | SPEC-6/R-03 | CMP-03 | Cột Địa chỉ là nút có kiểu chữ liên kết mở AccountDetail; bỏ nút "Chi tiết"; nút "Đặt lại mật khẩu" ẩn khi `account.address` bằng địa chỉ của `sessionStore` |
| RZ-14 | SPEC-6/P-03 | CMP-01, CMP-03 | Trang Tài khoản nằm sau cổng admin như SPEC-6/P-01; alias không tới được trang, vì vậy không thấy nút hay popup |

## 6. Decisions

| Code | Question | Options | Chosen | Source |
| --- | --- | --- | --- | --- |
| DEC-01 | Cách viết style cho web | CSS thuần với biến CSS; Tailwind CSS | CSS thuần với biến CSS, không thêm dependency (như PLAN-6) | SRC-28#L16 |

## 7. Tasks

| Done | Code | Task | Covers | Files | Depends |
| --- | --- | --- | --- | --- | --- |
| [x] | TK-01 | Khung quản trị: điều hướng hai liên kết, thẻ lớn ở trang chủ, API giả admin cho e2e | SPEC-6/AC-01, SPEC-6/AC-02, SPEC-6/AC-03, SPEC-6/AC-23 | apps/web/src/admin/AdminLayout.tsx, apps/web/src/admin/admin-layout.css, apps/web/src/admin/AdminLayout.test.tsx, apps/web/src/routes.tsx, e2e/admin-ui.spec.ts, e2e/support/admin-mock.ts | |
| [x] | TK-02 | Danh sách tài khoản: skeleton, rỗng, banner lỗi, bảng và thẻ, huy hiệu, phân trang, lỗi hàng, lọc | SPEC-6/AC-04, SPEC-6/AC-05, SPEC-6/AC-06, SPEC-6/AC-07, SPEC-6/AC-08, SPEC-6/AC-09, SPEC-6/AC-10, SPEC-6/AC-11, SPEC-6/AC-17, SPEC-6/AC-24 | apps/web/src/admin/accounts/AccountsPage.tsx, apps/web/src/admin/accounts/accounts.css, apps/web/src/admin/accounts/accounts.test.tsx, e2e/admin-ui.spec.ts, e2e/support/admin-mock.ts | TK-01 |
| [x] | TK-03 | Form tạo alias, chi tiết (popup từ TK-05) và hộp thoại xóa | SPEC-6/AC-12, SPEC-6/AC-13, SPEC-6/AC-14, SPEC-6/AC-15 | apps/web/src/admin/accounts/CreateAliasForm.tsx, apps/web/src/admin/accounts/AccountDetail.tsx, apps/web/src/admin/accounts/DeleteDialog.tsx, apps/web/src/admin/accounts/dialogs.css, apps/web/src/admin/accounts/accounts.test.tsx, e2e/admin-ui.spec.ts, e2e/support/admin-mock.ts | TK-02 |
| [x] | TK-04 | Trang Nhật ký audit: bộ lọc, skeleton, rỗng, banner lỗi, thẻ ở 375, Xem thêm, lọc lại | SPEC-6/AC-18, SPEC-6/AC-19, SPEC-6/AC-20, SPEC-6/AC-21, SPEC-6/AC-22, SPEC-6/AC-25 | apps/web/src/admin/AuditPage.tsx, apps/web/src/admin/AuditPage.test.tsx, apps/web/src/admin/audit.css, e2e/admin-ui.spec.ts, e2e/support/admin-mock.ts | TK-03 |
| [x] | TK-05 | Chi tiết tài khoản dạng popup trên lớp phủ như hộp thoại xóa | SPEC-6/AC-16 | apps/web/src/admin/accounts/AccountDetail.tsx, apps/web/src/admin/accounts/dialogs.css, apps/web/src/ui/ui.css, apps/web/src/admin/accounts/accounts.test.tsx, e2e/admin-ui.spec.ts | TK-04 |
| [x] | TK-06 | Trang Hub, danh sách: route /admin/hubs, liên kết "Hub" ở điều hướng và thẻ trang chủ, skeleton, rỗng, banner lỗi, bảng và thẻ ở 375, huy hiệu, thứ tự thêm | SPEC-6/AC-01, SPEC-6/AC-02, SPEC-6/AC-03, SPEC-6/AC-26, SPEC-6/AC-27, SPEC-6/AC-28, SPEC-6/AC-29, SPEC-6/AC-30, SPEC-6/AC-40, SPEC-6/AC-41 | apps/web/src/admin/hubs/HubsPage.tsx, apps/web/src/admin/hubs/hubs.css, apps/web/src/admin/hubs/hubs.test.tsx, apps/web/src/admin/AdminLayout.tsx, apps/web/src/admin/admin-layout.css, apps/web/src/admin/AdminLayout.test.tsx, apps/web/src/routes.tsx, apps/web/src/i18n/vi.ts, e2e/admin-ui.spec.ts, e2e/support/admin-mock.ts | TK-05 |
| [x] | TK-07 | Trang Hub, form thêm hub: ô địa chỉ, nút khóa khi trống hoặc đang gửi, thành công quay về skeleton, banner theo từng lỗi, banner xuống dòng ở 375 | SPEC-6/AC-31, SPEC-6/AC-32, SPEC-6/AC-33, SPEC-6/AC-34, SPEC-6/AC-35, SPEC-6/AC-36, SPEC-6/AC-37, SPEC-6/AC-38, SPEC-6/AC-39 | apps/web/src/admin/hubs/AddHubForm.tsx, apps/web/src/admin/hubs/HubsPage.tsx, apps/web/src/admin/hubs/hubs.css, apps/web/src/admin/hubs/hubs.test.tsx, apps/web/src/i18n/vi.ts, e2e/admin-ui.spec.ts, e2e/support/admin-mock.ts | TK-06 |
| [x] | TK-08 | Form tạo alias dạng popup trên lớp phủ như hộp thoại xóa; chỉ đóng bằng Hủy hoặc khi tạo xong (danh sách tải lại đúng trang và bộ lọc), lỗi thì popup mở và giữ nội dung, khóa nút khi đang gửi, mở lại thì form trống, cuộn được ở 375 | SPEC-6/AC-12, SPEC-6/AC-42, SPEC-6/AC-43, SPEC-6/AC-44, SPEC-6/AC-45, SPEC-6/AC-46, SPEC-6/AC-47 | apps/web/src/admin/accounts/CreateAliasForm.tsx, apps/web/src/admin/accounts/AccountsPage.tsx, apps/web/src/admin/accounts/dialogs.css, apps/web/src/admin/accounts/accounts.test.tsx, e2e/admin-ui.spec.ts | TK-03 |
| [x] | TK-09 | Đặt lại mật khẩu dạng popup (SPEC-6/R-11), bỏ nút "Chi tiết", bấm địa chỉ (chuột và bàn phím) để mở chi tiết, ẩn nút đặt lại ở dòng của chính mình (SPEC-6/R-03) | SPEC-6/AC-09, SPEC-6/AC-16, SPEC-6/AC-48, SPEC-6/AC-49, SPEC-6/AC-50, SPEC-6/AC-51, SPEC-6/AC-52, SPEC-6/AC-53, SPEC-6/AC-54, SPEC-6/AC-55, SPEC-6/AC-56 | apps/web/src/admin/accounts/AccountsPage.tsx, apps/web/src/admin/accounts/ResetPasswordDialog.tsx, apps/web/src/admin/accounts/accounts.css, apps/web/src/admin/api.ts, apps/web/src/i18n/vi.ts, apps/web/src/admin/accounts/accounts.test.tsx, e2e/admin-ui.spec.ts, e2e/support/admin-mock.ts | TK-08 |
| [x] | TK-10 | Test nút khóa đọc nền nhạt mới #f1f5f9 sau PLAN-6/TK-09 (SRC-78#L36) | SPEC-6/AC-10 | e2e/admin-ui.spec.ts | TK-09 |

## 8. Notes

- Repo chưa khai `lanes`, nên PLAN chạy một luồng; mọi task chạm `apps/web` và `e2e`.
- Các task cùng sửa `e2e/admin-ui.spec.ts` và `e2e/support/admin-mock.ts` nên chạy lần lượt.
- Trang Tài khoản hiện chưa có trạng thái đang tải; skeleton là thêm mới theo SPEC-6/R-02.
- Dùng lại `Button`, `Skeleton`, `EmptyState`, `ErrorBanner` của PLAN-6/CMP-02; không thêm thành phần dùng chung mới trừ khi một task cần và ghi vào Files.
- Hai hộp thoại AdminRoleDialog và TemporaryPasswordDialog nằm ngoài SPEC-6 (SPEC-6/ASM-02).
- TK-06 và TK-07 dựa trên SPEC-6 1.0.0 (trang Hub) và SRC-33, owner đã duyệt ngày 2026-11-02; mã được chuẩn bị trước khi duyệt rồi tick sau khi duyệt. Thay cho PLAN-3/TK-31 (màn hình hub của SPEC-2), vốn gồm cả tắt hub và sửa sức chứa mà SPEC-6 hoãn.
- Trang Hub dùng API đã có (`GET` và `POST /api/admin/hubs`, DSN-1/API-38 và DSN-1/API-40), không thêm route (SPEC-6/ASM-01).
- TK-01: trang chủ /admin dùng hai thẻ lớn thay cho thanh điều hướng (thanh chỉ hiện ở các trang con); AdminPage nay tự dựng `<main>` vì AdminLayout không bọc `<main>`.
- TK-02: bảng giữ thẻ `<tr>` và `<td>` (CSS đổi thành thẻ ở dưới 768px bằng `data-label`) để test cũ dùng `closest('tr')` vẫn đúng; chữ của skeleton là `strings.loadingSession` ("Đang tải…").
- TK-03: nút xác nhận xóa dùng lớp `dialog-confirm` (nền #dc2626) thay vì thêm biến thể danger vào Button của PLAN-6; lớp phủ nền `rgb(15 23 42 / 0.5)` là màu của chữ chính với độ mờ 50%.
- TK-04: AuditPage giữ nguyên logic tải và lọc; chỉ thay nhánh hiển thị bằng Skeleton, ErrorBanner, EmptyState và thẻ dưới 768px bằng `data-label`.
- TK-05: AccountDetail tự dựng lớp phủ và có role `dialog` thay cho `region`; test SPEC-6/AC-16 cũ dùng `region` đã đổi sang `dialog`. PLAN trỏ tới SPEC-6@0.1.1 (popup theo SRC-31).
- Sau ui-review: `apps/web/src/ui/ui.css` (của PLAN-6) đổi kiểu nút khóa từ độ mờ 0.6 sang chữ #475569 trên nền #f1f5fd để chữ nút khóa vẫn đạt tương phản 4.5:1 (SPEC-6/N-02); lọc lại đúng giá trị đang dùng ở trang Tài khoản nay tải lại như trang Audit (SPEC-6/AC-24).

