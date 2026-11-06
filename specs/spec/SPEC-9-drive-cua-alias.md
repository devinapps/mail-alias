---
id: SPEC-9
title: Drive của alias
version: 0.1.0
status: approved
owner: HoaNguyen
flow: project
depth: outline
risk: high
review:
parent: [BRIEF-1@1.0.0]
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-06
approved_hash: sha256:25ea1c91f7401b32c6878108
---

# SPEC-9: Drive của alias

<!-- Skyline SPEC (project flow, outline): the trunk. Scope, glossary, key data, states and main transitions, rules with their conditions, permissions, main flows and stated NFR, every row with its Source: enough to agree scope and estimate. Acceptance criteria, decision tables, exact guards and boundaries come with skyline:detail (depth: full), required before design or planning. One row, one fact. Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). Each unknown becomes a CLARIFY marker; never guess. -->

## 1. Scope

Hiện thực BRIEF-1/C-34, BRIEF-1/C-35, BRIEF-1/C-36, BRIEF-1/C-37, BRIEF-1/C-38, BRIEF-1/C-39, BRIEF-1/C-40, BRIEF-1/C-41, BRIEF-1/C-42, BRIEF-1/C-43, và áp các ràng buộc BRIEF-1/K-15, BRIEF-1/K-16, BRIEF-1/K-17, BRIEF-1/K-18, BRIEF-1/K-19, BRIEF-1/K-20. Danh sách file được chia sẻ tới alias (BRIEF-1/C-45 tới BRIEF-1/C-56), tài liệu Docs và Sheets (BRIEF-1/C-57 trở đi) và mở file bằng trình soạn của Google qua SSO (BRIEF-1/C-71) thuộc SPEC riêng.

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | My Drive của alias | Thư mục gốc riêng của một alias trong Drive của hub | SRC-1#L175 |
| T-02 | Thẻ chủ sở hữu | Thuộc tính riêng của app gắn trên mọi file và thư mục app tạo cho một alias, nêu alias đó; chỉ backend đặt, không bao giờ nhận từ hay trả về trình duyệt | SRC-1#L276, SRC-1#L423 |
| T-03 | Mục | Một file hoặc thư mục trong My Drive của alias | SRC-1#L176 |
| T-04 | Trash | Nơi chứa mục đã chuyển vào thùng rác, khôi phục được | SRC-1#L190 |
| T-05 | Hạn mức alias | Dung lượng tối đa một alias được dùng, tính cả mục trong Trash | SRC-1#L185 |
| T-06 | Phiên tải lên | Phiên tải thẳng từ trình duyệt lên Google cho đúng một file, do backend mở với tên, thư mục, thẻ chủ sở hữu và kích thước đã cố định | SRC-1#L280, SRC-1#L428 |
| T-07 | Người nhận chia sẻ | Địa chỉ được alias cấp quyền Viewer, Commenter hoặc Editor trên một mục | SRC-1#L192 |
| T-08 | Alias cùng hub | Alias khác dùng chung hộp thư hub với alias đang đăng nhập | SRC-1#L195, SRC-1#L431 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | AliasDrive.root | tham chiếu tới thư mục gốc của alias | có | mỗi alias đúng một (R-01) | SRC-1#L175 |
| DF-02 | Item.name | văn bản | có | R-05 | SRC-1#L180 |
| DF-03 | Item.kind | thư mục, file thường, Google Doc, Google Sheet | có | | SRC-1#L176, SRC-1#L430 |
| DF-04 | Item.owner_tag | thẻ chủ sở hữu | có | R-02; không tới trình duyệt | SRC-1#L276 |
| DF-05 | Item.parent | thư mục chứa | có | | SRC-1#L181 |
| DF-06 | Item.size | byte | có với file | | SRC-1#L176, SRC-1#L184 |
| DF-07 | Item.modified_at | thời điểm | có | | SRC-1#L176 |
| DF-08 | Item.starred | boolean | có | | SRC-1#L182 |
| DF-09 | Item.trashed | boolean | có | R-11 | SRC-1#L190, SRC-1#L426 |
| DF-10 | Item.shared | boolean (huy hiệu đã chia sẻ) | có | | SRC-1#L176 |
| DF-11 | Access.recipient, Access.role | địa chỉ; Viewer, Commenter, Editor | có | R-13 | SRC-1#L192 |
| DF-12 | Quota.cap | byte | có | cấu hình được, mặc định 10 GB (R-08) | SRC-1#L185 |
| DF-13 | Upload.max_size | byte | có | cấu hình được, mặc định 256 MB (R-07) | SRC-1#L184 |

## 4. States

| Code | Machine | State | Kind |
| --- | --- | --- | --- |
| S-01 | Mục | active | initial |
| S-02 | Mục | trashed | normal |
| S-03 | Mục | deleted | terminal |

| Code | From | Event | Guard | To | Rules |
| --- | --- | --- | --- | --- | --- |
| X-01 | S-01 | alias chuyển vào Trash | R-03 | S-02 | R-11 |
| X-02 | S-02 | alias khôi phục | R-03 | S-01 | R-11 |
| X-03 | S-02 | alias xóa vĩnh viễn sau xác nhận | R-03 | S-03 | R-12 |

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Mỗi alias có đúng một thư mục gốc riêng trong Drive của hub, tạo lúc cấp phát alias (SPEC-2/R-04); alias chưa có thì app tạo bù khi mở Drive; khi tham chiếu đã lưu mất hoặc sai, app gắn lại vào thư mục có sẵn, không tạo cái thứ hai | SRC-1#L175, SRC-55#L20 |
| R-02 | Mọi mục app tạo cho alias mang thẻ chủ sở hữu của alias đó; thẻ chỉ backend đặt, dài tối đa 124 byte cùng khóa, không bao giờ nhận từ hay trả về trình duyệt | SRC-1#L276, SRC-1#L423 |
| R-03 | Mọi danh sách (thư mục, Recent, Starred, Trash, tìm kiếm, tổng dung lượng) chỉ gồm mục mang thẻ của alias, giới hạn nằm trong truy vấn gửi Drive; trước mọi thao tác trên một mục, mục không mang thẻ của alias được trả lời y như không tồn tại | SRC-1#L277, SRC-1#L278, SRC-1#L422 |
| R-04 | Trình duyệt không bao giờ thấy hộp thư hub là chủ, người sửa cuối hay người chia sẻ của mục; cột Chủ sở hữu ghi "tôi", Sửa lần cuối chỉ có ngày | SRC-1#L279, SRC-1#L424 |
| R-05 | Tên mục được làm sạch trước khi lưu (ký tự điều khiển và xuống dòng thành dấu cách, chuỗi dấu cách gộp thành một, bỏ dấu cách đầu và cuối); từ chối tên rỗng hoặc dài quá 500 byte UTF-8; chấp nhận "/", chữ không phải Latin và tên trùng trong cùng thư mục; mục chỉ được nhận diện bằng id | SRC-1#L180, SRC-1#L427 |
| R-06 | Mọi lệnh ghi Drive (tải lên, đổi tên, chia sẻ, di chuyển) được xác nhận bằng đọc lại; Drive nhận mà không áp dụng thì báo riêng, không báo thành công | SRC-1#L179, SRC-1#L183, SRC-1#L192, SRC-1#L433 |
| R-07 | Nhận file đơn, kể cả file rỗng, tới cỡ tối đa cấu hình được (mặc định 256 MB); từ chối file lớn hơn trước khi truyền dữ liệu; file lưu ra lớn hơn kích thước khai báo thì bị gỡ và lượt tải báo lỗi | SRC-1#L184 |
| R-08 | Mỗi alias có hạn mức cấu hình được (mặc định 10 GB) tính cả Trash; từ chối lượt tải vượt hạn mức hoặc khi không xác định được dung lượng đang dùng, trước khi ghi; Google từ chối vì kho chung đầy là lỗi riêng | SRC-1#L185, SRC-1#L425 |
| R-09 | Thanh bên hiện dung lượng alias đã dùng trên hạn mức theo đơn vị nhị phân của Google Drive; không biết dung lượng thì ghi "Storage usage unavailable" và Drive vẫn dùng được; số liệu cả tổ chức nếu hiện thì ghi rõ là của tổ chức | SRC-1#L186, SRC-1#L485 |
| R-10 | Tải về và xem trước chỉ qua backend sau khi kiểm sở hữu; trình duyệt không bao giờ nhận credential của Drive hub hay link tải của Google; tải lên thẳng Google chỉ qua phiên tải lên cho đúng một file | SRC-1#L280, SRC-1#L428, SRC-1#L429 |
| R-11 | Xóa là chuyển vào Trash, có xác nhận và khôi phục về đúng thư mục cũ; mục trong Trash coi như không tồn tại với mọi thao tác trừ Khôi phục và Xóa vĩnh viễn, không hiện ở mọi view trừ Trash | SRC-1#L190, SRC-1#L426 |
| R-12 | Xóa vĩnh viễn chỉ sau xác nhận rõ "không hoàn tác được"; xóa mục đã mất báo thành công | SRC-1#L191 |
| R-13 | Alias cấp quyền Viewer, Commenter hoặc Editor cho một địa chỉ, kèm lời nhắn tùy chọn; vai trò hay địa chỉ sai bị từ chối trước khi đổi gì; Google không gửi thông báo, app tự gửi thư từ địa chỉ alias; alias xem được ai có quyền và gỡ quyền của mọi người trừ chủ lưu trữ, gỡ theo id quyền | SRC-1#L192, SRC-1#L193, SRC-1#L194, SRC-1#L432 |
| R-14 | Chia sẻ tới alias cùng hub bị từ chối có giải thích trước khi gọi Google, không gửi thư, danh sách quyền không đổi | SRC-1#L195, SRC-1#L431 |
| R-15 | Tải về file của mình tới cỡ tối đa; Google Docs và Sheets tải về bằng export sang PDF hoặc Office trong giới hạn export của Google, không export được thì nói lý do và đề nghị mở trong trình soạn; thư mục và nhiều mục chọn tải thành một tệp nén giữ cấu trúc, mục không đưa vào được thì báo, không bỏ im lặng | SRC-1#L187, SRC-1#L188, SRC-1#L430 |
| R-16 | Xem trước chỉ cho danh sách loại không chạy được mã (PNG, JPEG, GIF, WebP, BMP, AVIF, PDF, TXT, CSV, Markdown); không bao giờ hiện nội dung file dưới dạng markup; HTML, XHTML, XML, SVG chỉ cho tải về | SRC-1#L189, SRC-1#L282 |
| R-17 | Duyệt thư mục: con trực tiếp không gồm Trash, cột sao, tên kèm biểu tượng loại và huy hiệu chia sẻ, chủ, sửa lần cuối, cỡ; thư mục đứng trước; sắp theo cột; breadcrumb bắt đầu ở My Drive, không bao giờ hiện thư mục trên nó hay thư mục không thuộc alias; mọi danh sách tải thêm trang tới được mọi mục | SRC-1#L176, SRC-1#L281, SRC-1#L328 |
| R-18 | View Recent liệt kê mọi mục của alias ở mọi thư mục, không gồm Trash, sửa mới nhất trước, sắp theo thời điểm sửa chứ không theo lần xem của hub; view Starred liệt kê mục gắn sao | SRC-1#L177, SRC-1#L182, SRC-1#L424 |
| R-19 | Alias tạo thư mục con, đổi tên, di chuyển một hay nhiều mục sang thư mục khác của mình (chọn thư mục hoặc kéo thả), gắn và bỏ sao; không di chuyển thư mục vào chính nó hay thư mục con của nó | SRC-1#L178, SRC-1#L179, SRC-1#L181, SRC-1#L182 |
| R-20 | Tải lên một hay nhiều file vào thư mục hiện tại bằng New hoặc kéo thả, có tiến độ và kết quả từng file; đang ở Recent, Starred hay Trash thì file vào My Drive; file chỉ đánh dấu xong khi backend xác nhận cỡ và thư mục đã lưu khớp | SRC-1#L183 |
| R-21 | Thao tác như Google Drive: double-click hoặc Enter mở mục, menu chuột phải chỉ có thao tác hợp lệ cho mọi mục đang chọn, chọn bằng click, Shift, Ctrl/Cmd, phím tắt `/`, `n`, mũi tên, Enter, Delete, Ctrl/Cmd-A, Escape; phím tắt không chạy khi đang gõ trong ô chữ | SRC-1#L196, SRC-1#L197, SRC-1#L198, SRC-1#L199 |
| R-22 | Tìm trong toàn bộ Drive của alias theo tên và nội dung file; kết quả chỉ gồm mục của alias không ở Trash, hiện vị trí; chuỗi tìm có dấu nháy hay cú pháp truy vấn được tìm như văn bản thuần | SRC-1#L200 |

## 6. Permissions

| Code | Action | BRIEF-1/A-01 | BRIEF-1/A-02 |
| --- | --- | --- | --- |
| P-01 | Xem, tải về, xem trước mục của mình | R-03 | N |
| P-02 | Tạo, đổi tên, di chuyển, gắn sao, tải lên | R-03 | N |
| P-03 | Chuyển vào Trash, khôi phục, xóa vĩnh viễn | R-03 | N |
| P-04 | Chia sẻ và gỡ quyền | R-03 | N |

## 7. Flows

### F-01 Duyệt và tìm

1. Alias mở Drive; nếu chưa có My Drive thì app tạo hoặc gắn lại (R-01).
2. Alias thấy nội dung thư mục, breadcrumb, dung lượng ở thanh bên (R-17, R-09).
3. Alias chuyển Recent, Starred, Trash, hoặc tìm theo tên và nội dung (R-18, R-11, R-22).

### F-02 Tải lên

1. Alias chọn file bằng New hoặc kéo thả (R-20).
2. App kiểm cỡ tối đa và hạn mức trước khi truyền dữ liệu, rồi mở phiên tải lên cho từng file (R-07, R-08, R-10).
3. Alias thấy tiến độ; file xong khi backend đọc lại khớp (R-06, R-20).
4. Đường lỗi: vượt cỡ hay hạn mức thì từ chối ngay với lý do; Google báo kho chung đầy thì báo lỗi riêng (R-07, R-08).

### F-03 Sắp xếp

1. Alias tạo thư mục, đổi tên, di chuyển, gắn sao (R-19, R-05).
2. App đọc lại sau mỗi lệnh ghi; Drive nhận mà không áp dụng thì báo riêng (R-06).

### F-04 Tải về và xem trước

1. Alias tải một file, nhiều mục hay một thư mục thành tệp nén (R-15).
2. Alias xem trước ảnh, PDF, văn bản trong app (R-16).
3. Đường lỗi: Doc hay Sheet vượt giới hạn export thì nói lý do và đề nghị mở trong trình soạn (R-15).

### F-05 Thùng rác

1. Alias chuyển mục vào Trash sau xác nhận (X-01, R-11).
2. Từ Trash, alias khôi phục về thư mục cũ hoặc xóa vĩnh viễn sau xác nhận (X-02, X-03, R-12).

### F-06 Chia sẻ

1. Alias chia sẻ mục cho một địa chỉ với vai trò và lời nhắn (R-13).
2. Chia sẻ tới alias cùng hub bị từ chối có giải thích (R-14).
3. App đọc lại danh sách quyền, gửi thư từ alias; alias xem và gỡ quyền (R-06, R-13).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Hiệu năng | p95 thời gian phản hồi liệt kê thư mục Drive, tới gấp ba số người dùng ra mắt | ≤ 2 giây | SRC-1#L333 |
| N-02 | Sẵn sàng | phần trăm thời gian Drive dùng được mỗi tháng | ≥ 99,5% | SRC-1#L352 |
| N-03 | Kiểm tra định kỳ | thời gian giữa hai lần health check liệt kê file Drive của mỗi hub | ≤ 15 phút | SRC-1#L370 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |

## 11. Out of scope

- Danh sách file được chia sẻ tới alias (BRIEF-1/C-45 tới BRIEF-1/C-56): SPEC "Shared with me" riêng.
- Tạo và sửa Google Docs, Sheets trong app (BRIEF-1/C-57 trở đi): SPEC tài liệu riêng.
- Mở file bằng trình soạn của Google qua SSO (BRIEF-1/C-71): SPEC SSO riêng; nút mở Doc/Sheet trong R-21 dẫn tới đó.
- Công cụ admin chuyển file của nhân viên Workspace sang Drive của alias (BRIEF-1/C-44, SRC-1#L361): pha sau, cùng việc chuyển hộp thư nhân viên thành alias (SRC-55#L24).
- Các mục Recent, di chuyển và gắn sao, tải nhiều mục thành tệp nén, xem trước, thao tác kiểu Google Drive, tìm kiếm và dung lượng ở thanh bên làm cùng pha với các mục Must (SRC-55#L22).

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-11-06 | Claude | Outline từ BRIEF-1 và SRC-1 |
| 0.1.0 | 2026-11-06 | Claude | Áp câu trả lời SRC-55 |
| 0.1.0 | 2026-11-06 | HoaNguyen | Approved as an outline (scope baseline) |
