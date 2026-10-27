---
id: SPEC-3
title: Mail
version: 0.1.0
status: approved
owner: HoaNguyen
flow: project
depth: outline
risk: high
review:
parent: [BRIEF-1@0.1.0]
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-27
approved_hash: sha256:fb0b2c3ce5d1d900980cb243
---

# SPEC-3: Mail

<!-- Skyline SPEC (project flow, outline): the trunk. Scope, glossary, key data, states and main transitions, rules with their conditions, permissions, main flows and stated NFR, every row with its Source: enough to agree scope and estimate. Acceptance criteria, decision tables, exact guards and boundaries come with skyline:detail (depth: full), required before design or planning. One row, one fact. Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). Each unknown becomes a CLARIFY marker; never guess. -->

## 1. Scope

Hiện thực BRIEF-1/C-12, BRIEF-1/C-13, BRIEF-1/C-14, BRIEF-1/C-15, BRIEF-1/C-16, BRIEF-1/C-17, BRIEF-1/C-18, BRIEF-1/C-19, BRIEF-1/C-20, BRIEF-1/C-21, BRIEF-1/C-22, BRIEF-1/C-86, và phần mail của BRIEF-1/C-87 và BRIEF-1/C-88.

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | Thư của alias | Thư có địa chỉ alias trong To, Cc hoặc Delivered-To, hoặc thư hub đã gửi (label SENT) với alias là From | SRC-1#L261 |
| T-02 | Alias cùng hub | Alias khác dùng chung hộp thư hub với alias đang đăng nhập | SRC-1#L31, SRC-1#L391 |
| T-03 | View | Một trong năm danh sách cố định: Inbox, Sent, Spam, Trash, Imported | SRC-1#L263 |
| T-04 | Hội thoại | Chuỗi thư của Gmail; với alias, chỉ gồm thư của alias đó | SRC-1#L265 |
| T-05 | Tệp tạm | Tệp đính kèm app giữ ngắn hạn khi gửi hoặc tải về | SRC-1#L268, SRC-1#L315 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | AliasMessageState.read | boolean theo alias và thư | có | R-06 | SRC-1#L266 |
| DF-02 | AliasMessageState.spam | boolean theo alias và thư | có | R-06 | SRC-1#L266 |
| DF-03 | AliasMessageState.trashed | boolean theo alias và thư | có | R-06 | SRC-1#L266 |
| DF-04 | Attachment.part_id | text | có | lưu part id, không lưu attachmentId | SRC-1#L397 |
| DF-05 | StagedFile | tệp tạm thuộc một alias | có | R-20 | SRC-1#L268 |
| DF-06 | UnsentUploads.total_size | byte theo alias | có | tối đa 50 MB (R-19) | SRC-1#L139 |
| DF-07 | ImportRun | nguồn, đích, số đếm theo thư mục, lỗi theo thư | có | R-27 | SRC-1#L338 |

## 4. States

| Code | Machine | State | Kind |
| --- | --- | --- | --- |
| S-01 | Thư theo alias | inbox | initial |
| S-02 | Thư theo alias | spam | normal |
| S-03 | Thư theo alias | trash | normal |
| S-04 | Thư theo alias | purged | terminal |

| Code | From | Event | Guard | To | Rules |
| --- | --- | --- | --- | --- | --- |
| X-01 | S-01 | alias xóa | | S-03 | R-17 |
| X-02 | S-03 | alias khôi phục hoặc Undo | | S-01 | R-17 |
| X-03 | S-01 | Google xếp vào spam | | S-02 | R-18 |
| X-04 | S-02 | alias chọn Not spam | | S-01 | R-18 |
| X-05 | S-02 | alias xóa | | S-03 | R-18 |
| X-06 | S-03 | Google dọn sau 30 ngày | | S-04 | R-17 |
| X-07 | S-02 | Google dọn sau 30 ngày | | S-04 | R-18 |

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Một thư thuộc alias chỉ khi địa chỉ alias có trong To, Cc hoặc Delivered-To, hoặc hub đã gửi nó (label SENT) với alias là From; From của thư đến không bao giờ được tin | SRC-1#L261 |
| R-02 | So khớp địa chỉ bằng cách tách mọi bản của mỗi header thành từng địa chỉ và so không phân biệt hoa thường, không bao giờ tìm chuỗi con hay pattern trên header thô | SRC-1#L262 |
| R-03 | Mọi truy vấn hộp thư được dựng ở server từ địa chỉ của alias đang đăng nhập và một view cố định, không bao giờ từ label, thư mục hay địa chỉ do trình duyệt gửi; truy vấn bị từ chối trước khi gọi Google khi địa chỉ alias thiếu hoặc rỗng | SRC-1#L263, SRC-1#L392 |
| R-04 | Mọi thao tác nhận id thư hoặc hội thoại (mở, đánh dấu đọc hoặc chưa đọc, not spam, xóa, khôi phục, tải đính kèm, trả lời, chuyển tiếp) chỉ tác động lên thư của alias; id không tồn tại, sai định dạng hay của alias cùng hub nhận cùng một phản hồi "not found" | SRC-1#L264, SRC-1#L398 |
| R-05 | Mỗi dòng danh sách và mỗi màn hình hội thoại chỉ dựng từ thư của alias: snippet, người gửi, người nhận, trạng thái chưa đọc và số thư bỏ qua thư của alias cùng hub; hội thoại không có thư nào của alias không được hiện | SRC-1#L265 |
| R-06 | Trạng thái đã đọc, spam, xóa và khôi phục được giữ riêng theo alias, vì vậy khi một thư thuộc nhiều alias cùng hub, thao tác của alias này chỉ đổi góc nhìn của alias đó | SRC-1#L266, SRC-1#L391 |
| R-07 | Inbox liệt kê hội thoại mới nhất trước, mỗi trang 20 với nút Load more; mỗi dòng hiện tối đa ba tên người gửi (rồi "+N"), tiêu đề, snippet, thời gian tương đối, số thư và dấu chưa đọc | SRC-1#L125 |
| R-08 | Sent liệt kê hội thoại có thư alias đã gửi, mỗi trang 20, mỗi dòng hiện "To: <người nhận>" (ba người đầu, rồi "+N"), tiêu đề, snippet, thời gian và số thư, không bao giờ có dấu chưa đọc; thư đến giả From là alias không bao giờ vào Sent | SRC-1#L126 |
| R-09 | Hội thoại mở ra hiện thư của alias từ cũ tới mới, thư mới nhất mở rộng (người gửi, From, To, Cc, ngày, nội dung, đính kèm), thư cũ hơn thu gọn và mở được khi bấm; thư alias gửi gắn nhãn "Sent"; mỗi thư có link mở thư đó trong hội thoại; link tới thư không thuộc alias hiện "This message is not available."; lỗi tải hiện nút "Try again" | SRC-1#L127 |
| R-10 | Alias soạn thư mới với một hoặc nhiều người nhận To, tiêu đề, nội dung văn bản và đính kèm, gửi bằng nút hoặc Ctrl/Cmd+Enter; mỗi thao tác gửi giao đúng một thư; người nhận thiếu hoặc sai định dạng chặn việc gửi | SRC-1#L128 |
| R-11 | Mọi thư gửi qua hub của alias với tên hiển thị và địa chỉ alias ở From và địa chỉ alias ở Reply-To, địa chỉ hub không có trong From hay Reply-To; alias chưa đăng ký send-as trên hub thì không gửi được và thấy lỗi | SRC-1#L129, SRC-1#L393 |
| R-12 | Soạn, trả lời và chuyển tiếp có ô Cc và Bcc; người nhận Bcc không bao giờ lộ với ai khác | SRC-1#L130 |
| R-13 | Trả lời đi vào hội thoại gốc với tiêu đề "Re: <tiêu đề>" (không thêm lần nữa nếu đã có) và header In-Reply-To, References mang chuỗi trước đó; trả lời gửi tới bên kia của hội thoại (Reply-To hoặc người gửi của thư được trả lời, hoặc người nhận của nó khi đó là thư của chính alias), không bao giờ tới chính alias | SRC-1#L131, SRC-1#L132 |
| R-14 | Reply all gửi tới người gửi và mọi người nhận To, Cc của thư được trả lời, trừ chính alias, không lặp địa chỉ | SRC-1#L133 |
| R-15 | Chuyển tiếp gửi tới người nhận mới với tiêu đề "Fwd: <tiêu đề>", phần tóm tắt header và nội dung gốc trích bên dưới, kèm đính kèm gốc mà không phải tải lên lại; alias bỏ được đính kèm gốc trước khi gửi; tổng đính kèm gốc và mới chịu giới hạn 25 MB | SRC-1#L134 |
| R-16 | Mở hội thoại thì đánh dấu đã đọc các thư chưa đọc của alias, từ mọi danh sách hay link; alias đánh dấu chưa đọc lại được và trạng thái giữ sau khi tải lại trang; đánh dấu đã đọc lỗi thì hội thoại vẫn chưa đọc và lần mở sau thử lại | SRC-1#L135 |
| R-17 | Xóa hội thoại chỉ chuyển thư của alias vào Trash, có Undo ngay; view Trash có Restore về view gốc cho tới khi Google dọn Trash sau 30 ngày; thư của alias cùng hub trong cùng hội thoại vẫn ở view của alias đó | SRC-1#L136, SRC-1#L394 |
| R-18 | View Spam hiện thư của alias mà Google xếp vào spam, với cùng thao tác đọc, trả lời, xóa như Inbox, có Not spam chuyển hội thoại về Inbox, và thông báo spam tự xóa sau 30 ngày | SRC-1#L137, SRC-1#L394 |
| R-19 | Đính kèm: chọn nhiều tệp khi soạn, trả lời, chuyển tiếp, mỗi tệp hiện tên, kích thước, tiến độ và nút gỡ; chặn gửi khi còn tệp đang tải hoặc lỗi; tải 25 MB bị ngắt thì tiếp tục được; tối đa 25 MB mỗi tệp và 25 MB tổng mỗi thư, tối đa 50 MB tệp chưa gửi mỗi alias, kiểm ở trình duyệt trước khi tải và ở server khi nhận byte | SRC-1#L138, SRC-1#L139 |
| R-20 | Mọi đính kèm của thư được liệt kê dù nằm ở đâu trong cấu trúc thư, tải về đúng tên gốc và đúng từng byte; tệp tải lên và tải về chỉ alias tạo ra truy cập được (alias khác nhận "not found"), link tải hết hạn trong 5 phút, tệp luôn được giao dạng tải về và không bao giờ hiển thị trong trình duyệt, bản tạm bị xóa sau khi gửi thành công và trong mọi trường hợp trong 1 giờ | SRC-1#L140, SRC-1#L268, SRC-1#L315 |
| R-21 | Nội dung thư hiện bản văn bản thuần nếu có (ở bất kỳ đâu trong cấu trúc thư), không có thì hiện bản HTML đã làm sạch, không có nữa thì hiện snippet của Google; không bao giờ hiện nội dung đính kèm hay mã HTML thô làm nội dung | SRC-1#L141 |
| R-22 | HTML chỉ hiển thị qua danh sách cho phép phần tử vô hại (đoạn, tiêu đề, danh sách, bảng, nhấn mạnh, link); script, style, frame, object, form, SVG và ảnh từ xa bị gỡ; không thuộc tính event, style, class hay id nào còn; link chỉ giữ http, https hoặc mailto và mở tab mới không truy cập ngược app; mọi giá trị người gửi kiểm soát ngoài nội dung (tên, địa chỉ, tiêu đề, snippet, tên tệp) và giá trị đưa vào soạn thư từ link luôn hiện dạng văn bản thuần | SRC-1#L269, SRC-1#L270 |
| R-23 | HTML giữ xuống dòng và nhấn mạnh (đậm, nghiêng, gạch chân, gạch ngang, kể cả khi viết bằng inline style); địa chỉ http và https trong thư văn bản thuần thành link bấm được, bỏ dấu câu, dấu ngoặc ở cuối; link tới file Google Drive, Docs hoặc Sheets (chỉ trên google.com và subdomain) mở trong trình xem Drive của app | SRC-1#L142, SRC-1#L143 |
| R-24 | Từ chối gửi khi người nhận, tiêu đề hoặc tham chiếu trả lời chứa xuống dòng hay ký tự điều khiển khác (tab được phép); mọi thư gửi đi đúng định dạng: nội dung được transfer-encode, header gấp dòng dưới 998 ký tự, tên tệp đính kèm bỏ ký tự điều khiển và đường dẫn thư mục, kiểu tệp giới hạn ở giá trị đã biết với kiểu chung dự phòng | SRC-1#L267, SRC-1#L399 |
| R-25 | Alias tìm thư của mình theo người gửi, người nhận, tiêu đề và từ trong thư; kết quả chỉ gồm thư qua được R-01 dù người dùng gõ gì, kể cả toán tử tìm kiếm Gmail nêu alias cùng hub | SRC-1#L147 |
| R-26 | Admin chép toàn bộ mail của một hộp thư nhân viên vào hub của alias trước khi địa chỉ đó thành alias, bắt đầu bằng chạy thử liệt kê mọi thư và view đích mà không đổi gì; thư nhận vào Inbox, thư gửi vào Sent, spam và thùng rác cũ vào view Imported riêng, giữ ngày gốc và trạng thái đã đọc, gắn sao | SRC-1#L144, SRC-1#L145, SRC-1#L400 |
| R-27 | Việc chép mail chạy lại được và không trùng (kiểm Message-ID trên hub trước khi chép), ghi lỗi từng thư mà không dừng, lùi lại khi Google giới hạn tần suất, và chứng minh đủ bằng so số đếm theo từng thư mục; chuyển đổi địa chỉ theo thứ tự để địa chỉ không ngừng nhận mail: chép, đổi tên tài khoản cũ, thêm alias, chỉ xóa tài khoản cũ sau khi thấy mail thật tới alias | SRC-1#L146, SRC-1#L338, SRC-1#L401 |
| R-28 | Alias chỉ được giao cho người dùng khi domain chỉ chuyển mail đến về Google, có đúng một bản ghi SPF, và mọi máy chủ mail được liệt kê nhận alias làm người nhận | SRC-1#L359 |
| R-29 | Admin của app không dùng được chức năng mail nào (SPEC-1/R-16); log không bao giờ chứa nội dung mail, tệp hay thông tin đăng nhập | BRIEF-1/C-87, SRC-1#L258, SRC-1#L326 |
| R-30 | Danh sách Inbox và nội dung một thư tải trong thời gian của N-01 và N-02 | BRIEF-1/C-86, BRIEF-1/G-05 |

## 6. Permissions

<!-- Columns after Action are actors: BRIEF-n/A-nn. Cells: Y, N, or a rule code (R-nn) meaning "allowed when that rule holds". -->

| Code | Action | BRIEF-1/A-01 Alias user | BRIEF-1/A-02 Admin |
| --- | --- | --- | --- |
| P-01 | Xem Inbox, Sent, Spam, Trash, Imported của mình | Y | N |
| P-02 | Mở thư hoặc hội thoại | R-04 | N |
| P-03 | Soạn và gửi thư | R-11 | N |
| P-04 | Trả lời, Reply all, chuyển tiếp | R-04 | N |
| P-05 | Đánh dấu đọc hoặc chưa đọc, xóa, khôi phục, Not spam | R-04 | N |
| P-06 | Tải đính kèm | R-20 | N |
| P-07 | Tìm thư | R-25 | N |
| P-08 | Chép mail từ hộp thư nhân viên vào hub | N | R-26 |

## 7. Flows

### F-01 Mở Inbox

1. Server dựng truy vấn từ địa chỉ alias đang đăng nhập và view Inbox; địa chỉ rỗng thì từ chối (R-03).
2. Chỉ giữ thư của alias (R-01, R-02) và dựng dòng chỉ từ các thư đó (R-05, R-07), với trạng thái theo alias (R-06).
3. Trang đầu 20 hội thoại hiện trong thời gian của N-01 (R-30).

### F-02 Đọc một thư

1. Alias mở hội thoại hoặc link thư; id không thuộc alias trả "not found" (R-04).
2. Hiện thư của alias từ cũ tới mới, nội dung theo R-21 và R-22, đính kèm theo R-20 (R-09).
3. Đánh dấu đã đọc theo alias (R-16, R-06).

### F-03 Gửi thư

1. Alias soạn, thêm đính kèm, kiểm giới hạn (R-10, R-19).
2. Server kiểm header (R-24) và send-as của alias (R-11); lỗi thì không gửi.
3. Gửi đúng một thư với From và Reply-To là alias (R-10, R-11).

### F-04 Chép hộp thư nhân viên vào alias

1. Admin chạy thử và xem danh sách thư cùng view đích (R-26).
2. Chép thật, có thể chạy lại, không trùng, so số đếm (R-27).
3. Chuyển địa chỉ theo thứ tự không làm mất mail (R-27, SPEC-2/R-18).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Thời gian tải | p95 mở danh sách Inbox, đo ở staging với hub có 30 alias | ≤ 1,5 s | BRIEF-1/G-05, SRC-4#L20 |
| N-02 | Thời gian tải | p95 mở một email, đo ở staging với hub có 30 alias | ≤ 1 s | BRIEF-1/G-05, SRC-4#L20 |
| N-03 | Kích thước đính kèm | tổng đính kèm mỗi thư | ≤ 25 MB | SRC-1#L139 |
| N-04 | Tệp tạm | thời gian sống của link tải | ≤ 5 phút | SRC-1#L268 |
| N-05 | Tệp tạm | thời gian tối đa trước khi bản tạm bị xóa | ≤ 1 giờ | SRC-1#L268 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |
| ASM-01 | App đang chạy dùng label chung của Gmail (UNREAD) cho trạng thái đã đọc, không lưu trạng thái riêng theo alias (lambda/gmail.js:356 của repo cũ), nên khi chuyển sang app mới, trạng thái theo alias (R-06) được khởi tạo từ label hiện có và không có dữ liệu mail nào khác phải chuyển | Dev, trong spike, trước khi viết DSN |

## 11. Out of scope

- Lời mời họp trong mail và lịch: SPEC của module Calendar & Meet (BRIEF-1/C-27).
- Mở file Google Drive, Docs, Sheets từ link trong mail ngoài trình xem của app: SPEC của module Drive và Google SSO (BRIEF-1/C-48, BRIEF-1/C-71).
- Bộ lọc spam riêng của app (BRIEF-1/NG-03).

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-10-27 | Claude | Outline đầu tiên từ BRIEF-1 và SRC-1 |
| 0.1.0 | 2026-10-27 | HoaNguyen | Approved as an outline (scope baseline) |
