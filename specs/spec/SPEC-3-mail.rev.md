---
id: SPEC-3
title: Mail
version: 0.2.0
status: draft
owner: HoaNguyen
flow: project
depth: full
risk: high
review: specs/review/SPEC-3-0.2.0.md
parent: [BRIEF-1@1.0.0]
supersedes:
approved_by:
approved_at:
approved_hash:
revises: 0.1.0
revision_reason: detail: acceptance criteria and decision tables
---

# SPEC-3: Mail

<!-- Skyline SPEC (project flow, full): outline plus acceptance criteria, decision tables, the full state grid and boundaries. One row, one fact. Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). Each unknown becomes a CLARIFY marker; never guess. -->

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
| T-06 | View gốc | View của thư trước khi bị xóa (active hoặc Spam), nơi Restore đưa thư về | SRC-1#L136 |
| T-07 | Thời điểm cutover | Thời điểm địa chỉ của hộp thư nhân viên được gắn vào hub làm alias | SRC-1#L146 |
| T-08 | Ký tự điều khiển | Ký tự U+0000 tới U+001F, U+007F tới U+009F, và dấu xuống dòng U+2028, U+2029; tab (U+0009) được phép | SRC-1#L267, SRC-1#L399 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | AliasMessageState.read | boolean theo alias và thư | có | R-06, R-31 | SRC-1#L266 |
| DF-02 | AliasMessageState.view | active \| spam \| trash \| imported \| purged, theo alias và thư | có | R-06; máy trạng thái mục 4 | SRC-1#L266, SRC-7#L37 |
| DF-03 | AliasMessageState.view_before_trash | active \| spam | khi view = trash | view gốc cho Restore (X-02, X-08) | SRC-1#L136 |
| DF-04 | AliasMessageState.entered_view_at | thời điểm | có | thời điểm thư vào view hiện tại của alias, dùng cho 30 ngày của R-17 và R-18 | SRC-1#L394 |
| DF-05 | StagedFile | tệp tạm thuộc một alias | có | R-20 | SRC-1#L268 |
| DF-06 | UnsentUploads.total_size | byte theo alias | có | tối đa 52 428 800 byte (R-19) | SRC-1#L139, SRC-7#L35 |
| DF-07 | ImportRun | nguồn, alias đích, số đếm theo thư mục, lỗi theo thư, thời điểm cutover | có | R-27, R-32 | SRC-1#L338, SRC-1#L146 |
| DF-08 | Tham chiếu đính kèm | tham chiếu ổn định tới một đính kèm của một thư | có | tải được cùng một tệp qua mọi lần mở thư | SRC-1#L397 |

## 4. States

| Code | Machine | State | Kind |
| --- | --- | --- | --- |
| S-01 | Thư theo alias | active (ở Inbox hoặc Sent) | initial |
| S-02 | Thư theo alias | spam | normal |
| S-03 | Thư theo alias | trash | normal |
| S-04 | Thư theo alias | purged | terminal |
| S-05 | Thư theo alias | imported | normal |

| Code | From | Event | Guard | To | Rules |
| --- | --- | --- | --- | --- | --- |
| X-01 | S-01 | alias xóa | | S-03 | R-17 |
| X-02 | S-03 | alias khôi phục hoặc Undo | view_before_trash = active | S-01 | R-17 |
| X-08 | S-03 | alias khôi phục hoặc Undo | view_before_trash = spam | S-02 | R-17 |
| X-03 | S-01 | Google xếp vào spam | | S-02 | R-18 |
| X-04 | S-02 | alias chọn Not spam | | S-01 | R-18 |
| X-05 | S-02 | alias xóa | | S-03 | R-18 |
| X-06 | S-03 | hết 30 ngày ở Trash của alias | | S-04 | R-17 |
| X-07 | S-02 | hết 30 ngày ở Spam của alias | | S-04 | R-18 |
| X-09 | S-01 | việc chép xếp thư spam hoặc thùng rác cũ vào Imported | | S-05 | R-26 |
| X-10 | S-05 | alias chuyển thư về Inbox | | S-01 | R-26 |

Lưới đầy đủ (ô "refused" không đổi trạng thái và không đổi gì):

| Trạng thái \ Event | alias xóa | alias khôi phục hoặc Undo | Google xếp vào spam | alias chọn Not spam | hết 30 ngày | việc chép xếp vào Imported | alias chuyển về Inbox |
| --- | --- | --- | --- | --- | --- | --- | --- |
| active | X-01 | refused (AC-31) | X-03 | refused (AC-31) | refused | X-09 | refused |
| spam | X-05 | refused (AC-31) | refused | X-04 | X-07 | refused | refused |
| trash | refused, không có xóa vĩnh viễn (AC-62) | X-02 hoặc X-08 | refused | refused (AC-31) | X-06 | refused | refused |
| imported | refused (AC-66) | refused (AC-85) | refused | refused (AC-85) | refused, Imported không bị dọn (AC-54) | refused | X-10 |
| purged | refused, id trả "not found" (AC-32) | refused, id trả "not found" (AC-32) | refused | refused, id trả "not found" (AC-32) | refused | refused | refused, id trả "not found" (AC-32) |

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Một thư thuộc alias chỉ khi địa chỉ alias có trong To, Cc hoặc Delivered-To, hoặc hub đã gửi nó (label SENT) với alias là From; From của thư đến không bao giờ được tin (bảng quyết định R-01); ngoại lệ duy nhất là thư do ImportRun của chính alias đó chép vào, theo R-26 | SRC-1#L261, SRC-1#L144 |
| R-02 | So khớp địa chỉ bằng cách tách mọi bản của mỗi header thành từng địa chỉ và so không phân biệt chữ hoa (A@x và a@x là một), không bao giờ tìm chuỗi con hay pattern trên header thô | SRC-1#L262 |
| R-03 | Mọi truy vấn hộp thư được dựng ở server từ địa chỉ của alias đang đăng nhập và một trong năm view cố định, không bao giờ từ label, thư mục hay địa chỉ do trình duyệt gửi; trên API, mọi giá trị view ngoài năm view (kể cả tên label Gmail) bị từ chối; trên địa chỉ trang, tên view lạ trở về Inbox; mọi truy vấn hộp thư và mọi kiểm quyền sở hữu (mở, tìm, tải, đánh dấu) thất bại trước khi gọi Google khi địa chỉ alias thiếu, rỗng hoặc chỉ có ký tự trắng (bảng quyết định R-03) | SRC-1#L263, SRC-1#L392 |
| R-04 | Mọi thao tác nhận id thư hoặc hội thoại (mở, đánh dấu đọc hoặc chưa đọc, Not spam, xóa, khôi phục, tải đính kèm, trả lời, chuyển tiếp) chỉ tác động lên thư của alias; id không tồn tại, sai định dạng hay của alias cùng hub nhận cùng một phản hồi 404 "not found", cùng nội dung | SRC-1#L264, SRC-1#L318, SRC-1#L398 |
| R-05 | Mỗi dòng danh sách và mỗi màn hình hội thoại chỉ dựng từ thư của alias: snippet, người gửi, người nhận, trạng thái chưa đọc và số thư bỏ qua thư của alias cùng hub; hội thoại không có thư nào của alias không được hiện; một hội thoại hiện trong mọi view có ít nhất một thư của alias ở view đó, số thư trên dòng chỉ đếm thư của alias ở view đó, và xóa luôn áp dụng cho cả hội thoại, không cho từng thư | SRC-1#L265, SRC-8#L48, SRC-8#L80 |
| R-06 | Trạng thái đã đọc, spam, xóa và khôi phục được giữ riêng theo alias, vì vậy khi một thư thuộc nhiều alias cùng hub, thao tác của alias này chỉ đổi góc nhìn của alias đó; label UNREAD, SPAM và TRASH của Gmail là của cả hộp thư hub, không phải nguồn của trạng thái theo alias; trạng thái ban đầu của thư mới với mỗi alias: chưa đọc với alias nhận, đã đọc với alias tự gửi, spam khi Google gắn SPAM lúc thư tới, còn lại active | SRC-1#L266, SRC-1#L391, SRC-8#L49, SRC-8#L80 |
| R-07 | Inbox liệt kê hội thoại mới nhất trước, mỗi trang 20 với nút Load more, và mọi trang trừ trang cuối có đúng 20 hội thoại của alias dù hub có thư của alias cùng hub xen kẽ; mỗi dòng hiện tối đa ba tên người gửi (rồi "+N"), tiêu đề, snippet, thời gian đã qua, số thư và dấu chưa đọc khi hội thoại có thư chưa đọc của alias; thư không quá 24 giờ hiện thời gian đã qua dạng "5 phút trước", thư quá 24 giờ hiện ngày, theo múi giờ công ty; thứ tự và thời gian dựa trên thời điểm hub nhận hoặc gửi thư, không theo header Date do người gửi viết; thư alias trả lời trong hội thoại đẩy hội thoại lên đầu Inbox; Load more tiếp ngay sau hội thoại cuối đã hiện, không trùng, không sót; ba tên người gửi đếm mỗi người một lần, kể cả chính alias (hiện là "tôi"); thời gian đã qua làm tròn xuống: dưới 1 phút hiện "vừa xong", dưới 60 phút hiện "N phút trước", còn lại hiện "N giờ trước"; ngày hiện dạng dd/mm, thêm năm (dd/mm/yyyy) khi khác năm hiện tại | SRC-1#L125, SRC-7#L33, SRC-7#L45, SRC-8#L50, SRC-8#L51, SRC-8#L80 |
| R-08 | Sent liệt kê hội thoại có thư alias đã gửi, mới nhất trước, mỗi trang 20, mỗi dòng hiện "To: <người nhận>" (ba người đầu, rồi "+N"), tiêu đề, snippet, thời gian theo cách của R-07 và số thư, không bao giờ có dấu chưa đọc; thư đến giả From là alias không bao giờ vào Sent; "To:" chỉ đếm người nhận To, không đếm Cc và Bcc | SRC-1#L126, SRC-1#L261, SRC-8#L52, SRC-8#L80 |
| R-09 | Hội thoại mở ra hiện thư của alias từ cũ tới mới, thư mới nhất mở rộng (người gửi, From, To, Cc, ngày, nội dung, đính kèm), thư cũ hơn thu gọn còn người gửi, thời gian, snippet và mở được khi bấm; thư alias gửi gắn nhãn "Sent"; link của một thư mở hội thoại với chính thư đó mở rộng; link tới thư không thuộc alias, không tồn tại hay sai định dạng đều hiện cùng câu "This message is not available."; lỗi tải hiện nút "Try again" | SRC-1#L127, SRC-1#L264 |
| R-10 | Alias soạn thư mới với một hoặc nhiều người nhận To, tiêu đề, nội dung văn bản và đính kèm, gửi bằng nút hoặc Ctrl/Cmd+Enter; thư không có người nhận To nào hoặc có người nhận sai định dạng bị chặn và ô đó được tô báo lỗi; mỗi thao tác gửi giao đúng một thư, kể cả khi bấm Send hai lần liên tiếp và khi Retry sau một lần gửi lỗi mà Google đã nhận thư; gửi thành công hiện "Message sent" và thư xuất hiện trong Sent; thư có tiêu đề rỗng hoặc nội dung rỗng vẫn được gửi; app không đặt giới hạn số người nhận ngoài giới hạn của Google | SRC-1#L128, SRC-1#L138, SRC-8#L53, SRC-8#L80 |
| R-11 | Mọi thư gửi qua hub của alias với tên hiển thị và địa chỉ alias ở From và địa chỉ alias ở Reply-To, địa chỉ hub không có trong From hay Reply-To; tên hiển thị tiếng Việt tới nguyên vẹn; alias chưa đăng ký send-as trên hub thì không gửi được và thấy lỗi, không thư nào rời hub dưới địa chỉ hub | SRC-1#L129, SRC-1#L393 |
| R-12 | Soạn, trả lời và chuyển tiếp có ô Cc và Bcc; người nhận Cc được liệt kê trong thư nhận được; mỗi người nhận Bcc nhận được thư, kể cả khi đó là alias cùng hub (thư vào Inbox của alias đó); không người nhận nào khác, kể cả alias cùng hub, thấy được địa chỉ Bcc nào | SRC-1#L130 |
| R-13 | Trả lời đi vào hội thoại gốc với tiêu đề "Re: <tiêu đề>", không thêm khi tiêu đề đã có tiền tố trả lời, và header In-Reply-To, References mang chuỗi trước đó; người nhận của trả lời theo bảng quyết định R-13, không bao giờ là chính alias; tiền tố trả lời "đã có" là "Re:" so không phân biệt chữ hoa, có hoặc không có dấu cách; "Aw:", "TL:" không tính là tiền tố trả lời; chuyển tiếp không thêm "Fwd:" khi tiêu đề đã bắt đầu bằng "Fwd:"; Reply all dùng Reply-To thay người gửi như Reply; khi người nhận của trả lời rỗng thì ô To để trống cho alias tự điền | SRC-1#L131, SRC-1#L132, SRC-8#L54, SRC-8#L80 |
| R-14 | Reply all gửi tới người gửi và mọi người nhận To, Cc của thư được trả lời, trừ chính alias, mỗi địa chỉ một lần, so địa chỉ theo R-02 | SRC-1#L133, SRC-1#L262 |
| R-15 | Chuyển tiếp gửi tới người nhận mới với tiêu đề "Fwd: <tiêu đề>", phần tóm tắt header và nội dung gốc trích bên dưới, kèm đính kèm gốc đúng tên gốc mà không phải tải lên lại; alias bỏ được đính kèm gốc trước khi gửi; tổng đính kèm gốc và mới chịu giới hạn 25 MB của R-19 | SRC-1#L134 |
| R-16 | Mở hội thoại thì đánh dấu đã đọc các thư chưa đọc của alias trong đó, từ mọi danh sách hay link; alias đánh dấu chưa đọc lại được và trạng thái giữ sau khi tải lại trang; đánh dấu đã đọc lỗi thì hội thoại vẫn chưa đọc và lần mở sau thử lại | SRC-1#L135 |
| R-17 | Xóa hội thoại chỉ chuyển thư của alias vào Trash và hiện Undo ngay trong 10 giây; view Trash có Restore đưa thư về view gốc trong 30 ngày; Trash không có thao tác xóa vĩnh viễn; thư của alias cùng hub trong cùng hội thoại vẫn ở view của alias đó; với thư nhiều alias cùng hub sở hữu, app tự đếm 30 ngày theo từng alias kể từ lúc thư vào Trash hoặc Spam của alias đó (DF-04); app chỉ gắn label TRASH chung của Gmail khi mọi alias sở hữu thư đã xóa; Not spam của bất kỳ alias nào gỡ label SPAM chung để Gmail không dọn thư khỏi Inbox của alias đó, còn Spam của alias khác lấy từ trạng thái riêng trong app; Undo còn dùng được ở đúng giây thứ 10 và mất khi tải lại trang hay rời màn hình; thư mới tới một hội thoại alias đã xóa vào Inbox của alias | SRC-1#L136, SRC-1#L394, SRC-7#L32, SRC-7#L34, SRC-7#L45, SRC-8#L55, SRC-8#L56, SRC-8#L80 |
| R-18 | View Spam hiện thư của alias mà Google xếp vào spam, không hiện chúng trong Inbox, với cùng thao tác đọc, trả lời, xóa như Inbox; Not spam chuyển hội thoại về Inbox; view Spam hiện thông báo spam tự xóa sau 30 ngày; thư ở Spam của alias quá 30 ngày rời view của alias đó (cách đếm theo marker của R-17) | SRC-1#L137, SRC-1#L394 |
| R-19 | Đính kèm: chọn nhiều tệp khi soạn, trả lời, chuyển tiếp, mỗi tệp hiện tên, kích thước, tiến độ và nút gỡ; gửi khi còn tệp đang tải hoặc lỗi bị chặn với "Attachments are still uploading."; tải 25 MB bị ngắt thì tiếp tục được mà không bắt đầu lại; gửi lỗi thì Retry không phải tải lại; giới hạn theo bảng quyết định R-19, kiểm ở trình duyệt trước khi tải và ở server khi nhận byte, kể cả khi client bỏ qua trình duyệt và khi hai tệp tải song song; 1 MB là 1 048 576 byte, vì vậy 25 MB là 26 214 400 byte và 50 MB là 52 428 800 byte; đính kèm gốc khi chuyển tiếp không tính vào 50 MB tệp chưa gửi; gỡ tệp hay đóng bản soạn trả lại hạn mức ngay và xóa bản tạm; phần tệp server đã nhận khi từ chối giữa chừng bị xóa ngay; alias được mở nhiều bản soạn cùng lúc | SRC-1#L138, SRC-1#L139, SRC-7#L35, SRC-7#L45, SRC-8#L57, SRC-8#L80 |
| R-20 | Mọi đính kèm của thư được liệt kê với tên, kích thước và kiểu dù nằm ở đâu trong cấu trúc thư, tải về đúng tên gốc và đúng từng byte qua mọi lần mở thư; tệp tải lên và tải về chỉ alias tạo ra liệt kê, đọc, tải tiếp hay đính kèm được (alias khác nhận 404 "not found"); link tải không sống quá 5 phút; tệp luôn được giao dạng tải về và không bao giờ hiển thị trong trình duyệt; bản tạm bị xóa ngay sau khi gửi thành công và trong mọi trường hợp không quá 1 giờ, kể cả khi không ai dùng app; link tải sống đúng 5 phút: còn dùng được tới 4 phút 59 giây, hết hạn ở 5 phút 0 giây; 1 giờ của bản tạm tính từ lần dùng cuối, vì vậy Retry trong vòng 1 giờ sau lần gửi lỗi không phải tải lại | SRC-1#L140, SRC-1#L268, SRC-1#L315, SRC-1#L397, SRC-8#L58, SRC-8#L80 |
| R-21 | Nội dung thư chọn theo bảng quyết định R-21: bản văn bản thuần nếu có (ở bất kỳ đâu trong cấu trúc thư), không có thì bản HTML đã làm sạch (R-22), không có nữa thì snippet của Google; không bao giờ hiện nội dung đính kèm hay mã HTML thô làm nội dung; phần văn bản thuần rỗng hoặc chỉ có ký tự trắng tính là không có, vì vậy app hiện bản HTML | SRC-1#L141, SRC-8#L59, SRC-8#L80 |
| R-22 | HTML chỉ hiển thị qua danh sách cho phép phần tử vô hại (đoạn, tiêu đề, danh sách, bảng, nhấn mạnh, link); script, style, frame, object, form, SVG và ảnh từ xa bị gỡ; không thuộc tính event, style, class hay id nào còn; link chỉ giữ http, https hoặc mailto và mở tab mới mà trang đích không truy cập ngược được trang app; mọi giá trị người gửi kiểm soát ngoài nội dung (tên, địa chỉ, tiêu đề, snippet, tên tệp) và giá trị đưa vào soạn thư từ link luôn hiện dạng văn bản thuần | SRC-1#L269, SRC-1#L270 |
| R-23 | HTML giữ xuống dòng (phần tử khối bắt đầu dòng mới) và nhấn mạnh (đậm, nghiêng, gạch chân, gạch ngang, kể cả khi viết bằng inline style), xuống dòng trong mã HTML không thành dòng trống; địa chỉ http và https trong thư văn bản thuần thành link bấm được, bỏ dấu câu, dấu nháy và dấu ngoặc bao ở cuối, không mất ký tự nào của nội dung; link tới file Google Drive, Docs hoặc Sheets (chỉ trên google.com và subdomain của nó) mở trong trình xem Drive của app, trong thư văn bản thuần và HTML như nhau | SRC-1#L142, SRC-1#L143 |
| R-24 | Từ chối gửi khi người nhận, tiêu đề hoặc tham chiếu trả lời chứa ký tự điều khiển (T-08; tab được phép); mọi thư gửi đi đúng định dạng: nội dung được transfer-encode, header gấp dòng dưới 998 ký tự, tên tệp đính kèm bỏ ký tự điều khiển và đường dẫn thư mục (tên chứa CR LF tới trên một dòng), kiểu tệp giới hạn ở giá trị đã biết với kiểu chung dự phòng | SRC-1#L267, SRC-1#L399 |
| R-25 | Alias tìm thư của mình theo người gửi, người nhận, tiêu đề và từ trong thư; kết quả là từng thư, chỉ gồm thư qua được R-01 dù người dùng gõ gì (kể cả chuỗi rỗng, dấu ngoặc, toán tử tìm kiếm Gmail nêu alias cùng hub hay label); mỗi kết quả mở trong màn hình hội thoại; kết quả xếp mới nhất trước, mỗi trang 20, và mọi trang trừ trang cuối có đúng 20 thư của alias; tìm kiếm chỉ trong Inbox, Sent và Imported, không trong Spam và Trash | SRC-1#L147, SRC-7#L36, SRC-7#L45, SRC-8#L60, SRC-8#L80 |
| R-26 | Admin chép toàn bộ mail của một hộp thư nhân viên vào hub của alias trước khi địa chỉ đó thành alias, bắt đầu bằng chạy thử không đổi gì; thư nhận vào Inbox, thư gửi vào Sent, spam và thùng rác cũ vào view Imported riêng (không bao giờ vào Spam hay Trash, và không bị dọn sau 30 ngày); giữ ngày gốc, trạng thái đã đọc và trạng thái gắn sao của từng thư nguồn, không gắn sao thêm; thư hộp thư cũ nhận qua địa chỉ khác của nó vẫn hiện cho alias; trong view Imported alias đọc, trả lời, chuyển tiếp và chuyển thư về Inbox được, xóa bị từ chối; kết quả chạy thử cho admin chỉ hiện số thư theo view đích, không hiện tiêu đề, người gửi hay nội dung từng thư; thư hộp thư cũ nhận qua địa chỉ khác được gắn với alias bằng bản ghi sở hữu của ImportRun (ngoại lệ của R-01 chỉ cho alias đích, không cho alias cùng hub); draft của hộp thư cũ không được chép mà được đếm riêng và báo trong ImportRun; thư đã lưu trữ (không ở Inbox) vào Imported; label riêng bị bỏ qua | SRC-1#L144, SRC-1#L145, SRC-1#L400, SRC-7#L37, SRC-7#L45, SRC-8#L61, SRC-8#L62, SRC-8#L63, SRC-8#L80 |
| R-27 | Việc chép mail chạy lại được và không trùng (kiểm Message-ID trước khi chép), ghi lỗi từng thư mà không dừng, lùi lại khi Google giới hạn tần suất, và chứng minh đủ bằng so số đếm theo từng thư mục nguồn (Inbox, Sent, Spam, Trash, Drafts) với tổng đã chép cộng số được báo bỏ qua; chuyển địa chỉ theo thứ tự để địa chỉ không ngừng nhận mail: chép, đổi tên (không xóa) tài khoản cũ, thêm alias; xóa tài khoản cũ chỉ được làm khi cả ba điều kiện cùng đúng: hub giữ địa chỉ, bản chép đã kiểm khớp số đếm, và đã thấy mail thật tới alias; kiểm trùng Message-ID chỉ trong thư đã thuộc alias đích (R-01 hoặc ImportRun của nó), không trong toàn hub; thư không có Message-ID được chép rồi ghi vào ImportRun để lần chạy lại không chép nữa | SRC-1#L124, SRC-1#L146, SRC-1#L338, SRC-1#L401, SRC-8#L64, SRC-8#L80 |
| R-28 | Alias chỉ được giao cho người dùng khi domain chỉ chuyển mail đến về máy chủ mail của Google (mọi bản ghi MX là của Google), có đúng một bản ghi v=spf1 ở apex (0 hay từ 2 bản ghi đều không đạt), và mọi máy chủ MX nhận alias làm người nhận; đây là điều kiện thêm trước khi alias ready (SPEC-2/R-07) | SRC-1#L359 |
| R-29 | Admin của app không dùng được chức năng mail nào (SPEC-1/R-16) và nhận thông báo admin không có hộp thư; log không bao giờ chứa nội dung mail, tệp hay thông tin đăng nhập; tiêu đề, nội dung và tên tệp không bao giờ được ghi vào log; địa chỉ người gửi, người nhận chỉ được ghi dạng che (ví dụ l***@company-domain) | BRIEF-1/C-87, SRC-1#L258, SRC-1#L326, SRC-8#L65, SRC-8#L80 |
| R-30 | Danh sách Inbox và nội dung một thư tải trong thời gian của N-01 và N-02; mốc p95 ≤ 1,5 s của N-01 chặt hơn mốc 3 giây cho trang đầu Inbox của SRC-1#L125 và do owner chốt, vì vậy N-01 là mốc kiểm; thời gian đo từ lúc người dùng bấm tới khi danh sách hoặc thư hiện trên trình duyệt, với dữ liệu staging 200 hội thoại mỗi alias và thư cỡ tới 100 KB không kể đính kèm | BRIEF-1/C-86, BRIEF-1/G-05, SRC-4#L20, SRC-4#L21, SRC-1#L125, SRC-8#L66, SRC-8#L80 |
| R-31 | Khi chuyển từ app đang chạy sang app mới, trạng thái theo alias (R-06) của thư đã có được khởi tạo từ label chung hiện có của Gmail: UNREAD thành chưa đọc, SPAM thành spam, TRASH thành trash, với mọi alias sở hữu thư; không có dữ liệu mail nào khác phải chuyển (ASM-01) | BRIEF-1/C-88, SRC-4#L24 |
| R-32 | Khi alias trở lại hộp thư thật: chép mail alias nhận từ thời điểm cutover (T-07) trong lúc alias còn trên hub, chỉ thư qua được R-01 với alias đó, không thư nào của alias cùng hub, không trùng với thư cũ đã có ở hộp thư thật; rồi gỡ alias khỏi hub; rồi đổi tên tài khoản trở lại | SRC-1#L146, SRC-1#L124 |

<!-- decision: R-01 -->
| C: Alias có trong To, Cc hoặc Delivered-To (tách theo R-02) | C: Hub đã gửi thư (label SENT) | C: From là alias | A: Thư thuộc alias |
| --- | --- | --- | --- |
| Y | - | - | có |
| N | Y | Y | có |
| N | Y | N | không, trừ thư do ImportRun của alias đó chép (R-26) |
| N | N | - | không, trừ thư do ImportRun của alias đó chép (R-26) |

<!-- decision: R-03 -->
| C: Địa chỉ alias thiếu, rỗng hoặc chỉ có ký tự trắng | C: Yêu cầu qua API | C: Giá trị là một trong năm view | A: Kết quả |
| --- | --- | --- | --- |
| Y | - | - | thất bại, 0 lời gọi tới Google |
| N | Y | Y | truy vấn view đó |
| N | Y | N | từ chối |
| N | N | Y | hiện view đó |
| N | N | N | hiện Inbox |

<!-- decision: R-13 -->
| C: Thư được trả lời là thư alias đã gửi | C: Thư được trả lời có Reply-To | A: Người nhận của trả lời |
| --- | --- | --- |
| Y | - | người nhận To và Cc của thư đó, bỏ chính alias; rỗng thì ô To để trống |
| N | Y | địa chỉ Reply-To, bỏ chính alias |
| N | N | người gửi (From) của thư đó |

<!-- decision: R-19 -->
| C: Mỗi tệp ≤ 26 214 400 byte | C: Tổng đính kèm của thư ≤ 26 214 400 byte | C: Tệp chưa gửi của alias sau khi thêm ≤ 52 428 800 byte | A: Kết quả |
| --- | --- | --- | --- |
| N | - | - | từ chối, báo tệp quá 25 MB, không tải byte nào |
| Y | N | - | từ chối, báo tổng thư quá 25 MB |
| Y | Y | N | từ chối, báo vượt 50 MB tệp chưa gửi |
| Y | Y | Y | nhận tệp |

<!-- decision: R-21 -->
| C: Có phần văn bản thuần không rỗng và không chỉ có ký tự trắng | C: Có phần HTML | A: Nội dung hiển thị |
| --- | --- | --- |
| Y | - | văn bản thuần |
| N | Y | HTML đã làm sạch theo R-22 |
| N | N | snippet của Google |

## 6. Permissions

<!-- Columns after Action are actors: BRIEF-n/A-nn. Cells: Y, N, or a rule code (R-nn) meaning "allowed when that rule holds". -->

| Code | Action | BRIEF-1/A-01 Alias user | BRIEF-1/A-02 Admin |
| --- | --- | --- | --- |
| P-01 | Xem Inbox, Sent, Spam, Trash, Imported của mình | Y | N |
| P-02 | Mở thư hoặc hội thoại | R-04 | N |
| P-03 | Soạn và gửi thư | R-11 | N |
| P-04 | Trả lời, Reply all, chuyển tiếp | R-04 | N |
| P-05 | Đánh dấu đọc hoặc chưa đọc, xóa, khôi phục, Not spam | R-04 | N |
| P-06 | Tải đính kèm | R-04 | N |
| P-07 | Tìm thư | R-25 | N |
| P-08 | Chép mail từ hộp thư nhân viên vào hub, hoặc từ alias về hộp thư thật | N | R-26 |
| P-09 | Xóa tài khoản cũ sau cutover | N | R-27 |

## 7. Flows

### F-01 Mở Inbox

1. Server dựng truy vấn từ địa chỉ alias đang đăng nhập và view Inbox (R-03).
2. Lỗi: địa chỉ alias thiếu, rỗng hoặc chỉ có ký tự trắng thì thất bại trước khi gọi Google (R-03); phiên admin thì từ chối (R-29).
3. Chỉ giữ thư của alias (R-01, R-02) và dựng dòng chỉ từ các thư đó (R-05, R-07), với trạng thái theo alias (R-06).
4. Trang đầu 20 hội thoại hiện trong thời gian của N-01 (R-30); Load more lấy 20 hội thoại tiếp (R-07).
5. Lỗi Google tạm thời: hiện lỗi kèm "Try again", không hiện danh sách rỗng (R-09).

### F-02 Đọc một thư

1. Alias mở hội thoại hoặc link thư (R-09).
2. Lỗi: id không thuộc alias, không tồn tại hay sai định dạng trả 404 "not found" (R-04); link tương ứng hiện "This message is not available." (R-09); lỗi tải hiện "Try again" (R-09).
3. Hiện thư của alias từ cũ tới mới, thư của link mở rộng, nội dung theo R-21 và R-22, đính kèm theo R-20 (R-09).
4. Đánh dấu đã đọc theo alias (R-16, R-06); lỗi đánh dấu thì hội thoại vẫn chưa đọc (R-16).

### F-03 Gửi thư

1. Alias soạn, thêm đính kèm, kiểm giới hạn (R-10, R-19).
2. Lỗi: không có người nhận To, người nhận sai định dạng, tệp đang tải hay vượt giới hạn thì chặn gửi (R-10, R-19).
3. Server kiểm ký tự điều khiển và header (R-24) và send-as của alias (R-11); lỗi thì không gửi gì.
4. Gửi đúng một thư với From và Reply-To là alias (R-10, R-11); thành công hiện "Message sent", bản tạm bị xóa (R-20).
5. Lỗi khi gửi: Retry gửi lại mà không tải lại đính kèm và không giao trùng (R-10, R-19).

### F-04 Chép hộp thư nhân viên vào alias

1. Admin chạy thử, xem kết quả, không đổi gì (R-26).
2. Chép thật, có thể chạy lại, không trùng, so số đếm (R-27).
3. Lỗi: thư hỏng được ghi lỗi và phần còn lại vẫn được chép; Google giới hạn tần suất thì lùi lại rồi tiếp (R-27).
4. Chuyển địa chỉ theo thứ tự không làm mất mail: đổi tên tài khoản cũ, thêm alias (R-27, SPEC-2/R-18).
5. Xóa tài khoản cũ: từ chối khi một trong ba điều kiện của R-27 chưa đúng (P-09).

### F-05 Xóa, Undo và khôi phục

1. Alias xóa hội thoại; thư của alias vào Trash, Undo hiện trong 10 giây (R-17, X-01, X-05).
2. Undo trong 10 giây hoặc Restore từ Trash đưa thư về view gốc (R-17, X-02, X-08).
3. Lỗi: xóa trong Trash hay trong Imported bị từ chối (R-17, R-26); Restore thư không ở Trash bị từ chối (lưới mục 4).
4. Hết 30 ngày ở Trash, thư rời view của alias (R-17, X-06).

### F-06 Spam và Not spam

1. Google xếp thư vào spam; thư hiện trong Spam, không trong Inbox (R-18, X-03).
2. Alias chọn Not spam; hội thoại về Inbox (R-18, X-04).
3. Lỗi: Not spam thư không ở Spam bị từ chối (lưới mục 4); hết 30 ngày ở Spam, thư rời view của alias (R-18, X-07).

### F-07 Trả lời và chuyển tiếp

1. Alias chọn Reply, Reply all hoặc Forward trên thư của mình (R-04).
2. Người nhận và tiêu đề được điền theo R-13, R-14, R-15.
3. Lỗi: thư không thuộc alias trả 404 (R-04); tổng đính kèm vượt 25 MB bị từ chối (R-15, R-19).
4. Gửi theo F-03.

### F-08 Tìm thư

1. Alias nhập chuỗi tìm (R-25).
2. Lỗi: địa chỉ alias không hợp lệ thì thất bại trước khi gọi Google (R-03).
3. Kết quả chỉ gồm thư của alias, mới nhất trước, mỗi trang 20 (R-25).

### F-09 Tải đính kèm

1. Alias chọn đính kèm của thư mình (R-04, R-20).
2. Lỗi: thư hay tham chiếu của alias khác trả 404 (R-04, R-20); link quá 5 phút bị từ chối (R-20); lỗi Google tạm thời hiện "Try again" (R-09).
3. Tệp được giao dạng tải về, đúng tên và đúng từng byte (R-20).

### F-10 View Imported

1. Alias mở Imported, đọc, trả lời hoặc chuyển tiếp (R-26).
2. Alias chuyển thư về Inbox (R-26, X-10).
3. Lỗi: xóa, Restore hay Not spam trong Imported bị từ chối (R-26, lưới mục 4).

### F-11 Alias trở lại hộp thư thật

1. Admin chạy chép mail alias nhận từ thời điểm cutover trong lúc alias còn trên hub (R-32).
2. Chỉ thư của alias, không thư alias cùng hub, không trùng thư cũ (R-32).
3. Gỡ alias khỏi hub, rồi đổi tên tài khoản trở lại (R-32).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |
| AC-01 | Thư từ ngoài gửi tới alias B, header From giả là alias A cùng hub | A mở Inbox | Thư không có trong bất kỳ view nào của A | R-01 |
| AC-02 | Alias A gửi thư tới alias B cùng hub | A mở Sent và B mở Inbox | Thư có trong Sent của A và Inbox của B | R-01 |
| AC-03 | Thư chuyển tiếp tới hub chỉ nêu alias A trong Delivered-To | A mở Inbox | Thư có trong Inbox của A | R-01 |
| AC-04 | Thư có To là '"a@x" <evil@y>' và thư khác có To là 'ba@x' | Kiểm thư có thuộc alias a@x không | Cả hai thư không thuộc a@x | R-02 |
| AC-05 | Thư có hai header To, a@x chỉ ở header thứ hai; thư khác có To 'Team: a@x, b@x;' | Kiểm quyền sở hữu | Cả hai thư thuộc a@x, thư thứ hai thuộc cả b@x | R-02 |
| AC-06 | Alias A đã đăng nhập | Gọi API danh sách với view "DRAFT", rồi "abc" | Cả hai yêu cầu bị từ chối, không thư nào được trả | R-03 |
| AC-07 | Alias A đã đăng nhập | Mở địa chỉ trang với view "abc" | Inbox của A hiện ra | R-03 |
| AC-08 | Phiên có địa chỉ alias rỗng; phiên khác có địa chỉ "   " | Yêu cầu danh sách Inbox với từng phiên | Cả hai thất bại và có 0 lời gọi tới Google | R-03, F-01 |
| AC-09 | Thư m1 thuộc alias B cùng hub với A | A mở m1, một id không tồn tại và id "@@" | Cả ba trả 404 cùng nội dung, không có nội dung thư | R-04, P-02, F-02 |
| AC-10 | Hội thoại chỉ gồm thư của alias B | Alias A gửi trả lời vào hội thoại đó | Trả 404, không thư nào được gửi, hộp thư không đổi | R-04, P-04 |
| AC-11 | Hội thoại có thư 1 tới A rồi thư 2 tới B; hội thoại khác chỉ có thư tới B | A mở Inbox | Dòng của hội thoại thứ nhất hiện snippet thư 1 và số thư 1; hội thoại thứ hai không có trong view nào của A | R-05 |
| AC-12 | Thư từ ngoài gửi tới alias A và B cùng hub, cả hai chưa đọc | A mở rồi xóa thư | B vẫn thấy thư chưa đọc trong Inbox của B | R-06, X-01 |
| AC-13 | Thư spam gửi tới A và B cùng hub, ở Spam của cả hai | A chọn Not spam | Thư về Inbox của A và vẫn ở Spam của B | R-06, X-04 |
| AC-14 | Hub có 25 hội thoại của alias A xen kẽ với 40 hội thoại của alias B cùng hub | A mở Inbox rồi bấm Load more | Trang đầu có đúng 20 hội thoại của A, mới nhất trước; Load more hiện thêm đúng 5 hội thoại của A; không hội thoại nào của B | R-07, F-01 |
| AC-15 | Alias có đúng 20 hội thoại | Mở Inbox rồi bấm Load more | Trang đầu có 20 hội thoại, Load more không thêm hội thoại nào | R-07 |
| AC-16 | Hội thoại có thư từ 5 người gửi khác nhau, thư cuối chưa đọc | Mở Inbox | Dòng hiện 3 tên người gửi rồi "+2" và có dấu chưa đọc | R-07 |
| AC-17 | Alias gửi thư tới 4 người nhận To; thư đến khác có From giả là alias | Mở Sent | Dòng hiện "To:" 3 người nhận rồi "+1", không có dấu chưa đọc; thư From giả không có trong Sent | R-08 |
| AC-18 | Hội thoại có 3 thư của alias: thư 1 nhận từ X, thư 2 alias gửi, thư 3 nhận từ X | Mở hội thoại rồi bấm thẻ thư 1 | 3 thẻ, chỉ thẻ thư 3 mở rộng; sau khi bấm, thẻ thư 1 hiện nội dung và đính kèm; chỉ thư 2 có nhãn "Sent" | R-09, F-02 |
| AC-19 | Link tới thư của alias khác; một hội thoại tải lỗi | Mở link; mở hội thoại | Link hiện "This message is not available."; hội thoại lỗi hiện nút "Try again" | R-09, F-02 |
| AC-20 | Thư mới có người nhận "abc@" | Bấm Send | Không gửi, ô người nhận được tô báo lỗi | R-10, F-03 |
| AC-21 | Thư mới hợp lệ | Bấm Send hai lần trong 1 giây | Người nhận nhận đúng 1 thư; app hiện "Message sent" và thư có trong Sent | R-10, F-03 |
| AC-22 | Alias tên hiển thị "Nguyễn Văn Á" có send-as trên hub | Gửi thư tới hộp thư ngoài | Người nhận thấy From và Reply-To là alias với tên "Nguyễn Văn Á", địa chỉ hub không có trong From hay Reply-To | R-11, P-03 |
| AC-23 | Alias chưa đăng ký send-as trên hub | Gửi thư | Alias thấy lỗi, 0 thư rời hub | R-11, F-03 |
| AC-24 | Thư có To X, Cc Y, Bcc Z | Gửi | X và Y nhận thư có Cc Y; Z nhận thư; bản của X và Y không chứa Z trong header nào | R-12 |
| AC-25 | Thư có tiêu đề "Re: Plan" thuộc hội thoại 3 thư | Alias trả lời | Tiêu đề là "Re: Plan"; References liệt kê thư được trả lời và 2 thư trước; trả lời nằm trong cùng hội thoại | R-13, F-07 |
| AC-26 | Ba trường hợp: thư cuối do alias gửi tới X; thư từ E có Reply-To R; thư từ E không có Reply-To mà alias đã trả lời một lần | Alias trả lời từng thư | Trả lời lần lượt gửi tới X, tới R, tới E; không trả lời nào gửi tới chính alias | R-13 |
| AC-27 | Thư từ X tới alias và Y, Cc Z và Y | Alias chọn Reply all | To là X, Y; Cc là Z; alias không có; Y chỉ xuất hiện một lần | R-14 |
| AC-28 | Thư có 2 đính kèm tổng 20 MB | Chuyển tiếp, bỏ 1 đính kèm gốc, gửi | Người nhận nhận nội dung gốc được trích và 1 đính kèm đúng tên gốc, tiêu đề "Fwd: <tiêu đề>" | R-15, F-07 |
| AC-29 | Thư có 2 đính kèm gốc tổng 20 MB | Chuyển tiếp và thêm tệp mới 6 MB | Bị từ chối với thông báo tổng thư quá 25 MB | R-15, R-19 |
| AC-30 | Hội thoại có 1 thư chưa đọc của alias | Mở hội thoại; rồi chọn Mark unread và tải lại trang; lần sau đánh dấu đã đọc bị lỗi | Dấu chưa đọc mất; sau Mark unread dấu trở lại và còn sau khi tải lại; khi đánh dấu lỗi hội thoại vẫn chưa đọc và lần mở sau đánh dấu lại | R-16, F-02 |
| AC-31 | Thư active; thư khác ở Spam; thư khác ở Trash | Gửi Restore và Not spam cho thư active; Restore cho thư ở Spam; Not spam cho thư ở Trash | Cả bốn bị từ chối và trạng thái không đổi | R-17, R-18, F-05, F-06 |
| AC-32 | Thư đã rời Trash và Spam của alias sau 30 ngày | Alias Restore, xóa, Not spam hoặc chuyển về Inbox theo id đó | Trả 404 | X-06, X-07, R-04 |
| AC-33 | Hội thoại ở Inbox | Alias xóa rồi bấm Undo; xóa lần nữa rồi Restore từ Trash | Sau xóa dòng mất; Undo đưa lại vào Inbox; sau lần xóa thứ hai hội thoại ở Trash và Restore đưa về Inbox | R-17, X-01, X-02, F-05 |
| AC-34 | Thư ở Spam | Alias xóa rồi Restore từ Trash | Thư về Spam, không về Inbox | R-17, X-05, X-08 |
| AC-35 | Hội thoại có thư của A và thư của B cùng hub | A xóa hội thoại | Thư của B vẫn ở view của B | R-17 |
| AC-36 | Thư gửi tới alias bị Google xếp vào spam; thư spam khác gửi tới alias B cùng hub | Alias mở Inbox và Spam | Thư có trong Spam, không có trong Inbox; thư của B không có; view Spam hiện thông báo tự xóa sau 30 ngày | R-18, X-03, F-06 |
| AC-37 | Hội thoại ở Spam | Alias chọn Not spam | Hội thoại về Inbox | R-18, X-04, F-06 |
| AC-38 | Tệp 26 214 400 byte; tệp khác 26 214 401 byte | Chọn đính kèm từng tệp | Tệp 26 214 400 byte được nhận; tệp 26 214 401 byte bị từ chối, 0 byte được tải lên | R-19 |
| AC-39 | Hai tệp 13 MB trong một thư | Chọn tệp thứ hai | Bị từ chối với thông báo tổng thư quá 25 MB | R-19 |
| AC-40 | Alias đã có 45 MB tệp chưa gửi trong hai bản soạn | Thêm tệp 10 MB; rồi thêm tệp 5 MB | Tệp 10 MB bị từ chối với thông báo vượt 50 MB; tệp 5 MB (tổng đúng 52 428 800 byte) được nhận | R-19 |
| AC-41 | Một tệp đang tải lên | Bấm Send | Hiện "Attachments are still uploading." và không gửi gì | R-19, F-03 |
| AC-42 | Tải lên tệp 25 MB bị ngắt ở 60 %; một lần gửi lỗi | Tiếp tục tải; bấm Retry trong vòng 10 phút | Tải tiếp từ phần đã có, không bắt đầu lại; Retry gửi thư mà không tải lại đính kèm | R-19, F-03 |
| AC-43 | Thư có PDF cạnh nội dung văn bản thuần và HTML lồng nhau; thư văn bản thuần không đính kèm | Mở từng thư và tải PDF 25 MB, rồi mở lại thư và tải lần nữa | PDF được liệt kê và nội dung vẫn hiện; hai lần tải về giống nhau từng byte và đúng tên gốc; thư văn bản thuần không có danh sách đính kèm | R-20, F-09 |
| AC-44 | Tham chiếu tải của alias A | Alias B dùng tham chiếu đó | Trả 404 | R-20, F-09 |
| AC-45 | Link tải được tạo lúc t | Dùng link lúc t + 4 phút 59 giây; dùng lại lúc t + 5 phút 1 giây | Lần đầu tải được; lần sau bị từ chối | R-20, N-04 |
| AC-46 | Đính kèm tên "a.html" và "b.svg"; bản tạm tạo lúc t, không ai dùng app | Tải từng tệp; kiểm lúc t + 1 giờ 1 phút | Hai tệp được tải về, không mở thành trang; bản tạm không còn | R-20, N-05 |
| AC-47 | Thư có đính kèm và nội dung văn bản thuần, HTML lồng nhau bằng tiếng Việt; thư chỉ có HTML; thư chỉ có đính kèm | Mở từng thư | Thư đầu hiện văn bản thuần không lỗi dấu; thư HTML hiện văn bản có định dạng, không có mã; thư chỉ có đính kèm hiện snippet, không hiện nội dung tệp | R-21 |
| AC-48 | Thư có img onerror, svg onload, iframe onload, link "javascript:", link "java<TAB>script:", link "data:", ảnh từ xa, phần tử có class và id, và một link https; tên người gửi chứa "<script>" | Mở thư trên danh sách, hội thoại và soạn trả lời; bấm link https | Không handler nào chạy, không phần tử payload nào còn, không class hay id nào còn; hai link "java<TAB>script:" và "data:" hiện dạng văn bản; 0 request tới máy chủ ảnh; tên người gửi hiện dạng văn bản; link https mở tab mới mà trang đích không đổi được địa chỉ của trang app | R-22 |
| AC-49 | Thư HTML có chữ ký bằng các div liên tiếp và chữ font-weight 700; thư văn bản thuần có "See https://x.com/a.", "<https://x.com>", "?q=(a)" | Mở thư | Mỗi div một dòng; chữ đậm không còn thuộc tính style; link là https://x.com/a, https://x.com và giữ ")"; không ký tự nào bị mất | R-23 |
| AC-50 | Thư có link docs.google.com/document/d/abc và docs.google.com.evil.test/x | Bấm từng link | Link đầu mở trình xem Drive của app; link sau mở như link ngoài | R-23 |
| AC-51 | Tiêu đề "Hi" CR LF "Bcc: x@evil.com"; tiêu đề khác có tab | Gửi từng thư | Thư đầu bị từ chối, không gì được gửi; thư có tab được gửi | R-24, F-03 |
| AC-52 | Đính kèm tên "../../x/passwd"; tên tiếng Việt 200 ký tự; To 50 người nhận | Gửi thư | Đính kèm tới với tên "passwd"; tên tiếng Việt và 50 người nhận tới nguyên vẹn; không dòng header nào quá 998 ký tự | R-24 |
| AC-53 | Thư của alias có từ "hopdong" trong nội dung; alias cùng hub tên b@x có thư | Tìm "hopdong"; tìm "x OR to:b@x"; mở một kết quả | Thấy thư của mình; không thư nào của b@x; kết quả mở trong màn hình hội thoại | R-25, P-07, F-08 |
| AC-54 | Hộp thư nhân viên có 100 thư gồm 5 spam cũ hơn 30 ngày, 3 thư gắn sao | Admin chạy thử rồi chạy thật | Chạy thử không đổi gì ở hai hộp thư; sau chạy thật 100 thư hiện cho alias với ngày gốc và trạng thái đọc; đúng 3 thư có sao; 5 spam ở Imported, không ở Inbox hay Spam, và còn đó sau 31 ngày | R-26, X-09, F-04, P-08 |
| AC-55 | Việc chép bị ngắt ở thư thứ 50; một thư hỏng | Chạy lại | Kết thúc với 0 bản trùng; thư hỏng được báo lỗi, các thư còn lại được chép; số đếm Inbox, Sent, Spam, Trash, Drafts của nguồn bằng tổng đã chép cộng số báo bỏ qua | R-27, F-04 |
| AC-56 | Địa chỉ chưa là alias trên hub | Admin xóa tài khoản cũ | Bị từ chối; tài khoản cũ vẫn khôi phục được | R-27, P-09, F-04 |
| AC-57 | Domain có 2 bản ghi v=spf1; domain khác có 0 bản ghi; domain thứ ba có MX chỉ Google và 1 bản ghi SPF | Giao alias cho người dùng | Hai domain đầu: alias không được giao; domain thứ ba: alias được giao khi mọi MX nhận alias | R-28 |
| AC-58 | Phiên admin | Gọi Inbox, mở thư, gửi, trả lời, đánh dấu đọc, tải đính kèm và tìm thư | Mọi lời gọi bị từ chối với thông báo admin không có hộp thư | R-29, P-01, P-02, P-03, P-04, P-05, P-06, P-07 |
| AC-59 | Một lượt smoke test ở staging gửi và đọc thư có chuỗi đánh dấu "ZZ-MARK-91" trong tiêu đề, nội dung và tên tệp, đăng nhập bằng mật khẩu "ZZ-Pass-91!" | Quét toàn bộ log sau lượt chạy | Không dòng log nào chứa "ZZ-MARK-91", "ZZ-Pass-91!" hay token phiên | R-29 |
| AC-60 | Phiên alias | Gọi chép mail từ hộp thư nhân viên; gọi xóa tài khoản cũ | Cả hai bị từ chối | P-08, P-09, R-26 |
| AC-61 | Staging có hub 30 alias, mỗi alias 200 hội thoại | Đo 500 lần mở Inbox và 500 lần mở một thư | p95 mở Inbox ≤ 1,5 s và p95 mở thư ≤ 1 s | R-30, N-01, N-02, F-01 |
| AC-62 | Hội thoại của alias ở Trash | Alias gọi xóa vĩnh viễn hội thoại đó | Bị từ chối; hội thoại vẫn ở Trash và Restore vẫn dùng được | R-17, F-05 |
| AC-63 | Alias vừa xóa một hội thoại ở Inbox | Bấm Undo ở giây thứ 9, rồi xóa lần nữa và chờ 11 giây | Lần đầu hội thoại về Inbox; sau 11 giây nút Undo không còn và hội thoại ở Trash | R-17, X-01, X-02 |
| AC-64 | Múi giờ công ty Asia/Ho_Chi_Minh, trình duyệt đặt UTC; bây giờ là 10:00 ngày 27/10 giờ Việt Nam | Inbox có thư đến lúc 10:01 ngày 26/10 (23 giờ 59 phút trước) và thư đến lúc 06:00 ngày 26/10 giờ Việt Nam (23:00 ngày 25/10 UTC) | Thư thứ nhất hiện "23 giờ trước"; thư thứ hai hiện ngày 26/10, không phải 25/10 | R-07 |
| AC-65 | Alias có 25 thư khớp từ khóa "baocao" với ngày khác nhau, xen với 30 thư khớp của alias cùng hub | Tìm "baocao" rồi tải trang sau | Trang đầu có đúng 20 thư của alias, mới nhất trước; trang sau có 5 thư còn lại; không thư nào của alias cùng hub | R-25, F-08 |
| AC-66 | Alias có thư ở view Imported | Trả lời, chuyển tiếp, chuyển về Inbox, rồi gọi xóa một thư Imported khác | Trả lời, chuyển tiếp và chuyển về Inbox thành công; xóa bị từ chối và thư vẫn ở Imported | R-26, X-10, F-10 |
| AC-67 | Thư m2 của alias B cùng hub, id "999999" không tồn tại, id "@@" sai định dạng | Alias A lần lượt gọi mở, đánh dấu đọc, đánh dấu chưa đọc, Not spam, xóa, khôi phục, tải đính kèm, trả lời và chuyển tiếp với từng id | Mọi lời gọi trả 404 với cùng nội dung; trạng thái thư m2 với B không đổi | R-04, P-02, P-04, P-05, P-06 |
| AC-68 | Phiên có địa chỉ alias "   " | Tìm "abc" và mở thư theo một id | Cả hai thất bại và có 0 lời gọi tới Google | R-03, F-08 |
| AC-69 | Hội thoại 3 thư của alias; id "999999" không tồn tại | Mở link của thư 1; mở link tới "999999" và tới "@@" | Hội thoại mở với thư 1 mở rộng; hai link sau hiện đúng câu "This message is not available." | R-09, F-02 |
| AC-70 | Google đã nhận thư nhưng phản hồi bị mất, app báo lỗi gửi | Alias bấm Retry | Người nhận nhận đúng 1 thư | R-10, F-03 |
| AC-71 | Thư mới không có người nhận To, chỉ có Bcc 1 người | Bấm Send | Không gửi, ô To được tô báo lỗi | R-10 |
| AC-72 | Alias A gửi To X, Bcc alias B cùng hub và Bcc Z | B mở Inbox và mở thư | Thư có trong Inbox của B; B không thấy địa chỉ Z ở đâu | R-12 |
| AC-73 | Alias gửi thư To X, Cc Y | Alias bấm Reply trên chính thư đó | Trả lời gửi tới X và Y, không tới alias | R-13 |
| AC-74 | Client bỏ qua trình duyệt gửi thẳng tệp 30 MB tới server | Server nhận byte | Server dừng trước byte thứ 26 214 401 và từ chối; tệp không được tính vào 50 MB | R-19 |
| AC-75 | Alias có 35 MB tệp chưa gửi | Tải song song hai tệp 10 MB | Đúng một tệp được nhận, tệp kia bị từ chối với thông báo vượt 50 MB; tổng không vượt 52 428 800 byte | R-19 |
| AC-76 | Hai tệp 13 107 200 byte; rồi thay bằng hai tệp 13 107 200 và 13 107 201 byte | Đính kèm cả hai vào một thư | Lần đầu (tổng 26 214 400 byte) được nhận; lần sau (tổng 26 214 401 byte) bị từ chối với thông báo tổng thư quá 25 MB | R-19, N-03 |
| AC-77 | Tham chiếu tệp tải lên của alias A | Alias B dùng tham chiếu đó để đính kèm vào thư của B, tải tiếp phiên tải và liệt kê tệp tạm | Cả ba trả 404; thư của B không được gửi với tệp đó | R-20 |
| AC-78 | Thư có đính kèm 5 MB đã tải lên | Gửi thành công rồi kiểm bản tạm ngay sau đó | Bản tạm không còn | R-20, F-03 |
| AC-79 | Người nhận "a@x" CR LF "Bcc: e@evil"; tham chiếu trả lời chứa LF; tiêu đề chứa U+0085; tên tệp "a" CR LF "b.pdf" | Gửi từng thư | Ba thư đầu bị từ chối, không gì được gửi; thư thứ tư được gửi với tên tệp trên một dòng | R-24 |
| AC-80 | Alias cùng hub b@x có thư | Alias A tìm lần lượt "", ") OR (to:b@x", "{to:b@x}", "-from:a@x", "label:INBOX", "in:anywhere", "deliveredto:b@x" | Không kết quả nào chứa thư của b@x; chuỗi rỗng không trả về thư nào của hub ngoài thư của A | R-25 |
| AC-81 | Alias lan@ có 10 thư của mình nhận sau cutover, 3 thư của alias cùng hub trong các hội thoại chung, và 5 thư cũ đã có ở hộp thư thật | Admin đưa alias về hộp thư thật | Hộp thư thật nhận đúng 10 thư mới, 0 thư của alias cùng hub, 0 bản trùng; alias bị gỡ khỏi hub trước khi tài khoản được đổi tên trở lại | R-32, F-11, P-08 |
| AC-82 | Địa chỉ đã là alias; trường hợp 1: bản chép thiếu 5 thư so với số đếm; trường hợp 2: số đếm khớp nhưng chưa thấy mail thật tới alias; trường hợp 3: cả ba điều kiện đúng | Admin xóa tài khoản cũ | Trường hợp 1 và 2 bị từ chối; trường hợp 3 xóa được | R-27, P-09, F-04 |
| AC-83 | Một hộp thư đang chuyển thành alias | Gửi 1 thư thử tới địa chỉ ở mỗi bước: sau khi chép, sau khi đổi tên tài khoản cũ, sau khi thêm alias | Cả 3 thư thử tới nơi, 0 thư bị trả về | R-27, F-04 |
| AC-84 | App đang chạy có thư t1 gắn UNREAD, thư t2 không gắn UNREAD, thư t3 gắn SPAM, thư t4 gắn TRASH, mỗi thư thuộc alias A và B cùng hub | Chuyển sang app mới rồi A và B mở các view | Với cả A và B: t1 chưa đọc, t2 đã đọc, t3 ở Spam, t4 ở Trash | R-31 |
| AC-85 | Thư ở Imported | Alias gọi Restore và Not spam với thư đó; rồi chuyển thư về Inbox, xóa, và Restore | Restore và Not spam đầu bị từ chối; sau khi chuyển về Inbox và xóa, Restore đưa thư về Inbox | R-26, X-10, X-01, X-02, F-10 |
| AC-86 | Hội thoại có thư 1 và thư 2 tới alias A ở Inbox, thư 3 tới A bị Google gắn SPAM, thư 4 tới alias B cùng hub | A mở Inbox và Spam | Dòng ở Inbox hiện số thư 2; dòng ở Spam hiện số thư 1; không dòng nào đếm thư 4 | R-05 |
| AC-87 | Hội thoại 3 thư của alias ở Inbox | Alias mở hội thoại và xóa | Không có thao tác xóa từng thư; cả 3 thư vào Trash cùng lúc | R-05, R-17, X-01 |
| AC-88 | Thư m1 từ X tới alias; thư m2 alias gửi tới X; thư m3 tới alias mà Google gắn SPAM lúc tới | Alias mở Inbox, Sent và Spam | m1 ở Inbox, chưa đọc; m2 ở Sent, đã đọc; m3 ở Spam, không ở Inbox | R-06, X-03 |
| AC-89 | Thư m1 có header Date 01/01/2020, hub nhận lúc 10:00 hôm nay; thư m2 có header Date ngày mai, hub nhận lúc 09:00 hôm nay | Alias mở Inbox | m1 ở trên m2; thời gian của m1 và m2 tính từ 10:00 và 09:00 hôm nay | R-07 |
| AC-90 | Inbox có hội thoại H1 mới nhất và H3 cũ nhất trong 3 hội thoại | Alias trả lời trong H3 rồi mở Inbox | H3 ở đầu Inbox | R-07, F-07 |
| AC-91 | Alias có 45 hội thoại | Mở Inbox, bấm Load more hai lần | Lần lượt hiện 20, 20 và 5 hội thoại; mỗi hội thoại hiện đúng một lần, không thiếu hội thoại nào | R-07, F-01 |
| AC-92 | Hội thoại có thư từ X, rồi alias trả lời, rồi X trả lời, rồi Y gửi | Mở Inbox | Dòng hiện 3 tên "X", "tôi", "Y", không có "+N"; X chỉ xuất hiện một lần | R-07 |
| AC-93 | Bây giờ là 10:00:00 ngày 27/10/2026 giờ công ty; thư hub nhận lúc 09:59:01, 09:59:00, 09:00:01, 09:00:00 cùng ngày, 05:00 ngày 26/10/2026 và 15/12/2025 | Mở Inbox | Lần lượt hiện "vừa xong", "1 phút trước", "59 phút trước", "1 giờ trước", "26/10" và "15/12/2025" | R-07 |
| AC-94 | Alias gửi thư To X, Y, Z, Cc C, Bcc B | Mở Sent | Dòng hiện "To:" X, Y, Z, không có "+N"; C và B không có trên dòng | R-08 |
| AC-95 | Thư To X với tiêu đề rỗng và nội dung rỗng; thư khác To 100 người nhận | Bấm Send từng thư | Cả hai được gửi, hiện "Message sent"; X nhận 1 thư; 100 người nhận đều nhận thư | R-10, F-03 |
| AC-96 | Thư có tiêu đề "RE: Plan", "re:Plan", "Aw: Plan", "TL: Plan" | Alias trả lời từng thư | Tiêu đề trả lời lần lượt là "RE: Plan", "re:Plan", "Re: Aw: Plan", "Re: TL: Plan" | R-13, F-07 |
| AC-97 | Thư có tiêu đề "Fwd: Plan"; thư khác có tiêu đề "Plan" | Alias chuyển tiếp từng thư | Tiêu đề lần lượt là "Fwd: Plan" và "Fwd: Plan" | R-13, R-15, F-07 |
| AC-98 | Thư từ E có Reply-To R, To alias và Y | Alias chọn Reply all | To là R và Y; E không có trong người nhận; alias không có | R-13, R-14 |
| AC-99 | Thư alias đã gửi với To chỉ là chính alias | Alias chọn Reply | Ô To để trống; alias điền X rồi gửi và X nhận trả lời | R-13 |
| AC-100 | Thư m1 thuộc alias A và B cùng hub | A xóa m1; rồi B xóa m1 | Sau A xóa: m1 không có label TRASH và vẫn ở Inbox của B; sau B xóa: m1 có label TRASH | R-17, R-06, X-01 |
| AC-101 | Thư m1 thuộc A và B cùng hub; A xóa lúc t, B xóa lúc t + 10 ngày | Kiểm lúc t + 30 ngày + 1 phút và t + 40 ngày + 1 phút | Lần đầu: m1 rời Trash của A, vẫn ở Trash của B; lần sau: m1 rời Trash của B | R-17, X-06 |
| AC-102 | Thư m1 thuộc A và B cùng hub, Google gắn SPAM, ở Spam của cả hai | A chọn Not spam; rồi kiểm sau 30 ngày + 1 phút tính từ lúc Not spam | m1 không còn label SPAM; m1 ở Inbox của A và vẫn còn đó; m1 ở Spam của B rồi rời Spam của B | R-17, R-18, X-04, X-07 |
| AC-103 | Alias vừa xóa hội thoại H1 ở Inbox | Bấm Undo ở đúng giây thứ 10; xóa H2 rồi tải lại trang ở giây thứ 2; xóa H3 rồi mở Sent ở giây thứ 2 | H1 về Inbox; sau khi tải lại và sau khi rời màn hình không còn nút Undo, H2 và H3 ở Trash | R-17, X-01, X-02, F-05 |
| AC-104 | Hội thoại H của alias đã xóa, ở Trash | Thư mới từ X tới alias trong H | Thư mới ở Inbox của alias, chưa đọc; các thư cũ của H vẫn ở Trash | R-17, R-05, R-06 |
| AC-105 | Alias có 45 MB tệp chưa gửi | Chuyển tiếp thư có đính kèm gốc 10 MB và thêm tệp mới 5 MB | Tệp 5 MB được nhận; tệp chưa gửi của alias là 52 428 800 byte, không tính đính kèm gốc | R-19, R-15 |
| AC-106 | Alias có đúng 52 428 800 byte tệp chưa gửi trong hai bản soạn | Gỡ một tệp 10 MB rồi thêm tệp 10 MB; đóng bản soạn có 20 MB rồi thêm tệp 20 MB | Cả hai tệp mới được nhận ngay; bản tạm của tệp đã gỡ và của bản soạn đã đóng không còn | R-19, R-20 |
| AC-107 | Client bỏ qua trình duyệt gửi thẳng tệp 30 MB tới server | Server từ chối giữa chừng rồi kiểm nơi lưu bản tạm | 0 byte của tệp còn lại | R-19 |
| AC-108 | Alias mở 3 bản soạn cùng lúc, mỗi bản một tệp khác nhau | Gửi từng bản | Cả 3 thư được gửi, mỗi thư mang đúng tệp của bản soạn đó | R-19, F-03 |
| AC-109 | Link tải được tạo lúc t | Dùng link lúc t + 4 phút 59 giây; dùng lại lúc t + 5 phút 0 giây | Lần đầu tải được; lần sau bị từ chối | R-20, N-04 |
| AC-110 | Tệp tải lên lúc t; lần gửi lỗi lúc t + 50 phút; tệp khác tải lên lúc t, lần dùng cuối lúc t + 10 phút | Bấm Retry lúc t + 1 giờ 40 phút; kiểm bản tạm của tệp thứ hai lúc t + 1 giờ 11 phút | Retry gửi thư mà không tải lại đính kèm; bản tạm của tệp thứ hai không còn | R-20, N-05, F-03 |
| AC-111 | Thư có phần văn bản thuần rỗng và phần HTML; thư khác có phần văn bản thuần chỉ gồm dấu cách, tab và xuống dòng cùng phần HTML | Mở từng thư | Cả hai hiện bản HTML đã làm sạch | R-21 |
| AC-112 | Alias có 5 thư khớp "baocao": 1 ở Inbox, 1 ở Sent, 1 ở Imported, 1 ở Spam, 1 ở Trash | Tìm "baocao" | Đúng 3 kết quả từ Inbox, Sent và Imported; không kết quả nào từ Spam hay Trash | R-25, F-08 |
| AC-113 | Hộp thư nhân viên có 100 thư | Admin chạy thử | Kết quả chỉ hiện số thư theo view đích (Inbox, Sent, Imported); không hiện tiêu đề, người gửi hay nội dung thư nào | R-26, F-04, P-08 |
| AC-114 | Hộp thư cũ của lan@ nhận 4 thư qua địa chỉ khác lan.old@; alias B cùng hub | Admin chép vào alias lan@ rồi lan@ và B mở Inbox | lan@ thấy 4 thư; B không thấy thư nào trong 4 thư | R-26, R-01 |
| AC-115 | Hộp thư nhân viên có 2 draft, 4 thư đã lưu trữ và 3 thư ở Inbox gắn label riêng "KH" | Admin chạy thật | 2 draft không được chép và ImportRun báo 2 draft; 4 thư đã lưu trữ ở Imported; 3 thư ở Inbox, không có label "KH" | R-26, X-09, F-04 |
| AC-116 | Alias B cùng hub đã có thư Message-ID <m1>; hộp thư nguồn của A có thư <m1> và 2 thư không có Message-ID | Chép vào A; rồi chạy lại | Thư <m1> được chép cho A; 2 thư không có Message-ID được chép một lần và ImportRun ghi chúng; lần chạy lại chép 0 thư | R-27, F-04 |
| AC-117 | Alias lan@company-domain gửi thư tới minh@company-domain ở staging | Quét toàn bộ log sau lượt chạy | Không dòng log nào chứa "lan@company-domain" hay "minh@company-domain"; địa chỉ chỉ xuất hiện dạng che như "l***@company-domain" | R-29 |
| AC-118 | Staging có hub 30 alias, mỗi alias 200 hội thoại, nội dung thư 102 400 byte không kể đính kèm | Đo 500 lần từ lúc bấm tới khi danh sách Inbox hiện trên trình duyệt và 500 lần tới khi một thư hiện | p95 mở Inbox ≤ 1,5 s và p95 mở thư ≤ 1 s | R-30, N-01, N-02 |

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Thời gian tải | p95 mở danh sách Inbox, đo ở staging với hub có 30 alias | ≤ 1,5 s | BRIEF-1/G-05, SRC-4#L20 |
| N-02 | Thời gian tải | p95 mở một email, đo ở staging với hub có 30 alias | ≤ 1 s | BRIEF-1/G-05, SRC-4#L20 |
| N-03 | Kích thước đính kèm | tổng đính kèm mỗi thư | ≤ 26 214 400 byte | SRC-1#L139, SRC-7#L35 |
| N-04 | Tệp tạm | thời gian sống của link tải | ≤ 5 phút | SRC-1#L268 |
| N-05 | Tệp tạm | thời gian tối đa trước khi bản tạm bị xóa | ≤ 1 giờ | SRC-1#L268 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |
| ASM-01 | App đang chạy dùng label chung của Gmail (UNREAD, SPAM, TRASH) cho trạng thái thư, không lưu trạng thái riêng theo alias (lambda/gmail.js:356 của repo cũ), vì vậy R-31 khởi tạo trạng thái theo alias từ label hiện có và không có dữ liệu mail nào khác phải chuyển | Dev, trong spike, trước khi viết DSN |
| ASM-02 | Gmail chấp nhận gửi một thư có tệp đính kèm 26 214 400 byte qua cách gửi dạng upload (giới hạn khoảng 35 MB sau mã hóa, SRC-1#L396) | Dev, trong spike, gửi thật một thư như vậy trước khi viết DSN |

## 11. Out of scope

- Lời mời họp trong mail và lịch: SPEC của module Calendar & Meet (BRIEF-1/C-27).
- Mở file Google Drive, Docs, Sheets từ link trong mail ngoài trình xem của app: SPEC của module Drive và Google SSO (BRIEF-1/C-48, BRIEF-1/C-71).
- Bộ lọc spam riêng của app (BRIEF-1/NG-03).

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-10-27 | Claude | Outline đầu tiên từ BRIEF-1 và SRC-1 |
| 0.1.0 | 2026-10-27 | HoaNguyen | Approved as an outline (scope baseline) |
| 0.2.0 | 2026-10-27 | Claude | Detail: lưới trạng thái đầy đủ, 5 bảng quyết định, 85 acceptance criteria; câu trả lời của owner trong SRC-7; xử lý review specs/review/SPEC-3-0.2.0.md (thêm trạng thái imported, R-31, R-32, flow F-05 tới F-11, các câu hỏi mở cho owner) |
