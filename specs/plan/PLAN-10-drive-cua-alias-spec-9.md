---
id: PLAN-10
title: Drive của alias (SPEC-9)
version: 0.1.0
status: draft
owner: HoaNguyen
parent: [DSN-3@0.1.0]
supersedes:
approved_by:
approved_at:
approved_hash:
---

# PLAN-10: Drive của alias (SPEC-9)

<!-- Skyline PLAN: how and in which order. A working document: never approved, edit it freely as the work evolves. The checker still requires an RZ row for every rule and a DM row for every data field of the SPEC (unless a DSN holds them), a task for every acceptance criterion, and the owner's words (SRC) behind every decision. -->

## 1. Scope

Xây My Drive của alias theo SPEC-9 và DSN-3. Components, data mapping, interfaces, rule realization và decisions đã ở DSN-3; PLAN này thêm thứ tự task. Repo chưa khai `lanes`, PLAN chạy một luồng.

## 2. Components

| Code | Component | Change | Path |
| --- | --- | --- | --- |
| CMP-01 | Drive test support | Máy chủ Google Drive giả qua HTTP cho mọi test tầng nhanh của module | apps/api/test/support/fake-drive.ts |

## 3. Data mapping

| Code | Spec field | Storage | Notes |
| --- | --- | --- | --- |

## 4. Interfaces

| Code | Operation | Input | Output | Errors | Covers |
| --- | --- | --- | --- | --- | --- |

## 5. Rule realization

| Code | Spec rule | Component | Enforcement |
| --- | --- | --- | --- |

## 6. Decisions

| Code | Question | Options | Chosen | Source |
| --- | --- | --- | --- | --- |

## 7. Tasks

| Done | Code | Task | Covers | Files | Depends |
| --- | --- | --- | --- | --- | --- |
| [x] | TK-01 | Máy chủ Google Drive giả (files list với truy vấn appProperties has, name contains, fullText contains, trashed, orderBy name_natural, phân trang; get, create, update addParents/removeParents, trashed; delete; export; permissions create/list/delete; phiên resumable nhận đúng cỡ khai báo; lỗi cấu hình được như storageQuotaExceeded, export quá cỡ; đếm lời gọi) và client Drive qua mạo danh hub, luôn `sendNotificationEmail=false`, scope `drive.file`; test đỏ: chia sẻ không bao giờ gửi thông báo của Google, truy vấn luôn mang điều kiện thẻ | DSN-3/CMP-04, DSN-3/IC-08 | apps/api/test/support/fake-drive.ts, apps/api/test/support/fake-drive.test.ts, apps/api/src/google/drive.client.ts, apps/api/test/google/drive.client.test.ts, apps/api/src/google/scopes.ts |  |
| [x] | TK-02 | Migration 0042: alias_drive_root, drive_star, drive_upload_session theo DSN-3/DM-01, DSN-3/DM-08, DSN-3/DM-14; test đỏ: khóa chính, ON DELETE CASCADE từ account, enum trạng thái phiên | DSN-3/DM-01, DSN-3/DM-08, DSN-3/DM-14 | apps/api/src/db/migrations/0042_drive.sql, apps/api/test/db/0042-drive.test.ts |  |
| [x] | TK-03 | Owner guard: thẻ là id tài khoản (DSN-3/DEC-06), hàm escape duy nhất cho truy vấn Drive, kiểm thẻ trên một mục, hàm làm sạch tên; test đỏ 'SPEC-9/AC-06', 'SPEC-9/AC-81' (SPEC-9/AC-06 nay luôn đạt vì thẻ 36 byte; chờ revision SPEC-9 nếu owner bỏ SPEC-9/AC-06) | SPEC-9/AC-06, SPEC-9/AC-81 | apps/api/src/drive/owner-tag.ts, apps/api/src/drive/name.ts, apps/api/test/drive/owner-tag.test.ts | TK-01 |
| [x] | TK-04 | Thư mục gốc thật cho bước cấp phát `drive_folder` (bỏ hoãn), tạo bù khi mở trong khóa `drv:` dùng chung, gắn lại theo thẻ, hai gốc thì gộp về gốc cũ nhất; test đỏ 'SPEC-9/AC-01', 'SPEC-9/AC-02', 'SPEC-9/AC-03', 'SPEC-9/AC-04', 'SPEC-9/AC-85' | SPEC-9/AC-01, SPEC-9/AC-02, SPEC-9/AC-03, SPEC-9/AC-04, SPEC-9/AC-85 | apps/api/src/drive/alias-root/alias-root.service.ts, apps/api/src/drive/alias-root/alias-root.repository.ts, apps/api/src/provisioning/google-workspace-preparer.ts, apps/api/src/provisioning/deferred-workspace-preparer.ts, apps/api/src/drive/drive.module.ts, apps/api/src/app.module.ts, apps/api/src/worker.module.ts, apps/api/test/drive/alias-root.test.ts | TK-02, TK-03 |
| [x] | TK-05 | DSN-3/API-01 liệt kê theo view (folder, recent, starred, trash) có breadcrumb, sắp theo cột, phân trang, chỉ trường cố định, admin bị từ chối; test đỏ 'SPEC-9/AC-07', 'SPEC-9/AC-08', 'SPEC-9/AC-09', 'SPEC-9/AC-10', 'SPEC-9/AC-50', 'SPEC-9/AC-51', 'SPEC-9/AC-52', 'SPEC-9/AC-53', 'SPEC-9/AC-57', 'SPEC-9/AC-58', 'SPEC-9/AC-82', 'SPEC-9/AC-89' theo fixtures/drive-list.* | SPEC-9/AC-07, SPEC-9/AC-08, SPEC-9/AC-09, SPEC-9/AC-10, SPEC-9/AC-50, SPEC-9/AC-51, SPEC-9/AC-52, SPEC-9/AC-53, SPEC-9/AC-57, SPEC-9/AC-58, SPEC-9/AC-82, SPEC-9/AC-89, DSN-3/API-01 | apps/api/src/drive/drive.controller.ts, apps/api/src/drive/drive-read.service.ts, apps/api/src/drive/drive.module.ts, apps/api/test/drive/drive-list.test.ts, apps/api/test/support/fake-drive.ts | TK-04 |
| [x] | TK-06 | DSN-3/API-02 tìm theo tên và nội dung, chỉ mục của alias, có vị trí; test đỏ 'SPEC-9/AC-76', 'SPEC-9/AC-77', 'SPEC-9/AC-78' theo fixtures/drive-search.* | SPEC-9/AC-76, SPEC-9/AC-77, SPEC-9/AC-78, DSN-3/API-02 | apps/api/src/drive/drive-search.service.ts, apps/api/src/drive/drive.controller.ts, apps/api/test/drive/drive-search.test.ts | TK-05 |
| [x] | TK-07 | DSN-3/API-04, DSN-3/API-05 tạo thư mục, đổi tên, di chuyển, gắn sao (bảng drive_star), đọc lại sau ghi; test đỏ 'SPEC-9/AC-05', 'SPEC-9/AC-11', 'SPEC-9/AC-12', 'SPEC-9/AC-13', 'SPEC-9/AC-14', 'SPEC-9/AC-15', 'SPEC-9/AC-16', 'SPEC-9/AC-59', 'SPEC-9/AC-61', 'SPEC-9/AC-63', 'SPEC-9/AC-64', 'SPEC-9/AC-83' theo fixtures/drive-folder-create.*, drive-item-update.* | SPEC-9/AC-05, SPEC-9/AC-11, SPEC-9/AC-12, SPEC-9/AC-13, SPEC-9/AC-14, SPEC-9/AC-15, SPEC-9/AC-16, SPEC-9/AC-59, SPEC-9/AC-61, SPEC-9/AC-63, SPEC-9/AC-64, SPEC-9/AC-83, DSN-3/API-04, DSN-3/API-05 | apps/api/src/drive/drive-write.service.ts, apps/api/src/drive/star.repository.ts, apps/api/src/drive/drive.controller.ts, apps/api/test/drive/drive-write.test.ts, apps/api/test/isolation/registry.ts, apps/api/src/drive/drive-read.service.ts, apps/api/src/drive/drive-search.service.ts, apps/api/test/drive/drive-search.test.ts | TK-05, TK-19 |
| [x] | TK-08 | DSN-3/API-06, DSN-3/API-07 chuyển vào Trash (ghi trashedFrom, kiểm hậu duệ), khôi phục (về cha cũ hoặc My Drive), xóa vĩnh viễn (id lạ báo thành công); test đỏ 'SPEC-9/AC-28', 'SPEC-9/AC-29', 'SPEC-9/AC-30', 'SPEC-9/AC-31', 'SPEC-9/AC-32', 'SPEC-9/AC-33', 'SPEC-9/AC-93', 'SPEC-9/AC-94' theo fixtures/drive-trash.*, drive-delete.* | SPEC-9/AC-28, SPEC-9/AC-29, SPEC-9/AC-30, SPEC-9/AC-31, SPEC-9/AC-32, SPEC-9/AC-33, SPEC-9/AC-93, SPEC-9/AC-94, DSN-3/API-06, DSN-3/API-07 | apps/api/src/drive/drive-trash.service.ts, apps/api/src/drive/drive.controller.ts, apps/api/test/drive/drive-trash.test.ts | TK-07 |
| [x] | TK-09 | DSN-3/API-03, DSN-3/API-08, DSN-3/API-09 dung lượng, mở phiên tải trong khóa `quota:` (cỡ tối đa, hạn mức cộng phiên đang mở, không đọc được thì từ chối), xác nhận sau tải theo appProperties upload, gỡ file sai cỡ, kho chung đầy; job dọn phiên quá 24 giờ; test đỏ 'SPEC-9/AC-17', 'SPEC-9/AC-18', 'SPEC-9/AC-19', 'SPEC-9/AC-20', 'SPEC-9/AC-21', 'SPEC-9/AC-22', 'SPEC-9/AC-23', 'SPEC-9/AC-27', 'SPEC-9/AC-79', 'SPEC-9/AC-80', 'SPEC-9/AC-92' theo fixtures/drive-usage.*, drive-upload-* | SPEC-9/AC-17, SPEC-9/AC-18, SPEC-9/AC-19, SPEC-9/AC-20, SPEC-9/AC-21, SPEC-9/AC-22, SPEC-9/AC-23, SPEC-9/AC-27, SPEC-9/AC-79, SPEC-9/AC-80, SPEC-9/AC-92, DSN-3/API-03, DSN-3/API-08, DSN-3/API-09 | apps/api/src/drive/upload/upload.service.ts, apps/api/src/drive/upload/upload-session.repository.ts, apps/api/src/drive/upload/upload-session.job.ts, apps/api/src/drive/usage.service.ts, apps/api/src/drive/drive.controller.ts, apps/api/test/drive/drive-upload.test.ts, apps/api/test/isolation/registry.ts, apps/api/test/isolation/isolation.suite.ts, apps/api/src/drive/drive.module.ts, apps/api/test/auth/worker-jobs.test.ts | TK-05, TK-19 |
| [x] | TK-10 | DSN-3/API-10, DSN-3/API-11, DSN-3/API-12 tải về, export Doc và Sheet, tệp nén bằng archiver (DSN-3/DEC-04), xem trước theo danh sách loại cho phép, link ký claims riêng của Drive đòi phiên đúng alias; test đỏ 'SPEC-9/AC-26', 'SPEC-9/AC-42', 'SPEC-9/AC-43', 'SPEC-9/AC-44', 'SPEC-9/AC-45', 'SPEC-9/AC-46', 'SPEC-9/AC-47', 'SPEC-9/AC-48', 'SPEC-9/AC-49', 'SPEC-9/AC-88' theo fixtures/drive-download.*, drive-preview.* | SPEC-9/AC-26, SPEC-9/AC-42, SPEC-9/AC-43, SPEC-9/AC-44, SPEC-9/AC-45, SPEC-9/AC-46, SPEC-9/AC-47, SPEC-9/AC-48, SPEC-9/AC-49, SPEC-9/AC-88, DSN-3/API-10, DSN-3/API-11, DSN-3/API-12 | apps/api/src/drive/content/content.service.ts, apps/api/src/drive/content/drive-link.ts, apps/api/src/drive/content/content.controller.ts, apps/api/src/drive/drive.module.ts, apps/api/test/drive/drive-content.test.ts, apps/api/package.json, pnpm-lock.yaml | TK-05 |
| [x] | TK-11 | DSN-3/API-13 chia sẻ: kiểm vai trò và địa chỉ, chặn alias cùng hub và hub trước và sau khi gọi Google, đọc lại, thư từ alias, gỡ theo id quyền; test đỏ 'SPEC-9/AC-34', 'SPEC-9/AC-35', 'SPEC-9/AC-36', 'SPEC-9/AC-37', 'SPEC-9/AC-38', 'SPEC-9/AC-39', 'SPEC-9/AC-40', 'SPEC-9/AC-41', 'SPEC-9/AC-84', 'SPEC-9/AC-91' theo fixtures/drive-share.* | SPEC-9/AC-34, SPEC-9/AC-35, SPEC-9/AC-36, SPEC-9/AC-37, SPEC-9/AC-38, SPEC-9/AC-39, SPEC-9/AC-40, SPEC-9/AC-41, SPEC-9/AC-84, SPEC-9/AC-91, DSN-3/API-13 | apps/api/src/drive/share/share.service.ts, apps/api/src/drive/share/share-mailer.ts, apps/api/src/drive/drive.controller.ts, apps/api/test/drive/drive-share.test.ts, apps/api/test/isolation/registry.ts | TK-05, TK-19 |
| [x] | TK-12 | Web: màn hình Drive (thanh bên có dung lượng, breadcrumb thu gọn quá 4 cấp, bảng mục, view My Drive, Recent, Starred, Trash, tìm), cột Chủ sở hữu "tôi", ngày theo múi giờ công ty, trạng thái tải, rỗng theo view, lỗi theo SRC-39 dòng 61-63; route `/drive`; test trên fixture 'SPEC-9/AC-24', 'SPEC-9/AC-25', 'SPEC-9/AC-54', 'SPEC-9/AC-55', 'SPEC-9/AC-56', 'SPEC-9/AC-90', 'SPEC-9/AC-95' | SPEC-9/AC-24, SPEC-9/AC-25, SPEC-9/AC-54, SPEC-9/AC-55, SPEC-9/AC-56, SPEC-9/AC-90, SPEC-9/AC-95 | apps/web/src/drive/DriveScreen.tsx, apps/web/src/drive/DriveScreen.test.tsx, apps/web/src/drive/drive.css, apps/web/src/drive/api.ts, apps/web/src/drive/drive-routes.tsx, apps/web/src/App.tsx | TK-05 |
| [x] | TK-13 | Web: chọn nhiều (click, Shift, Ctrl/Cmd), thanh chọn có số đếm, menu chuột phải theo view, phím tắt, mở bằng double-click hay Enter, Delete/Backspace theo view; test 'SPEC-9/AC-60', 'SPEC-9/AC-67', 'SPEC-9/AC-68', 'SPEC-9/AC-69', 'SPEC-9/AC-70', 'SPEC-9/AC-71', 'SPEC-9/AC-72', 'SPEC-9/AC-73', 'SPEC-9/AC-74', 'SPEC-9/AC-75', 'SPEC-9/AC-86', 'SPEC-9/AC-87' | SPEC-9/AC-60, SPEC-9/AC-67, SPEC-9/AC-68, SPEC-9/AC-69, SPEC-9/AC-70, SPEC-9/AC-71, SPEC-9/AC-72, SPEC-9/AC-73, SPEC-9/AC-74, SPEC-9/AC-75, SPEC-9/AC-86, SPEC-9/AC-87 | apps/web/src/drive/selection.ts, apps/web/src/drive/ItemMenu.tsx, apps/web/src/drive/shortcuts.ts, apps/web/src/drive/DriveInteraction.test.tsx, apps/web/src/drive/DriveScreen.tsx | TK-12 |
| [x] | TK-14 | Web: tải lên bằng New hoặc kéo thả, tiến độ từng file, PUT thẳng tới uploadUrl, tóm tắt N trong M lỗi, đang ở Recent/Starred/Trash thì vào My Drive; hộp chọn thư mục Move to; test 'SPEC-9/AC-62', 'SPEC-9/AC-65', 'SPEC-9/AC-66' | SPEC-9/AC-62, SPEC-9/AC-65, SPEC-9/AC-66 | apps/web/src/drive/UploadPanel.tsx, apps/web/src/drive/MovePicker.tsx, apps/web/src/drive/DriveUpload.test.tsx, apps/web/src/drive/DriveScreen.tsx, apps/web/src/drive/shortcuts.ts | TK-12 |
| [x] | TK-15 | Web: xem trước (ảnh, PDF qua trình xem có sẵn trong khung sandbox, văn bản dạng chữ, loại khác chỉ Tải về) và hộp chia sẻ (thêm người, vai trò, lời nhắn, danh sách quyền, gỡ, báo thư chưa gửi); test trên fixture theo SPEC-9/F-04, SPEC-9/F-06; menu cho nhiều mục chọn phải có Download (tệp nén theo SPEC-9/R-15, SPEC-9/AC-45), TK-13 đang chỉ cho một mục; nối onShare, onMove, onDownload của DriveScreen; chuyển các lời gọi DSN-3/API-05, DSN-3/API-06, DSN-3/API-07 từ DriveScreen.tsx vào api.ts; style cho menu, hộp xác nhận, thanh chọn trong drive.css theo SRC-39 | SPEC-9/F-04, SPEC-9/F-06 | apps/web/src/drive/PreviewDialog.tsx, apps/web/src/drive/ShareDialog.tsx, apps/web/src/drive/DriveDialogs.test.tsx, apps/web/src/drive/DriveInteraction.test.tsx, apps/web/src/drive/DriveScreen.tsx, apps/web/src/drive/ItemMenu.tsx, apps/web/src/drive/selection.ts, apps/web/src/drive/api.ts, apps/web/src/drive/drive.css | TK-12 |
| [x] | TK-16 | Web: mục "Drive" trong thanh điều hướng của khung hộp thư dẫn tới `/drive`, giữ đúng năm view thư của SPEC-5/AC-01; test đỏ: từ Inbox bấm "Drive" mở My Drive | SPEC-9/F-01 | apps/web/src/mail/MailLayout.tsx, apps/web/src/mail/MailLayout.test.tsx | TK-12 |
| [ ] | TK-17 | Tích hợp: e2e cho SPEC-9/F-01 tới SPEC-9/F-06 trên fixture (viết và commit, KHÔNG chạy: e2e chỉ chạy khi merge vào main) | SPEC-9/F-01, SPEC-9/F-02, SPEC-9/F-03, SPEC-9/F-04, SPEC-9/F-05, SPEC-9/F-06 | e2e/drive-ui.spec.ts | TK-13, TK-14, TK-15, TK-16, TK-06, TK-08, TK-09, TK-10, TK-11 |
| [ ] | TK-18 | CẦN GOOGLE THẬT, CẦN OWNER: thêm ca Drive vào test thật (scope `drive.file` qua domain-wide delegation: tạo thư mục gốc, tải lên, liệt kê theo thẻ, chia sẻ không thông báo) và cập nhật runbook scope thêm `drive.file` (DSN-3/RSK-05, DSN-3/IC-07) | DSN-3/RSK-05, DSN-3/IC-07 | apps/api/test/google-real/drive.real.test.ts, infra/ops/calendar-scope-runbook.md | TK-09, TK-11 |
| [x] | TK-19 | Sổ đăng ký cách ly của DSN-1/RZ-90 có Drive: bộ khẳng định dựng Drive giả, đăng ký loại "mục Drive" của alias (xem trước, cấp link tải, link nội dung) và loại "link nội dung Drive"; route không nhắm id (liệt kê, tìm) vào danh sách không nhắm id; test đỏ: test sổ đăng ký của DSN-1/RZ-90 đang đỏ vì 5 route Drive chưa đăng ký; alias B cùng hub và D khác hub gọi id của A nhận 404 như id lạ | SPEC-9/R-03, SPEC-9/AC-08 | apps/api/test/isolation/registry.ts, apps/api/test/isolation/isolation.suite.ts, apps/api/test/isolation/isolation.test.ts | TK-10 |
| [ ] | TK-20 | Drive theo SRC-60#L22, SRC-60#L25, SRC-60#L27: thanh bên có `AppNav` (PLAN-6/TK-17); nút New lớn có icon +; icon lucide theo loại tệp (thư mục, tài liệu, bảng tính, trình chiếu, PDF, ảnh, khác) trong danh sách; dòng cao 48px; dung lượng có thanh tiến độ cạnh dòng chữ của SPEC-9/R-09; test đỏ: 'SPEC-9/AC-24' thanh tiến độ có aria-valuenow đúng tỷ lệ, 'SPEC-9/AC-25' không đọc được dung lượng thì không có thanh (đã chuẩn bị mã, chờ duyệt SRC-60) | SPEC-9/AC-24, SPEC-9/AC-25 | apps/web/src/drive/DriveScreen.tsx, apps/web/src/drive/DriveScreen.test.tsx, apps/web/src/drive/drive.css, apps/web/src/drive/PreviewDialog.tsx (sửa lỗi split khi thiếu kind từ TK-15) | TK-12 |

## 8. Notes

- Owner 2026-11-05: test e2e chỉ chạy khi merge vào main (CI của PR); TK-17 viết và commit tệp e2e nhưng không chạy.
- Runner chỉ chạy typecheck và test của task; toàn bộ test nhanh chạy một lần sau mỗi đợt merge; tối đa 3 runner mỗi đợt.
- Migration lấy số 0042 vì 0041 là của Lịch (PLAN-9/TK-02).
- SPEC-9/AC-06 (alias có thẻ 125 byte bị từ chối) không còn cần vì DSN-3/DEC-06 chọn thẻ là id tài khoản 36 byte: TK-03 chứng minh thẻ luôn dưới 124 byte. Owner có thể bỏ SPEC-9/AC-06 bằng revision SPEC-9.
- DSN-3/RSK-02: bảng alias_drive_root, drive_star, drive_upload_session phải vào danh sách khôi phục khi PLAN-5/TK-13 viết restore-tables.ts.
- Thư viện mới: archiver (DSN-3/DEC-04, SRC-57#L26), thêm ở TK-10.
- TK-01: máy chủ Drive giả coi `contains` là chuỗi con không phân biệt hoa thường (Google khớp theo tiền tố từ); fullText tìm trong tên và `content` gieo sẵn; Trash thư mục thì hậu duệ có explicitlyTrashed=false.
- TK-04: gốc mới hơn bị trùng được để lại, rỗng, sau khi chuyển mục con về gốc cũ nhất (DSN-3/RZ-01 không nói xóa).
- TK-05: `loadOwnItem` dùng chung cho các task sau (id lạ, không mang thẻ, trong Trash cùng một 404); sắp theo name, modifiedTime, size (SRC-1#L176); breadcrumb rỗng ở view recent, starred, trash; con trỏ trang của Starred là `<created_at>|<file_id>`.
- TK-07, TK-09, TK-11 thêm route nhắm id vào loại Drive trong test/isolation/registry.ts (DSN-1/RZ-90), vì vậy phụ thuộc TK-19.
- TK-10: không phiên gọi link nội dung trả 401 (SessionGuard trước, mọi route /api/drive mang @Roles('alias') theo SPEC-9/AC-09), lệch chữ "không phiên → 404" của DSN-3/RZ-10; alias khác vẫn 404. Sửa ở revision DSN-3 tới. `missing` là `{id, name}`; tên tệp nén `<thư mục>.zip` hoặc `drive.zip`; loại Google khác Doc, Sheet vào `missing`.
- TK-06: dịch vụ tìm đọc thành viên riêng của DriveReadService bằng ngoặc vuông; TK-07 đưa các hàm đó thành public. Chuỗi tìm chỉ có dấu cách đang được nhận; TK-07 trim rồi trả 400.
- TK-12: chữ tự chọn chờ owner (một số tiếng Anh: "Name", "Location", "Owner", "Last modified", "Size", "Shared", "Try again", "Load more"; câu rỗng theo view; "Thư mục này không còn. Đã quay về My Drive."); breadcrumb tính My Drive là một cấp; cỡ dạng "3,5 GB".
- TK-19: loại "mục Drive" trong registry.ts đang để modify, delete là notApplicable; TK-07, TK-08 thay bằng thao tác thật khi thêm route. Bộ khẳng định tạo trước gốc Drive của A, B, D để đếm lệnh ghi Google chỉ tính lệnh của alias lạ.
- TK-13: chữ tự chọn chờ owner ("Gắn sao", "Đã gắn sao", "Remove star", "Đã chọn N", "Chuyển N mục vào Trash? Có thể khôi phục từ Trash.", "Xóa vĩnh viễn N mục? Việc này không hoàn tác được.", "Tên mới", "Rename", "Hủy", câu lỗi hàng loạt); phím `n` để TK-14 nối menu New; mở file đặt `?preview=<id>` cho TK-15.
- TK-07: tên thư mục rỗng trả 422 `NAME_EMPTY` (web hiện câu); di chuyển lên một tệp trả 422 `NOT_A_FOLDER`; parentId là tệp trả 404; registry có thêm thao tác tạo thư mục con vì POST /api/drive/folders nhắm id qua parentId.
- TK-14: chữ tự chọn chờ owner ("New", "New folder", "File upload", "Tải lên", "Thả tệp vào đây để tải lên", "Xong", câu lỗi 413, 409, 503, 422, 507, "Move to", "Move here", "Không có thư mục con.", "N trong M không di chuyển được"); khung tải lên, vùng thả và hộp chọn thư mục chưa có style, TK-15 làm trong drive.css.
