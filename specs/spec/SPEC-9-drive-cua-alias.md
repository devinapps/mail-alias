---
id: SPEC-9
title: Drive của alias
version: 0.4.0
status: approved
owner: HoaNguyen
flow: project
depth: full
risk: high
review:
parent: [BRIEF-1@1.1.0]
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-07
approved_hash: sha256:7e7a02941f1d058811c0ee85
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
| DF-09 | Item.trashed | boolean | có | R-11 | SRC-1#L190, SRC-1#L426, SRC-56#L22 |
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
| X-04 | S-01 | alias đổi tên, di chuyển, gắn sao, chia sẻ | R-03 | S-01 | R-05, R-06, R-13, R-19 |

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Mỗi alias có đúng một thư mục gốc riêng trong Drive của hub, tạo lúc cấp phát alias (SPEC-2/R-04); alias chưa có thì app tạo bù khi mở Drive; khi tham chiếu đã lưu mất hoặc sai, app gắn lại vào thư mục có sẵn, không tạo cái thứ hai; thấy hai thư mục gốc cho một alias thì dùng cái cũ nhất và ghi cảnh báo cho vận hành | SRC-1#L175, SRC-55#L20 |
| R-02 | Mọi mục app tạo cho alias mang thẻ chủ sở hữu của alias đó; thẻ chỉ backend đặt, dài tối đa 124 byte cùng khóa, không bao giờ nhận từ hay trả về trình duyệt | SRC-1#L276, SRC-1#L423 |
| R-03 | Mọi danh sách (thư mục, Recent, Starred, Trash, tìm kiếm, tổng dung lượng) chỉ gồm mục mang thẻ của alias, giới hạn nằm trong truy vấn gửi Drive; trước mọi thao tác trên một mục, mục không mang thẻ của alias được trả lời y như không tồn tại (xóa vĩnh viễn trả lời theo R-12); so khớp thẻ chính xác, chữ hoa và chữ nhỏ coi như nhau, thẻ chỉ là tiền tố của địa chỉ alias không khớp; chuỗi có nháy, gạch chéo ngược hay cú pháp truy vấn không mở rộng được kết quả; yêu cầu một view không có thì bị từ chối, không rơi về view khác; quyền admin bị từ chối với mọi chức năng Drive của alias (SPEC-1/R-16) | SRC-1#L277, SRC-1#L278, SRC-1#L422, SRC-1#L258 |
| R-04 | Trình duyệt không bao giờ thấy hộp thư hub là chủ, người sửa cuối hay người chia sẻ của mục; cột Chủ sở hữu ghi "tôi", Sửa lần cuối chỉ có ngày theo múi giờ công ty (SRC-56#L26) | SRC-1#L279, SRC-1#L424, SRC-56#L26 |
| R-05 | Tên mục được làm sạch trước khi lưu (ký tự điều khiển và xuống dòng thành dấu cách, chuỗi dấu cách gộp thành một, bỏ dấu cách đầu và cuối); khi tạo thư mục, tên rỗng bị từ chối với thông báo rõ; khi đổi tên, lưu tên rỗng hoặc không đổi thì không làm gì; tên dài quá 500 byte UTF-8 bị từ chối; chấp nhận "/", chữ không phải Latin và tên trùng trong cùng thư mục; mục chỉ được nhận diện bằng id | SRC-1#L178, SRC-1#L179, SRC-1#L180, SRC-1#L427 |
| R-06 | Mọi lệnh ghi Drive (tải lên, đổi tên, chia sẻ, di chuyển) được xác nhận bằng đọc lại; Drive nhận mà không áp dụng thì báo riêng, không báo thành công | SRC-1#L179, SRC-1#L183, SRC-1#L192, SRC-1#L433 |
| R-07 | Nhận file đơn, kể cả file rỗng, tới cỡ tối đa cấu hình được (mặc định 256 MB); từ chối file lớn hơn trước khi truyền dữ liệu; file lưu ra lớn hơn kích thước khai báo thì bị gỡ và lượt tải báo lỗi; cỡ lưu khác cỡ khai báo theo bất kỳ chiều nào thì file đó không được đánh dấu xong (R-20) | SRC-1#L184 |
| R-08 | Mỗi alias có hạn mức cấu hình được (mặc định 10 GB theo đơn vị nhị phân của Google Drive, 10 × 2^30 byte) tính cả Trash; mục Drive không báo cỡ (thư mục, Google Docs, Sheets) tính 0; các lượt tải đồng thời của một alias cộng lại cũng không được vượt hạn mức; từ chối lượt tải vượt hạn mức hoặc khi không xác định được dung lượng đang dùng, trước khi ghi; Google từ chối vì kho chung đầy là lỗi riêng | SRC-1#L185, SRC-1#L425 |
| R-09 | Thanh bên hiện dung lượng alias đã dùng trên hạn mức theo đơn vị nhị phân của Google Drive (ở w375 không có thanh bên: thanh dung lượng nằm dưới hàng chọn view, theo quy tắc hàng chọn view w375 của SPEC-5 4.0.0, rule thứ 22); không biết dung lượng thì ghi "Storage usage unavailable" và Drive vẫn dùng được; số liệu cả tổ chức nếu hiện thì ghi rõ là của tổ chức | SRC-1#L186, SRC-1#L485, SRC-151#L48 |
| R-10 | Tải về và xem trước chỉ qua backend sau khi kiểm sở hữu; trình duyệt không bao giờ nhận credential của Drive hub hay link tải của Google; tải lên thẳng Google chỉ qua phiên tải lên cho đúng một file | SRC-1#L280, SRC-1#L428, SRC-1#L429 |
| R-11 | Xóa là chuyển vào Trash, có xác nhận và khôi phục về đúng thư mục cũ; thư mục cũ đang ở Trash hoặc đã bị xóa thì mục về My Drive và người dùng được báo (SRC-56#L22); mục trong Trash coi như không tồn tại với mọi thao tác trừ Khôi phục và Xóa vĩnh viễn, không hiện ở mọi view trừ Trash | SRC-1#L190, SRC-1#L426 |
| R-12 | Xóa vĩnh viễn chỉ sau xác nhận rõ "không hoàn tác được"; xóa mục đã mất báo thành công; xóa vĩnh viễn một id không tìm thấy hoặc không thuộc alias đều báo thành công và không làm gì, để không lộ mục của alias khác (SRC-56#L20); trong Trash phím Delete hay Backspace là Xóa vĩnh viễn với cùng xác nhận, ở view khác là chuyển vào Trash | SRC-1#L191, SRC-56#L20 |
| R-13 | Alias cấp quyền Viewer, Commenter hoặc Editor cho một địa chỉ, kèm lời nhắn tùy chọn; vai trò hay địa chỉ sai bị từ chối trước khi đổi gì; Google không gửi thông báo, app tự gửi thư từ địa chỉ alias; alias xem được ai có quyền và gỡ quyền của mọi người trừ chủ lưu trữ, gỡ theo id quyền | SRC-1#L192, SRC-1#L193, SRC-1#L194, SRC-1#L432 |
| R-14 | Chia sẻ tới alias cùng hub bị từ chối có giải thích trước khi gọi Google, không gửi thư, danh sách quyền không đổi; sau khi gọi Google, mục quyền Google trả về là của chủ sở hữu thì không bao giờ được ghi nhận là quyền mới | SRC-1#L195, SRC-1#L431 |
| R-15 | Tải về file của mình tới cỡ tối đa; Google Docs và Sheets tải về bằng export sang PDF hoặc Office trong giới hạn export của Google, không export được thì nói lý do và đề nghị mở trong trình soạn; thư mục và nhiều mục chọn tải thành một tệp nén giữ cấu trúc, mục không đưa vào được thì báo, không bỏ im lặng; tệp nén không bao giờ chứa mục không thuộc alias hay mục trong Trash | SRC-1#L187, SRC-1#L188, SRC-1#L430 |
| R-16 | Xem trước chỉ cho danh sách loại không chạy được mã (PNG, JPEG, GIF, WebP, BMP, AVIF, PDF, TXT, CSV, Markdown); không bao giờ hiện nội dung file dưới dạng markup; HTML, XHTML, XML, SVG chỉ cho tải về | SRC-1#L189, SRC-1#L282 |
| R-17 | Duyệt thư mục: con trực tiếp không gồm Trash, cột sao, tên kèm biểu tượng loại và huy hiệu chia sẻ, chủ, sửa lần cuối, cỡ; thư mục đứng trước; sắp theo cột; breadcrumb bắt đầu ở My Drive, không bao giờ hiện thư mục trên nó hay thư mục không thuộc alias, đường dẫn sâu hơn 4 cấp thu phần giữa thành dấu ba chấm có tooltip hiện mọi thư mục trên đường dẫn; thư mục hay view rỗng có câu báo rỗng riêng; mọi danh sách tải thêm trang tới được mọi mục, trang đầu hiện không chờ trang sau, thứ tự giữ nguyên qua các trang; tên sắp tự nhiên ('file 10' sau 'file 9'); mở thư mục không còn tồn tại thì báo và quay về My Drive | SRC-1#L176, SRC-1#L281, SRC-1#L328 |
| R-18 | View Recent liệt kê mọi mục của alias ở mọi thư mục, không gồm Trash, sửa mới nhất trước, sắp theo thời điểm sửa chứ không theo lần xem của hub; view Starred liệt kê mục gắn sao | SRC-1#L177, SRC-1#L182, SRC-1#L424 |
| R-19 | Alias tạo thư mục con, đổi tên, di chuyển một hay nhiều mục sang thư mục khác của mình (chọn thư mục hoặc kéo thả), gắn và bỏ sao; không di chuyển thư mục vào chính nó hay thư mục con của nó | SRC-1#L178, SRC-1#L179, SRC-1#L181, SRC-1#L182 |
| R-20 | Tải lên một hay nhiều file vào thư mục hiện tại bằng New hoặc kéo thả, có tiến độ và kết quả từng file; đang ở Recent, Starred hay Trash thì file vào My Drive; file chỉ đánh dấu xong khi backend xác nhận cỡ và thư mục đã lưu khớp | SRC-1#L183 |
| R-21 | Thao tác như Google Drive: double-click hoặc Enter mở mục, menu chuột phải chỉ có thao tác hợp lệ cho mọi mục đang chọn, chọn bằng click, Shift, Ctrl/Cmd, phím tắt `/`, `n`, mũi tên, Enter, Delete, Ctrl/Cmd-A, Escape; phím tắt không chạy khi đang gõ trong ô chữ | SRC-1#L196, SRC-1#L197, SRC-1#L198, SRC-1#L199 |
| R-22 | Tìm trong toàn bộ Drive của alias theo tên và nội dung file; kết quả chỉ gồm mục của alias không ở Trash, hiện vị trí; chuỗi tìm có dấu nháy hay cú pháp truy vấn được tìm như văn bản thuần | SRC-1#L200 |

<!-- decision: R-07 -->
| C: Kích thước khai báo ≤ cỡ tối đa | C: Kích thước lưu thực tế ≤ kích thước khai báo | A: Kết quả |
| --- | --- | --- |
| N | - | từ chối ngay, nêu cỡ tối đa, không truyền dữ liệu |
| Y | Y | nhận file |
| Y | N | gỡ file đã lưu, báo lượt tải lỗi |

<!-- decision: R-08 -->
| C: Đọc được dung lượng đang dùng | C: Đang dùng + kích thước mới ≤ hạn mức | A: Kết quả |
| --- | --- | --- |
| N | - | từ chối "không kiểm được dung lượng", không coi là 0 |
| Y | Y | cho tải |
| Y | N | từ chối, nêu cỡ cần, chỗ còn lại, hạn mức và rằng Trash vẫn tính |

<!-- decision: R-14 -->
| C: Người nhận là alias cùng hub | C: Vai trò và địa chỉ hợp lệ | A: Kết quả |
| --- | --- | --- |
| Y | - | từ chối có giải thích, không gọi Google, không gửi thư |
| N | N | từ chối trước khi đổi gì |
| N | Y | cấp quyền, đọc lại, gửi thư từ alias |

<!-- decision: R-16 -->
| C: Loại trong danh sách xem trước (ảnh, PDF, văn bản) | C: Loại là HTML, XHTML, XML hoặc SVG | A: Kết quả |
| --- | --- | --- |
| Y | N | xem trước trong app, nội dung văn bản hiện dạng chữ |
| N | Y | chỉ tải về |
| N | N | chỉ tải về |
| Y | Y | chỉ tải về (HTML, XHTML, XML, SVG không bao giờ nằm trong danh sách xem trước) |

## 6. Permissions

| Code | Action | BRIEF-1/A-01 | BRIEF-1/A-02 |
| --- | --- | --- | --- |
| P-01 | Xem, tải về, xem trước mục của mình | R-03 | N |
| P-02 | Tạo, đổi tên, di chuyển, gắn sao, tải lên | R-03 | N |
| P-03 | Chuyển vào Trash, khôi phục, xóa vĩnh viễn | R-03 | N |
| P-04 | Chia sẻ và gỡ quyền | R-03 | N |

## 7. Flows

### F-01 Duyệt và tìm

1. Alias mở Drive; chưa có My Drive thì app tạo bù, tham chiếu mất thì gắn lại (R-01).
2. Alias thấy nội dung thư mục (thư mục trước, sửa mới nhất trước), breadcrumb từ My Drive, dung lượng ở thanh bên (ở w375 dưới hàng chọn view, theo quy tắc hàng chọn view w375 của SPEC-5 4.0.0, rule thứ 22; R-17, R-09).
3. Alias sắp theo cột, tải thêm trang tới mục cuối (R-17).
4. Alias chuyển Recent, Starred, Trash, hoặc tìm theo tên và nội dung (R-18, R-11, R-22).
5. Đang tải: danh sách hiện dòng skeleton (SRC-158#L67) (áp cho Drive theo SRC-56#L24). Thư mục hay view rỗng: câu giải thích ngắn theo view kèm hình minh họa, không nút (SRC-158#L68). Lỗi: banner trên danh sách có Thử lại, giữ dữ liệu đã tải (SRC-158#L69).
6. Đường lỗi: thư mục không còn tồn tại thì báo và quay về My Drive (R-17).

### F-02 Tải lên

1. Alias chọn file bằng New hoặc kéo thả; đang ở Recent, Starred, Trash thì file vào My Drive và màn hình chuyển sang đó (R-20).
2. App kiểm cỡ tối đa và hạn mức trước khi truyền dữ liệu, rồi mở phiên tải lên cho từng file (R-07, R-08, R-10).
3. Alias thấy tiến độ từng file; file xong khi backend đọc lại cỡ và thư mục khớp (R-06, R-20).
4. Đường lỗi: vượt cỡ hay hạn mức thì từ chối ngay với lý do; không đọc được dung lượng thì từ chối; Google báo kho chung đầy thì báo lỗi riêng; file nào lỗi hiện lỗi riêng và tóm tắt "N trong M lượt tải lỗi" (R-07, R-08, R-20).

### F-03 Sắp xếp

1. Alias tạo thư mục con (tên mặc định "Untitled folder"), đổi tên, di chuyển bằng chọn thư mục hay kéo thả, gắn sao (R-19, R-05).
2. App đọc lại sau mỗi lệnh ghi và hiện tên Drive đã lưu; Drive nhận mà không áp dụng thì báo riêng (R-06).
3. Đường lỗi: tên rỗng hay quá 500 byte bị từ chối; di chuyển thư mục vào chính nó hay thư mục con bị từ chối có giải thích (R-05, R-19).
4. Thao tác hàng loạt áp cho mọi mục chọn và báo "N trong M không ... được" cho mục lỗi (R-21).

### F-04 Tải về và xem trước

1. Alias tải một file, nhiều mục hay một thư mục thành tệp nén giữ cấu trúc (R-15).
2. Alias xem trước ảnh, PDF, văn bản trong app, có tên, cỡ, loại và nút Tải về (R-16).
3. Đường lỗi: Doc hay Sheet vượt giới hạn export thì nói lý do và đề nghị mở trong trình soạn; mục không đưa vào tệp nén được thì báo (R-15).

### F-05 Thùng rác

1. Alias chuyển mục vào Trash sau xác nhận "có thể khôi phục từ Trash"; mục biến khỏi My Drive, Recent, Starred và kết quả tìm (X-01, R-11).
2. Từ Trash, alias khôi phục về thư mục cũ, hoặc xóa vĩnh viễn sau cảnh báo "không hoàn tác được" (X-02, X-03, R-12).
3. Đường lỗi: thao tác khác trên mục trong Trash trả "not found"; mở mục trong Trash hiện "khôi phục trước" (R-11).

### F-06 Chia sẻ

1. Alias chia sẻ mục cho một địa chỉ với vai trò và lời nhắn (R-13).
2. Chia sẻ tới alias cùng hub bị từ chối có giải thích (R-14).
3. App đọc lại danh sách quyền; Drive nhận mà không có quyền mới thì báo chia sẻ lỗi, không gửi thư; Drive lưu địa chỉ khác thì xác nhận hiện địa chỉ đã lưu (R-06, R-13).
4. App gửi thư từ alias; cấp quyền được mà thư lỗi thì báo riêng hai việc (R-13).
5. Alias xem danh sách quyền, chủ lưu trữ đứng cuối không có nút gỡ; gỡ quyền được xác nhận bằng đọc lại (R-13).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |
| AC-01 | Alias A mới cấp phát | A mở Drive hai lần | Không thư mục gốc mới nào được tạo; cả hai lần dùng cùng thư mục | R-01, F-01 |
| AC-02 | Alias A từ trước khi có bước cấp phát Drive, chưa có thư mục gốc | A mở Drive | Đúng một thư mục gốc được tạo và gắn cho A | R-01, F-01 |
| AC-03 | Tham chiếu thư mục gốc của A bị xóa, thư mục vẫn còn trên Drive | A mở Drive | App gắn lại thư mục cũ, không tạo cái thứ hai | R-01 |
| AC-04 | A có hai thư mục gốc, tạo lúc 9:00 và 9:05 | A mở Drive | Dùng thư mục 9:00; vận hành có cảnh báo | R-01 |
| AC-05 | A tạo thư mục con và tải lên một file | Kiểm thuộc tính trên Drive | Cả hai mang thẻ chủ sở hữu của A; không phản hồi API nào chứa thẻ | R-02 |
| AC-06 | Địa chỉ alias khiến khóa cộng thẻ dài 125 byte, và địa chỉ khác dài đúng 124 byte | Admin tạo hai alias đó | Alias 125 byte bị từ chối; alias 124 byte được tạo | R-02 |
| AC-07 | File của alias B cùng hub, gắn sao, nằm trong cùng thư mục với A | A mở thư mục, Recent, Starred, tìm tên file, xem dung lượng | File của B không có ở đâu, không tính vào dung lượng của A | R-03, P-01 |
| AC-08 | Id thư mục gốc của hub và id file của B | A gọi mở, liệt kê, tải lên vào, tải về, đổi tên, di chuyển, gắn sao, chuyển Trash, khôi phục, chia sẻ, xem quyền, gỡ quyền | Mọi lệnh trả "not found" như id không tồn tại; xóa vĩnh viễn thì theo R-12 (AC-93) | R-03, P-01, P-02, P-03, P-04 |
| AC-09 | Admin đã đăng nhập | Admin gọi mọi API Drive của alias | Bị từ chối | P-01, P-02, P-03, P-04 |
| AC-10 | File của A | A mở danh sách | Cột Chủ sở hữu ghi "tôi"; Sửa lần cuối chỉ có ngày; phản hồi không chứa địa chỉ hub | R-04 |
| AC-11 | Tên gồm 2 dấu cách, "báo", một ký tự xuống dòng, "cáo", 3 dấu cách, "quý", 2 dấu cách | A tạo thư mục với tên đó | Tên lưu là "báo cáo quý" | R-05, F-03 |
| AC-12 | Tên tiếng Việt 300 ký tự, 501 byte UTF-8 | A đổi tên | Bị từ chối | R-05 |
| AC-13 | Tên 500 byte UTF-8 | A đổi tên | Được lưu | R-05 |
| AC-14 | Thư mục có "a/b" và một mục cũng tên "a/b" | A tạo thêm mục "a/b" | Được nhận; hai mục cùng tên tồn tại, phân biệt bằng id | R-05 |
| AC-15 | Tên rỗng hoặc chỉ dấu cách | A tạo thư mục | Bị từ chối với thông báo rõ | R-05, F-03 |
| AC-16 | Drive trả thành công khi đổi tên nhưng đọc lại vẫn tên cũ | A đổi tên | A được báo đổi tên không có hiệu lực | R-06, X-04, F-03 |
| AC-17 | Cỡ tối đa 256 MB | A tải file 0 byte và file đúng 268 435 456 byte | Cả hai tải thành công | R-07, F-02 |
| AC-18 | Cỡ tối đa 256 MB | A tải file 268 435 457 byte | Bị từ chối ngay, thông báo nêu 256 MB, không truyền dữ liệu | R-07, F-02 |
| AC-19 | File lưu ra lớn hơn kích thước khai báo | Backend kiểm sau tải | File bị gỡ, lượt tải báo lỗi | R-07 |
| AC-20 | Hạn mức 10 737 418 240 byte, đang dùng 10 736 369 664 byte gồm cả file trong Trash | A tải file 1 048 576 byte | Được tải, dung lượng đúng bằng hạn mức | R-08, F-02 |
| AC-21 | Hạn mức 10 737 418 240 byte, đang dùng 10 736 369 664 byte | A tải file 1 048 577 byte | Bị từ chối, nêu cỡ cần, chỗ còn lại, hạn mức và rằng Trash vẫn tính | R-08, F-02 |
| AC-22 | Không đọc được dung lượng đang dùng | A tải file | Bị từ chối "không kiểm được dung lượng" | R-08, F-02 |
| AC-23 | Google từ chối vì kho chung đầy, A còn dưới hạn mức | A tải file | Lỗi riêng về kho chung, khác lỗi hạn mức | R-08 |
| AC-24 | A dùng 3 758 096 384 byte trên hạn mức 10 737 418 240 byte | A mở Drive | Thanh bên hiện thanh và chữ "3,5 GB of 10 GB used" theo đơn vị nhị phân | R-09, F-01 |
| AC-25 | Không đọc được dung lượng | A mở Drive | Thanh bên ghi "Storage usage unavailable"; danh sách vẫn hiện | R-09 |
| AC-26 | A tải về, xem trước và tải lên | Kiểm phản hồi, trang, cookie, bộ nhớ trình duyệt | Không có token Drive của hub; tên file không là link tải hay thumbnail của Google | R-10 |
| AC-27 | A mở phiên tải lên | A dùng phiên đó tải file thứ hai hoặc đổi cỡ | Google từ chối | R-10 |
| AC-28 | Mục trong My Drive | A chuyển vào Trash | Hộp xác nhận nêu có thể khôi phục; sau đó mục biến khỏi My Drive, Recent, Starred và kết quả tìm | R-11, X-01, F-05 |
| AC-29 | Mục trong Trash, đến từ thư mục "Báo cáo" | A khôi phục | Mục về lại "Báo cáo" | R-11, X-02, F-05 |
| AC-30 | Mục trong Trash | A đổi tên, chia sẻ, tải về | Trả "not found" | R-11 |
| AC-31 | Mục trong Trash | A mở mục | Hiện "khôi phục trước"; không mở được | R-11, F-05 |
| AC-32 | File "hop-dong.pdf" trong Trash | A bấm Xóa vĩnh viễn, đọc hộp cảnh báo, rồi xác nhận | Hộp cảnh báo ghi không hoàn tác được; sau xác nhận "hop-dong.pdf" không còn trong Trash và mọi lệnh trên id đó trả "not found" | R-12, X-03, F-05 |
| AC-33 | Mục đã bị xóa | A xóa vĩnh viễn lần nữa | Trả thành công | R-12 |
| AC-34 | File của A | A chia sẻ cho "khach@example.com" quyền Viewer kèm lời nhắn | Danh sách quyền đọc lại có khách là Viewer; khách nhận thư từ địa chỉ A với tiêu đề '<tên A> shared "<tên file>" with you', có link, quyền, lời nhắn và dòng nói trả lời tới A; không nhận thư từ Google | R-13, F-06 |
| AC-35 | File của A | A chia sẻ với vai trò "Owner" hoặc địa chỉ "khong-hop-le" | Bị từ chối, danh sách quyền không đổi | R-13, F-06 |
| AC-36 | Drive nhận yêu cầu chia sẻ nhưng đọc lại không có quyền mới | A chia sẻ | A được báo chia sẻ lỗi; không thư nào được gửi | R-06, R-13, F-06 |
| AC-37 | Drive lưu địa chỉ khác dạng đã gõ | A chia sẻ | Xác nhận hiện địa chỉ Drive đã lưu | R-13 |
| AC-38 | Cấp quyền được nhưng gửi thư lỗi | A chia sẻ | A được báo riêng: quyền đã cấp, thư chưa gửi | R-13, F-06 |
| AC-39 | File có quyền của khách | A mở danh sách quyền và gỡ quyền khách | Chủ lưu trữ ghi rõ, đứng cuối, không có nút gỡ; sau khi gỡ, đọc lại không còn khách | R-13, F-06 |
| AC-40 | Quyền của khách đã bị gỡ | A gỡ lần nữa | Không báo lỗi | R-13 |
| AC-41 | Alias B cùng hub với A | A chia sẻ file cho B | Thông báo không có gì được chia sẻ; không thư; danh sách quyền không đổi; không gọi Google | R-14, F-06 |
| AC-42 | File 200 MB của A | A tải về | Nhận đúng tên gốc và nội dung y hệt | R-15, F-04 |
| AC-43 | Google Doc của A | A tải về | Nhận bản export PDF hoặc Office | R-15, F-04 |
| AC-44 | Google Doc vượt giới hạn export | A tải về | Thông báo nêu lý do kích thước và đề nghị mở trong trình soạn | R-15, F-04 |
| AC-45 | Chọn 3 file và 1 thư mục có thư mục con | A tải về | Một tệp nén có đủ các mục, giữ cấu trúc thư mục | R-15, F-04 |
| AC-46 | Trong lựa chọn có một mục không đưa vào tệp nén được | A tải về | Tệp nén có các mục còn lại; A được báo mục bị thiếu | R-15 |
| AC-47 | Các file PNG, JPEG, GIF, WebP, BMP, AVIF, PDF, TXT, CSV, Markdown | A xem trước từng file | Ảnh hiện dạng ảnh, PDF trong trình xem, văn bản dạng chữ; có tên, cỡ, loại và nút Tải về | R-16, F-04 |
| AC-48 | File SVG chứa script, file TXT chứa thẻ HTML | A mở xem trước | SVG chỉ có Tải về, script không chạy; TXT hiện nguyên thẻ dạng chữ | R-16 |
| AC-49 | File loại "IMAGE/PNG; charset=x" | A xem trước | Nhận ra là ảnh PNG | R-16 |
| AC-50 | Thư mục có 3 thư mục và 5 file | A mở thư mục | Thư mục đứng trước, sửa mới nhất trước; cột sao, tên kèm biểu tượng và huy hiệu chia sẻ, chủ, sửa lần cuối, cỡ | R-17, F-01 |
| AC-51 | Thư mục có "file 9" và "file 10" | A sắp theo Tên, rồi bấm lại | "file 10" sau "file 9"; bấm lại đảo thứ tự; thư mục vẫn đứng trước | R-17 |
| AC-52 | Thư mục có 250 mục | A cuộn tới cuối | Đủ 250 mục; trang đầu hiện trước khi các trang sau về; lọc trong thư mục tìm được mục thứ 250 | R-17, F-01 |
| AC-53 | Thư mục sâu 6 cấp | A mở thư mục cấp 6 | Breadcrumb bắt đầu My Drive, cuối là thư mục hiện tại, phần giữa thu thành dấu ba chấm có tooltip hiện mọi thư mục trên đường dẫn; bấm từng phần mở thư mục đó | R-17 |
| AC-54 | Thư mục trống | A mở thư mục | Hiện câu giải thích ngắn của view, không có nút; không có dòng nào | R-17, F-01 |
| AC-55 | Đang tải danh sách | Trước khi dữ liệu về | Hiện các dòng skeleton | F-01 |
| AC-56 | Đọc danh sách lỗi khi đã có trang đầu | A cuộn tải thêm | Banner trên danh sách có Thử lại; trang đầu vẫn hiện | F-01 |
| AC-57 | Thư mục đã bị xóa | A mở link tới thư mục đó | Thông báo thư mục không còn và về My Drive | R-17, F-01 |
| AC-58 | File mới tải vào thư mục con cấp 3 | A mở Recent | File đứng đầu; thư mục không được xếp trước | R-18 |
| AC-59 | Gắn sao 3 mục đang chọn | A mở Starred, rồi bỏ sao một mục | Starred có 3 mục; mục bỏ sao biến khỏi Starred | R-18, R-19 |
| AC-60 | Mục trong Trash | A xem dòng mục đó | Không có nút gắn sao | R-11, R-19 |
| AC-61 | A bấm New > New folder | A lưu không đổi tên | Thư mục "Untitled folder" hiện trong danh sách hiện tại | R-19, F-03 |
| AC-62 | Hộp chọn thư mục | A mở "Move to" | Chỉ có thư mục của A, bắt đầu ở My Drive | R-19 |
| AC-63 | Thư mục "A" có thư mục con "B" | A di chuyển "A" vào "B", và di chuyển một file lên một file khác | Cả hai bị từ chối có giải thích | R-19, F-03 |
| AC-64 | File trong "Báo cáo" | A kéo file thả lên thư mục "Lưu trữ" | File có trong "Lưu trữ", không còn trong "Báo cáo" | R-19, F-03 |
| AC-65 | A đang ở Recent | A thả 2 file vào trang | Màn hình chuyển My Drive; 2 file ở đó | R-20, F-02 |
| AC-66 | 3 file tải cùng lúc, file thứ 2 đọc lại sai cỡ | Tải xong | File 2 hiện lỗi riêng; tóm tắt "1 trong 3 lượt tải lỗi" | R-20, F-02 |
| AC-67 | Dòng thư mục được chọn | A bấm Enter, rồi double-click một file PDF | Thư mục mở trong Drive; PDF mở trong xem trước | R-21 |
| AC-68 | Chọn 3 mục ở My Drive | A bấm chuột phải lên dòng thứ tư chưa chọn | Dòng thứ tư được chọn thay lựa chọn cũ; menu cho một mục có Open, Preview, Star, Share, Rename, Move, Download, Move to trash | R-21 |
| AC-69 | Chọn 3 mục; và một mục trong Trash | A mở menu | Với 3 mục không có Rename; trong Trash chỉ có Restore và Delete forever | R-21 |
| AC-70 | 5 dòng | A bấm dòng 1 rồi Shift-click dòng 3, rồi Ctrl/Cmd-click dòng 2 | Đầu tiên chọn 3 dòng theo thứ tự trên màn hình; sau đó còn dòng 1 và 3 | R-21 |
| AC-71 | Đang chọn 0, 1 và 3 mục | A nhìn danh sách | Dòng đầu tiên luôn ở cùng vị trí; với 3 mục thanh chọn ghi "3" | R-21 |
| AC-72 | Con trỏ trong ô tìm kiếm | A gõ "n" và Delete | Không mở menu New, không xóa mục; Escape rời ô tìm | R-21 |
| AC-73 | Không có mục nào chọn | A bấm Delete và Enter | Không có gì xảy ra | R-21 |
| AC-74 | Đang ở Drive | A bấm Cmd-N | App không chặn phím đó và không mở menu New | R-21 |
| AC-75 | Chọn 3 mục, một mục không chuyển được | A chuyển vào Trash | 2 mục vào Trash; báo "1 trong 3 không chuyển được" | R-21, F-03 |
| AC-76 | File "bao-cao-q3.pdf" trong thư mục con cấp 2, và tài liệu có chữ "doanhthu" | A tìm "q3", rồi tìm "doanhthu" | Lần đầu ra file đó kèm vị trí; lần hai ra tài liệu chứa chữ | R-22, F-01 |
| AC-77 | Alias B cùng hub có file chứa "doanhthu" | A tìm "doanhthu" | File của B không có trong kết quả | R-22 |
| AC-78 | Chuỗi tìm `a' or name contains '` | A tìm | Tìm như văn bản thuần, không lỗi, không lộ mục khác | R-22 |
| AC-79 | Chỉ còn chỗ cho một file 600 MB | A tải hai file 600 MB cùng lúc | Đúng một file được nhận, file kia bị từ chối vì hạn mức | R-08, F-02 |
| AC-80 | Thư mục và Google Doc không báo cỡ | Tính dung lượng của A | Hai mục đó tính 0 byte | R-08 |
| AC-81 | Thẻ của alias khác là "an@" còn A là "an@inapps.net"; và thẻ "AN@INAPPS.NET" | A liệt kê và mở mục mang hai thẻ đó | Mục thẻ "an@" không hiện, mở trả "not found"; mục thẻ chữ hoa của chính A hiện như mục khác của A | R-03 |
| AC-82 | View tên "khac" | A gọi danh sách view "khac" | Bị từ chối, không trả danh sách của view nào | R-03 |
| AC-83 | File "ke-hoach" | A đổi tên mà để trống, rồi đổi tên giữ nguyên | Không có gì thay đổi, không gọi Drive | R-05 |
| AC-84 | Google trả mục quyền của chủ sở hữu khi A chia sẻ | A chia sẻ | Không ghi nhận quyền mới; A được báo không có gì được chia sẻ | R-14 |
| AC-85 | A chưa có thư mục gốc | Hai lần mở Drive cùng lúc | Chỉ một thư mục gốc được tạo | R-01 |
| AC-86 | Mục trong Trash | A bấm Backspace, rồi xác nhận | Hỏi xác nhận xóa vĩnh viễn; sau xác nhận mục mất hẳn | R-12, R-21 |
| AC-87 | Mục ở My Drive | A bấm Delete | Hỏi xác nhận chuyển vào Trash | R-12, R-21 |
| AC-88 | Thư mục có một file trong Trash và một file của alias khác nằm cùng thư mục | A tải thư mục thành tệp nén | Tệp nén không có hai file đó | R-15 |
| AC-89 | Đường dẫn 4 cấp và 5 cấp | A mở thư mục ở cấp 4 rồi cấp 5 | Cấp 4 hiện đủ; cấp 5 thu phần giữa thành dấu ba chấm | R-17 |
| AC-90 | Trash, Recent, Starred trống, và tìm không có kết quả | A mở từng view | Mỗi view hiện câu báo rỗng riêng của nó, không có dòng nào | R-17, F-01 |
| AC-91 | Drive lưu quyền của "Khach@Example.com" dưới dạng "khach@example.com" | A gỡ quyền đó | Gỡ được theo id quyền, đọc lại không còn | R-13 |
| AC-92 | File lưu ra nhỏ hơn cỡ khai báo | Tải xong | File đó báo lỗi, không đánh dấu xong | R-07, R-20 |
| AC-93 | File của alias B cùng hub, và một id chưa từng tồn tại | A xóa vĩnh viễn từng id | Cả hai báo thành công; file của B còn nguyên | R-12 |
| AC-94 | File trong Trash, thư mục cũ "Báo cáo" cũng đang ở Trash | A khôi phục file | File về My Drive; A được báo vì sao | R-11, F-05 |
| AC-95 | File sửa lúc 2026-11-05T17:30:00Z, múi giờ công ty Asia/Ho_Chi_Minh, thiết bị đặt UTC | A mở danh sách | Sửa lần cuối hiện ngày 06/11/2026 | R-04 |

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
| 0.2.0 | 2026-11-06 | Claude | Detail: lưới trạng thái, bảng quyết định R-07, R-08, R-14, R-16, luồng lỗi, trạng thái màn hình theo SRC-39, 78 AC |
| 0.2.0 | 2026-11-06 | Claude | Gộp review specs/review/SPEC-9-0.2.0.md và SRC-56 |
| 0.2.0 | 2026-11-06 | HoaNguyen | Approved revision of 0.1.0 (minor): detail: acceptance criteria and decision tables; detailed: depth full |
| 0.2.1 | 2026-11-06 | HoaNguyen | Approved revision of 0.2.0 (patch): trích SRC-62 thay SRC-39 đã bị thay thế (SRC-61#L26); review skipped: chỉ đổi mã màu và trích dẫn sang SRC-62 (SRC-61), hành vi không đổi |
| 0.2.2 | 2026-11-07 | HoaNguyen | Approved revision of 0.2.1 (patch): đổi trích dẫn SRC-62 sang SRC-78 (SRC-62 superseded), nghĩa không đổi; review skipped: chỉ đổi trích dẫn SRC-62 sang SRC-78; màu accent theo SRC-78#L40 |
| 0.2.3 | 2026-11-30 | HoaNguyen | Approved revision of 0.2.2 (patch): repin BRIEF-1 1.1.0 (K-31 thêm chữ ký, SRC-144); nội dung không đổi; review skipped: patch chỉ repin BRIEF-1 1.1.0, nội dung không đổi |
| 0.3.0 | 2026-12-01 | Claude | Design system 1.4 hướng A: đổi trích dẫn SRC-78 sang SRC-149 (skeleton, rỗng, banner lỗi, SRC-149#L64 đến SRC-149#L66); không hàng nào mô tả khung ba cột nên không đổi hành vi (SRC-149#L68) |
| 0.3.0 | 2026-12-01 | HoaNguyen | Approved revision of 0.2.3 (minor): Giao diện theo design system 1.4 hướng A (SRC-149, SRC-148); review skipped: chỉ đổi trích dẫn SRC-78 sang SRC-149 |
| 0.4.0 | 2026-12-07 | Claude | Đổi trích SRC-149 sang SRC-158 (design 1.5, SRC-157#L18); giá trị đổi: view rỗng nay kèm hình minh họa, vẫn không nút (SRC-158#L68); skeleton và banner lỗi không đổi (SRC-158#L67, SRC-158#L69); chiều cao hàng skeleton của Drive không được SRC-158 nêu riêng nên không ghi số |
| 0.4.0 | 2026-12-07 | HoaNguyen | Approved revision of 0.3.0 (minor): design 1.5 hướng B: thay SRC-149 bằng SRC-158 (SRC-157#L18); đổi trích dẫn; review skipped: SPEC-8/9, DSN-2/4 chỉ đổi theo design system 1.5, nội dung hành vi không đổi |
