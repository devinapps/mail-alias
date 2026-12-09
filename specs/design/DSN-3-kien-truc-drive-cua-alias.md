---
id: DSN-3
title: Kiến trúc Drive của alias
version: 0.1.1
status: approved
owner: HoaNguyen
risk: high
review:
parent: [SPEC-9@0.4.0]
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-07
approved_hash: sha256:09c3ec664be690fc3303d25f
---

# DSN-3: Kiến trúc Drive của alias

<!-- Skyline DESIGN: how the SPEC is built. Every rule of the parent SPEC gets an RZ row, every data field a DM row. Decisions list options; the owner chooses and the choice cites the owner's words (SRC). -->

## 1. Scope

Kiến trúc cho My Drive của alias theo SPEC-9, xây trên DSN-1: danh tính Google không key và token theo scope (DSN-1/CMP-05), đường gửi thư send-as của Mail (DSN-1/CMP-06), guard phiên và vai trò (DSN-1/CMP-14), PostgreSQL (DSN-1/CMP-15), link tải ký HMAC của tệp tạm (DSN-1/CMP-12), bước cấp phát `drive_folder` (DSN-1/CMP-04, DSN-1/RZ-25), giới hạn `limits.drive_upload_bytes` và `limits.drive_quota_per_alias_bytes` đã có trong cấu hình (DSN-1/DM-40, DSN-1/DM-41). Thay bản hoãn của bước `drive_folder` bằng bản gọi Google thật, như DSN-2 đã làm với bước `calendar`.

## 2. Components

| Code | Component | Responsibility | Path |
| --- | --- | --- | --- |
| CMP-01 | Drive API | Controller và service Drive của alias: liệt kê theo view, chi tiết, tạo thư mục, đổi tên, di chuyển, gắn sao, Trash, khôi phục, xóa vĩnh viễn, tìm, dung lượng; chọn thư mục gốc từ alias đăng nhập | apps/api/src/drive |
| CMP-02 | Alias root store | Gắn thư mục gốc với alias, tạo lúc cấp phát và tạo bù khi mở, gắn lại khi tham chiếu mất | apps/api/src/drive/alias-root |
| CMP-03 | Owner guard | Dựng điều kiện thẻ chủ sở hữu cho mọi truy vấn Drive và kiểm thẻ trên mọi mục trước mọi thao tác; một chỗ duy nhất đọc và đặt thẻ | apps/api/src/drive/owner-tag.ts |
| CMP-04 | Drive Google client | Drive API v3 qua mạo danh hub: files list, get, create, update (đổi tên, di chuyển, trashed), delete, export, permissions create, list, delete, mở phiên tải resumable; luôn `sendNotificationEmail=false`; đọc lại sau ghi | apps/api/src/google/drive.client.ts |
| CMP-05 | Upload service | Kiểm cỡ và hạn mức trong khóa theo alias, mở phiên tải resumable cố định tên, thư mục, thẻ, cỡ; xác nhận sau tải; gỡ file sai cỡ | apps/api/src/drive/upload |
| CMP-06 | Content service | Stream tải về, export Doc và Sheet, tệp nén nhiều mục, xem trước theo danh sách loại cho phép; mọi lượt sau kiểm sở hữu, phát qua link ký | apps/api/src/drive/content |
| CMP-07 | Share service | Kiểm người nhận, chặn alias cùng hub, cấp quyền không thông báo của Google, đọc lại, gửi thư từ alias qua DSN-1/CMP-06, gỡ quyền theo id | apps/api/src/drive/share |
| CMP-08 | Web Drive | Màn hình Drive: thanh bên, breadcrumb, bảng mục, view My Drive, Recent, Starred, Trash, tìm, menu chuột phải, chọn nhiều, phím tắt, kéo thả, tiến độ tải, xem trước, hộp chia sẻ | apps/web/src/drive |

## 3. Data mapping

| Code | Spec field | Storage | Notes |
| --- | --- | --- | --- |
| DM-01 | SPEC-9/DF-01 | PostgreSQL alias_drive_root(account_id uuid PRIMARY KEY FK → account ON DELETE CASCADE, folder_id text NOT NULL, created_at) | Thư mục gốc cũng mang thẻ chủ sở hữu, để gắn lại được khi dòng này mất (SPEC-9/R-01) |
| DM-02 | SPEC-9/DF-02 | Google: name | Làm sạch theo SPEC-9/R-05 trước khi gửi |
| DM-03 | SPEC-9/DF-03 | Google: mimeType (`application/vnd.google-apps.folder`, `.document`, `.spreadsheet`, còn lại là file thường) | |
| DM-04 | SPEC-9/DF-04 | Google: appProperties `owner` = id tài khoản (UUID dạng chữ nhỏ, DEC-06) | appProperties chỉ app đặt và đọc được; khóa cộng giá trị ≤ 124 byte (SRC-1#L423); chỉ app ghi nên giá trị luôn ở một dạng chuẩn, truy vấn khớp chính xác dạng đó |
| DM-05 | SPEC-9/DF-05 | Google: parents (đúng một cha) | |
| DM-06 | SPEC-9/DF-06 | Google: size, quotaBytesUsed | Mục không báo cỡ tính 0 (SPEC-9/R-08) |
| DM-07 | SPEC-9/DF-07 | Google: modifiedTime | Hiện theo múi giờ công ty (DSN-1/DM-44, SRC-56#L26) |
| DM-08 | SPEC-9/DF-08 | PostgreSQL drive_star(account_id FK → account ON DELETE CASCADE, file_id text, created_at, PRIMARY KEY(account_id, file_id)) theo DEC-02 | Trạng thái riêng từng alias giữ trong app (BRIEF-1/K-18) |
| DM-09 | SPEC-9/DF-09 | Google: trashed, explicitlyTrashed; trước khi chuyển vào Trash, thư mục cha cũ ghi ở appProperties `trashedFrom`; view Trash chỉ liệt kê mục `explicitlyTrashed`, mục con bị Trash theo cha đi cùng cha khi khôi phục hay xóa vĩnh viễn; Khôi phục về cha cũ, cha không còn hay đang ở Trash thì về gốc (SRC-56#L22) |
| DM-10 | SPEC-9/DF-10 | Google: shared | |
| DM-11 | SPEC-9/DF-11 | Google: permissions (id, emailAddress, role) | Gỡ theo id quyền (SPEC-9/R-13) |
| DM-12 | SPEC-9/DF-12 | Cấu hình `limits.drive_quota_per_alias_bytes` (DSN-1/DM-41, mặc định 10 737 418 240) | |
| DM-13 | SPEC-9/DF-13 | Cấu hình `limits.drive_upload_bytes` (DSN-1/DM-40, mặc định 268 435 456) | |
| DM-14 | SPEC-9/T-06 | PostgreSQL drive_upload_session(id uuid PRIMARY KEY, account_id FK → account ON DELETE CASCADE, folder_id, name, declared_size bigint, file_id text NULL, status enum open/done/failed, created_at) | Giữ chỗ hạn mức cho lượt đang tải (SPEC-9/R-08); phiên `open` quá 24 giờ thôi giữ chỗ và bị job dọn đánh `failed` (giá trị thiết kế); file Google mang appProperties `upload` = id phiên để API-09 tìm đúng file mà không tin id do trình duyệt gửi |

## 4. Interfaces

| Code | Operation | Input | Output | Errors | Covers |
| --- | --- | --- | --- | --- | --- |
| API-01 | `GET /api/drive/items?view=folder\|recent\|starred\|trash&folder=&sort=&order=&pageToken=` | Cookie phiên alias; fixtures/drive-list.request.json | 200 `{items[{id, name, kind, size, modifiedAt, starred, shared}], breadcrumb[{id, name}], nextPageToken}`; thư mục trước khi xem thư mục; fixtures/drive-list.response.json, fixtures/drive-list.empty.response.json | 400 view lạ SPEC-9/R-03; 404 thư mục không thuộc alias hay đã mất SPEC-9/R-03, SPEC-9/R-17; 401, 403 admin | SPEC-9/R-01, SPEC-9/R-03, SPEC-9/R-04, SPEC-9/R-11, SPEC-9/R-17, SPEC-9/R-18, SPEC-9/P-01, SPEC-9/F-01 |
| API-02 | `GET /api/drive/search?q=&pageToken=` | fixtures/drive-search.request.json | 200 `{items[{…, location}], nextPageToken}`; fixtures/drive-search.response.json | 401, 403 | SPEC-9/R-22, SPEC-9/R-03 |
| API-03 | `GET /api/drive/usage` | fixtures/drive-usage.request.json | 200 `{usedBytes, capBytes}` hoặc `{unavailable: true}`; fixtures/drive-usage.response.json | | SPEC-9/R-09, SPEC-9/R-08 |
| API-04 | `POST /api/drive/folders` | `{parentId, name}`; fixtures/drive-folder-create.request.json | 201 `{item}` đọc lại; fixtures/drive-folder-create.response.json | 422 tên rỗng hay quá 500 byte SPEC-9/R-05; 404 cha không thuộc alias | SPEC-9/R-02, SPEC-9/R-05, SPEC-9/R-06, SPEC-9/R-19, SPEC-9/F-03 |
| API-05 | `PATCH /api/drive/items/:id` | `{name?, parentId?, starred?}`; fixtures/drive-item-update.request.json | 200 `{item}` đọc lại; tên rỗng hay không đổi trả 200 không gọi Drive; fixtures/drive-item-update.response.json | 404 SPEC-9/R-03; 422 `NAME_TOO_LONG`, `MOVE_INTO_SELF` SPEC-9/R-05, SPEC-9/R-19; 502 `NOT_APPLIED` khi đọc lại khác SPEC-9/R-06; fixtures/drive-item-update.not-applied.response.json | SPEC-9/R-05, SPEC-9/R-06, SPEC-9/R-19, SPEC-9/X-04, SPEC-9/F-03 |
| API-06 | `POST /api/drive/items/trash`, `POST /api/drive/items/restore` | `{ids[]}`; fixtures/drive-trash.request.json | 200 `{done[], failed[{id, code}], restoredToRoot[]}`; fixtures/drive-trash.response.json | 404 từng id theo SPEC-9/R-03 | SPEC-9/R-11, SPEC-9/X-01, SPEC-9/X-02, SPEC-9/F-05 |
| API-07 | `POST /api/drive/items/delete-forever` | `{ids[]}`; fixtures/drive-delete.request.json | 200 `{done[]}`; id không tìm thấy hay không thuộc alias cũng nằm trong `done` (SRC-56#L20); fixtures/drive-delete.response.json | | SPEC-9/R-12, SPEC-9/X-03, SPEC-9/F-05 |
| API-08 | `POST /api/drive/uploads` | `{parentId, name, size}`; fixtures/drive-upload-open.request.json | 201 `{sessionId, uploadUrl}`; fixtures/drive-upload-open.response.json | 413 `FILE_TOO_LARGE` kèm `{max}` SPEC-9/R-07, fixtures/drive-upload-open.too-large.response.json; 409 `QUOTA_EXCEEDED` kèm `{needed, left, cap}` SPEC-9/R-08; 503 `USAGE_UNAVAILABLE` SPEC-9/R-08; fixtures/drive-upload-open.quota.response.json | SPEC-9/R-07, SPEC-9/R-08, SPEC-9/R-10, SPEC-9/R-20, SPEC-9/F-02 |
| API-09 | `POST /api/drive/uploads/:sessionId/complete` | fixtures/drive-upload-complete.request.json | 200 `{item}` khi cỡ và thư mục khớp; fixtures/drive-upload-complete.response.json | 422 `SIZE_MISMATCH` (file bị gỡ) SPEC-9/R-07; 507 `ORG_STORAGE_FULL` SPEC-9/R-08 | SPEC-9/R-06, SPEC-9/R-07, SPEC-9/R-20 |
| API-10 | `POST /api/drive/downloads` | `{ids[]}`; fixtures/drive-download.request.json | 200 `{url, name, missing[]}`: link ký 300 giây tới file, bản export hoặc tệp nén; fixtures/drive-download.response.json | 404 SPEC-9/R-03; 422 `EXPORT_TOO_LARGE` SPEC-9/R-15, fixtures/drive-download.export-too-large.response.json | SPEC-9/R-10, SPEC-9/R-15, SPEC-9/F-04 |
| API-11 | `GET /api/drive/content/:token` | Token ký | Stream nội dung; Content-Disposition attachment, hoặc inline cho loại xem trước; Content-Type cố định theo danh sách cho phép, `X-Content-Type-Options: nosniff` | 404 token sai, 410 hết hạn | SPEC-9/R-10, SPEC-9/R-16 |
| API-12 | `GET /api/drive/items/:id/preview` | fixtures/drive-preview.request.json | 200 `{name, size, kind, previewUrl\|null}`; null khi loại không xem trước; fixtures/drive-preview.response.json | 404 SPEC-9/R-03, SPEC-9/R-11 | SPEC-9/R-16, SPEC-9/F-04 |
| API-13 | `GET /api/drive/items/:id/permissions`, `POST`, `DELETE /api/drive/items/:id/permissions/:permissionId` | POST `{email, role, note}`; fixtures/drive-share.request.json | 200 `{permissions[{id, email, role, isOwner}], emailSent}`; fixtures/drive-share.response.json | 422 vai trò hay địa chỉ sai SPEC-9/R-13; 409 `SAME_HUB_ALIAS` SPEC-9/R-14; 502 `NOT_APPLIED` khi đọc lại không có quyền SPEC-9/R-06; fixtures/drive-share.same-hub.response.json | SPEC-9/R-06, SPEC-9/R-13, SPEC-9/R-14, SPEC-9/P-04, SPEC-9/F-06 |

## 5. Rule realization

| Code | Spec rule | Component | Enforcement |
| --- | --- | --- | --- |
| RZ-01 | SPEC-9/R-01 | CMP-02, CMP-04, DSN-1/CMP-04 | `GoogleWorkspacePreparer.ensureDriveFolder` thay bản hoãn của bước `drive_folder`: tạo thư mục tên là địa chỉ alias trong My Drive của hub, appProperties `owner` và `root=1`, INSERT alias_drive_root. Mỗi request Drive đọc dòng alias_drive_root; không có dòng hoặc `files.get` trả 404 hay trashed → trong `pg_advisory_xact_lock(hashtext('drv:' \|\| account_id))` (bước cấp phát dùng cùng khóa) tìm `appProperties has {owner, root=1}`; thấy một thì gắn lại, thấy nhiều thì dùng cái `createdTime` cũ nhất, chuyển mục con của các gốc mới hơn vào gốc cũ nhất và ghi log warn, không thấy thì tạo |
| RZ-02 | SPEC-9/R-02 | CMP-03, CMP-04, CMP-05 | Chỉ CMP-03 đặt appProperties `owner`; DTO không có trường thẻ; mọi phản hồi dựng từ danh sách trường cố định không gồm appProperties; thẻ là id tài khoản 36 byte, vì vậy khóa cộng giá trị luôn dưới 124 byte; alias xóa rồi tạo lại cùng địa chỉ có id mới, không thấy file cũ |
| RZ-03 | SPEC-9/R-03 | CMP-03, CMP-01, DSN-1/CMP-14 | Mọi `files.list` mang `appProperties has { key='owner' and value='<thẻ>' }` ghép bằng hàm escape duy nhất (dấu nháy và gạch chéo ngược); trước mọi thao tác theo id: `files.get(fields=appProperties,trashed,parents)`, thẻ khác (khớp nguyên chuỗi với dạng chuẩn) → 404 giống id không tồn tại; view chỉ nhận một trong bốn giá trị, lạ → 400; controller `@Roles('alias')` (DSN-1/RZ-16) |
| RZ-04 | SPEC-9/R-04 | CMP-01 | Phản hồi chỉ có trường trong danh sách cố định (không owners, lastModifyingUser, sharingUser); web hiện "tôi" ở cột Chủ sở hữu và ngày theo `company.timezone` |
| RZ-05 | SPEC-9/R-05 | CMP-01, CMP-08 | Hàm làm sạch duy nhất: thay ký tự điều khiển U+0000..U+001F, U+007F..U+009F và dấu xuống dòng Unicode U+2028, U+2029 bằng dấu cách, gộp chuỗi dấu cách, trim; rỗng khi tạo → 422; rỗng hay bằng tên cũ khi đổi tên → 200 không gọi Drive; `Buffer.byteLength > 500` → 422 |
| RZ-06 | SPEC-9/R-06 | CMP-01, CMP-04, CMP-05, CMP-07 | Sau mọi ghi: `files.get` hoặc `permissions.list` đọc lại; khác yêu cầu → 502 `NOT_APPLIED` và web hiện câu riêng, không báo thành công |
| RZ-07 | SPEC-9/R-07 | CMP-05 | API-08 từ chối `size > limits.drive_upload_bytes` (413) trước khi mở phiên; API-09 đọc `files.get(size, parents)`: cỡ khác `declared_size` hay cha khác → xóa file, 422 `SIZE_MISMATCH` |
| RZ-08 | SPEC-9/R-08 | CMP-05, CMP-01 | API-08 trong `pg_advisory_xact_lock(hashtext('quota:' \|\| account_id))`: dùng = tổng `quotaBytesUsed` của mục mang thẻ (kể cả trashed, mục không báo cỡ tính 0; với file không phải Google Doc hay Sheet, quotaBytesUsed bằng size) cộng `declared_size` các phiên `open` dưới 24 giờ của alias; đọc tổng lỗi → 503; dùng + cỡ mới > hạn mức → 409 kèm needed, left, cap; ngược lại INSERT phiên `open` rồi mới mở phiên Google. Tổng hỏi Drive mỗi lần (DEC-03). Google trả `storageQuotaExceeded` → 507 `ORG_STORAGE_FULL` |
| RZ-09 | SPEC-9/R-09 | CMP-01, CMP-08 | API-03 trả used và cap; lỗi đọc → `unavailable`; web hiện "X of 10 GB used" bằng đơn vị nhị phân (1 GB = 2^30 byte), unavailable hiện "Storage usage unavailable" |
| RZ-10 | SPEC-9/R-10 | CMP-05, CMP-06 | Không token hub nào ra khỏi backend; tải lên: backend mở phiên resumable (`uploadType=resumable`, header `Origin` = `web.origin` để trình duyệt PUT được qua CORS, `X-Upload-Content-Length` = cỡ khai báo, metadata name, parents, appProperties owner và upload) và chỉ đưa trình duyệt URL phiên; tải về và xem trước: link ký HMAC 300 giây theo cùng cách của DSN-1/CMP-12 nhưng claims riêng `{aliasId, fileIds[], mode: download, export, archive hay preview, exp}` (tối đa 100 id); API-11 đòi phiên của đúng alias trong claims, alias khác hay không phiên → 404 |
| RZ-11 | SPEC-9/R-11 | CMP-01 | Trash và xóa vĩnh viễn một thư mục: duyệt hậu duệ trước, có mục không mang thẻ thì từ chối thư mục đó (`failed` mã `FOREIGN_DESCENDANT`), không đụng mục của alias khác; Trash: ghi appProperties `trashedFrom` = cha hiện tại rồi `trashed=true`, đọc lại; mọi đọc ngoài view trash lọc `trashed=false`; thao tác khác trên mục trashed → 404; khôi phục: cha `trashedFrom` còn, mang thẻ và không trashed thì về đó, ngược lại chuyển cha về gốc và đưa id vào `restoredToRoot` (SRC-56#L22) |
| RZ-12 | SPEC-9/R-12 | CMP-01 | `files.delete` chỉ khi mục mang thẻ và trashed; mục mang thẻ mà chưa ở Trash → `failed` mã `NOT_IN_TRASH`; id không tìm thấy, không mang thẻ hay Google trả 404 đều vào `done` và không làm gì (SRC-56#L20); web chỉ gọi sau hộp xác nhận |
| RZ-13 | SPEC-9/R-13 | CMP-07, DSN-1/CMP-06 | Kiểm vai trò trong {reader, commenter, writer} và địa chỉ hợp lệ trước khi gọi, so địa chỉ sau `trim().toLowerCase()`; `permissions.create(sendNotificationEmail=false)`; `permissions.list` đọc lại, không thấy → 502 không gửi thư; địa chỉ lưu khác thì trả địa chỉ đã lưu; gửi thư từ alias (send-as) tiêu đề `<tên alias> shared "<tên>" with you`, lỗi gửi thì `emailSent=false`; gỡ bằng `permissions.delete(permissionId)`, 404 coi là thành công; quyền owner không gỡ được |
| RZ-14 | SPEC-9/R-14 | CMP-07 | Trước khi gọi Google: người nhận (sau `toLowerCase()`) là địa chỉ hub hoặc nằm trong danh sách alias của cùng hub (bảng account) → 409; sau khi gọi: quyền trả về có role owner hoặc là hub → không ghi nhận, 409 |
| RZ-15 | SPEC-9/R-15 | CMP-06 | File không phải Google Doc hay Sheet: stream `files.get(alt=media)`; Doc: export PDF, Sheet: export XLSX; Google từ chối export vì cỡ → 422 kèm lời đề nghị mở trong trình soạn; nhiều mục hay thư mục: duyệt cây chỉ qua mục mang thẻ và không trashed, nén stream bằng archiver (DEC-04), mục lỗi đưa vào `missing` |
| RZ-16 | SPEC-9/R-16 | CMP-06, CMP-08 | Danh sách cho phép mimeType (so sau bỏ tham số và hạ chữ): image/png, jpeg, gif, webp, bmp, avif, application/pdf, text/plain, text/csv, text/markdown; HTML, XHTML, XML, SVG không bao giờ ở danh sách; văn bản hiện bằng text node; PDF mở bằng trình xem có sẵn của trình duyệt trong khung `sandbox` từ link ký inline (DEC-05) |
| RZ-17 | SPEC-9/R-17 | CMP-01, CMP-08 | Thư mục: `orderBy=folder,modifiedTime desc` mặc định, sắp theo cột ở server bằng `orderBy` của Drive, tên dùng `name_natural` để thứ tự tự nhiên giữ nguyên qua mọi trang; `pageSize=100`, `nextPageToken`; breadcrumb dựng bằng cách đi lên cha tới gốc của alias hoặc thư mục đầu không mang thẻ; web thu phần giữa khi sâu hơn 4 cấp; thư mục mất → 404 và web quay về My Drive; trạng thái tải, rỗng, lỗi theo SRC-39 dòng 61-63 (SRC-56#L24) |
| RZ-18 | SPEC-9/R-18 | CMP-01 | Recent: truy vấn thẻ và `trashed=false`, `orderBy=modifiedTime desc`, không ưu tiên thư mục; Starred: đọc drive_star của alias theo `created_at desc`, trang 100 dòng (con trỏ là created_at), `files.get` từng mục kèm kiểm thẻ và `trashed=false`, bỏ và xóa dòng trỏ tới mục đã mất |
| RZ-19 | SPEC-9/R-19 | CMP-01 | Tạo thư mục: CMP-03 gắn thẻ; di chuyển: kiểm đích mang thẻ, là thư mục, không phải chính nó hay hậu duệ (đi lên cha của đích), `files.update(addParents, removeParents)`; gắn sao theo DM-08 |
| RZ-20 | SPEC-9/R-20 | CMP-05, CMP-08 | Web gửi API-08 cho từng file, PUT nội dung thẳng tới uploadUrl có tiến độ, rồi API-09; đang ở Recent, Starred, Trash thì parentId là gốc và chuyển view; tóm tắt "N trong M lượt tải lỗi" |
| RZ-21 | SPEC-9/R-21 | CMP-08 | Mô hình chọn (anchor, dải chọn bằng Shift, bật tắt Ctrl/Cmd), menu dựng từ giao các thao tác hợp lệ của từng mục chọn theo view; phím tắt bắt ở cấp trang, bỏ qua khi tiêu điểm ở ô nhập trừ Escape, không `preventDefault` cho Cmd-N; thanh chọn nằm phủ, không đẩy danh sách |
| RZ-22 | SPEC-9/R-22 | CMP-01, CMP-03 | `files.list` với `(name contains '<q>' or fullText contains '<q>')` cộng điều kiện thẻ và `trashed=false`, q đi qua hàm escape của CMP-03; vị trí dựng bằng cha trực tiếp |

## 6. Decisions

| Code | Question | Options | Chosen | Source |
| --- | --- | --- | --- | --- |
| DEC-01 | Scope Drive ghi cấp cho backend | (a) `drive.file`: chỉ file app tạo hay mở; (b) `drive`: toàn bộ Drive của hub | (a) `drive.file`, thêm vào scopes.ts; xác nhận chạy qua delegation ở test Google thật | SRC-57#L20 |
| DEC-02 | Lưu dấu sao ở đâu (SPEC-9/DF-08) | (a) Bảng PostgreSQL drive_star(account_id, file_id); (b) trường starred của Drive | (a) bảng PostgreSQL drive_star | SRC-57#L22 |
| DEC-03 | Tính dung lượng đang dùng | (a) Hỏi Drive mỗi lần tải (tổng quotaBytesUsed của mục mang thẻ); (b) sổ dung lượng trong PostgreSQL cập nhật theo mỗi ghi | (a) hỏi Drive mỗi lần tải lên | SRC-57#L24 |
| DEC-04 | Thư viện nén tệp zip dạng stream | (a) archiver (MIT); (b) yazl (MIT) | (a) archiver | SRC-57#L26 |
| DEC-06 | Giá trị thẻ chủ sở hữu (SPEC-9/DF-04) | (a) id tài khoản (UUID, 36 byte, không đổi suốt đời tài khoản); (b) địa chỉ alias dạng chữ nhỏ | (a) id tài khoản | SRC-58#L20 |
| DEC-05 | Xem trước PDF | (a) trình xem PDF có sẵn của trình duyệt, nội dung inline từ link ký; (b) pdf.js (Apache-2.0) vẽ trong trang | (a) trình xem PDF có sẵn của trình duyệt | SRC-57#L28 |

## 7. Implementation constraints

| Code | Constraint | Source |
| --- | --- | --- |
| IC-01 | Mọi truy vấn Drive mang điều kiện thẻ chủ sở hữu và mọi thao tác theo id kiểm thẻ trước; mục chỉ nhận diện bằng id | BRIEF-1/K-15 |
| IC-02 | Trạng thái theo từng alias (gắn sao) và các trường về người của Google không tới trình duyệt | BRIEF-1/K-18 |
| IC-03 | Mục trong Trash coi như không tồn tại trừ Khôi phục và Xóa vĩnh viễn; mọi lệnh ghi xác nhận bằng đọc lại | BRIEF-1/K-19 |
| IC-04 | Mọi lượt tải về và xem trước đi qua backend sau kiểm quyền; tải lên lớn đi thẳng Google qua phiên resumable do backend mở | BRIEF-1/K-17 |
| IC-05 | Chia sẻ tới alias cùng hub bị từ chối trước khi gọi Google | BRIEF-1/K-20 |
| IC-06 | Hạn mức từng alias do app tự kiểm; kho chung là của cả tổ chức | BRIEF-1/K-16 |
| IC-08 | CMP-04 chỉ xin token scope `drive.file`; scope `drive.readonly` đã có trong scopes.ts giữ cho health check (DSN-1/RZ-88) và module Shared with me sau này | SRC-57#L20 |
| IC-07 | Thêm scope Drive ghi phải nhập lại toàn bộ danh sách scope ở trang ủy quyền domain-wide và cập nhật infra/ops/calendar-scope-runbook.md | SRC-1#L421 |

## 8. Risks

| Code | Risk | Impact | Mitigation |
| --- | --- | --- | --- |
| RSK-01 | Truy vấn tổng dung lượng trên alias có nhiều mục chậm | Mở phiên tải chậm | Tổng phân trang trong khóa theo alias; đo ở PLAN, nếu chậm thì đổi theo DEC-03 (b) |
| RSK-02 | Bảng mới chưa có trong danh sách khôi phục của DSN-1/RZ-83 | Khôi phục bỏ sót liên kết thư mục gốc | PLAN-5/TK-13 thêm alias_drive_root, drive_upload_session; liên kết mất thì RZ-01 gắn lại theo thẻ |
| RSK-03 | Google báo ghi thành công mà không áp dụng (SRC-1#L433) | Người dùng tưởng đã lưu | Đọc lại sau mọi ghi (RZ-06) |
| RSK-05 | `drive.file` qua domain-wide delegation chưa được thử với Google thật (SRC-57#L20) | Mọi lệnh Drive ghi lỗi nếu scope không đủ | Thêm ca Drive vào test Google thật của PLAN-9/TK-22; lỗi thì quay lại DEC-01 (b) |
| RSK-06 | `drive.file` gắn với OAuth client của service account: đổi service account thì app không thấy file cũ, RZ-01 có thể tạo gốc thứ hai | Alias mất file | Service account của mỗi môi trường cố định; runbook ghi không đổi client khi đã có dữ liệu |
| RSK-04 | Alias đã cấp phát khi bước `drive_folder` còn hoãn chưa có thư mục gốc | Lần mở đầu chậm hơn | RZ-01 tạo bù (SRC-55#L20) |

## 9. Diagrams

```mermaid
flowchart LR
  W["CMP-08 Web Drive"] -->|"API-08"| U["CMP-05 Upload service"]
  U --> G["CMP-04 Drive Google client"]
  W -->|"PUT nội dung"| GU["Google resumable"]
  W -->|"API-01"| A["CMP-01 Drive API"]
  A --> O["CMP-03 Owner guard"]
  O --> G
  W -->|"API-10, API-11"| C["CMP-06 Content service"]
  C --> G
```

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-11-06 | Claude | Bản nháp đầu từ SPEC-9 0.2.0 |
| 0.1.0 | 2026-11-06 | Claude | Gộp review specs/review/DSN-3-0.1.0.md |
| 0.1.0 | 2026-11-06 | HoaNguyen | Approved |
| 0.1.1 | 2026-12-07 | HoaNguyen | Approved revision of 0.1.0 (patch): repin SPEC-9 0.4.0: chỉ đổi trích dẫn design system 1.5 và hình minh họa view rỗng, hành vi không đổi; review skipped: DSN-3 chỉ repin sang SPEC-9 0.4.0, SPEC-9 chỉ đổi trích dẫn design system 1.5 và hình minh họa view rỗng, hành vi không đổi |
