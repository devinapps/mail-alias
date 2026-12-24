---
id: SPEC-3
title: Mail
version: 1.1.0
status: approved
owner: HoaNguyen
flow: project
depth: full
risk: high
review: specs/review/SPEC-3-1.1.0-claude.md
parent: [BRIEF-1@1.1.0]
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-24
approved_hash: sha256:18e73898ddb594172b9ed6a5
---

# SPEC-3: Mail

<!-- Skyline SPEC (project flow, full): outline plus acceptance criteria, decision tables, the full state grid and boundaries. One row, one fact. Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). Each unknown becomes a CLARIFY marker; never guess. -->

## 1. Scope

Hiện thực BRIEF-1/C-12, BRIEF-1/C-13, BRIEF-1/C-14, BRIEF-1/C-15 (kể cả chữ ký theo alias của R-33 tới R-37, SRC-144#L45, SRC-144#L48), BRIEF-1/C-16, BRIEF-1/C-17, BRIEF-1/C-18, BRIEF-1/C-19, BRIEF-1/C-20, BRIEF-1/C-21, BRIEF-1/C-22, BRIEF-1/C-86, và phần mail của BRIEF-1/C-88. BRIEF-1/C-87 không thuộc phạm vi SPEC-3: đường duy nhất để admin vào hộp thư alias là mật khẩu tạm, đã được SPEC-1/R-14 và SPEC-1/R-15 phủ (SRC-10#L41, SRC-10#L53).

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | Thư của alias | Thư có địa chỉ alias trong To, Cc hoặc Delivered-To, thư hub đã gửi (label SENT) với alias là From, hoặc thư có bản ghi sở hữu cho alias (Bcc từ alias cùng hub, R-12; ImportRun, R-26) | SRC-1#L261, SRC-10#L33, SRC-10#L53 |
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
| DF-04 | AliasMessageState.entered_view_at | thời điểm | có | thời điểm thư vào view hiện tại của alias, dùng cho 30 ngày của R-17 và R-18; thư ở view imported không có cửa sổ 30 ngày (R-26, R-31) | SRC-1#L394, SRC-10#L53, SRC-12#L35, SRC-12#L43 |
| DF-05 | StagedFile | tệp tạm thuộc một alias | có | R-20 | SRC-1#L268 |
| DF-06 | UnsentUploads.total_size | byte theo alias | có | tối đa 52 428 800 byte (R-19) | SRC-1#L139, SRC-7#L35 |
| DF-07 | ImportRun | nguồn, alias đích, số đếm theo thư mục, lỗi theo thư, thời điểm cutover | có | R-27, R-32 | SRC-1#L338, SRC-1#L146 |
| DF-08 | Tham chiếu đính kèm | tham chiếu ổn định tới một đính kèm của một thư | có | tải được cùng một tệp qua mọi lần mở thư | SRC-1#L397 |
| DF-09 | Bản ghi sở hữu | alias, thư, nguồn (gửi cùng hub \| ImportRun) | có khi thư thuộc alias không qua header | R-01, R-12, R-26 | SRC-10#L33, SRC-10#L53, SRC-1#L144 |
| DF-10 | Chữ ký | alias (tối đa một), nội dung HTML đã lọc, logo (PNG hoặc JPG), cờ tự chèn (bật \| tắt) | không | R-33, R-34, R-35, R-36 | SRC-144#L21, SRC-144#L24, SRC-144#L26, SRC-144#L27, SRC-144#L31 |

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
| X-04 | S-02 | alias chọn Not spam | | S-01 | R-18 |
| X-05 | S-02 | alias xóa | | S-03 | R-18, R-17 |
| X-06 | S-03 | hết 30 ngày ở Trash của alias | | S-04 | R-17 |
| X-07 | S-02 | hết 30 ngày ở Spam của alias | | S-04 | R-18 |
| X-09 | S-01 | việc chép xếp thư spam hoặc thùng rác cũ vào Imported | | S-05 | R-26 |
| X-10 | S-05 | alias chuyển thư về Inbox | | S-01 | R-26 |

Lưới đầy đủ (ô "refused" không đổi trạng thái và không đổi gì):

Trạng thái spam chỉ được xác định lúc thư tới (R-06); Google gắn SPAM sau khi thư đã ở một view của alias thì app gỡ label SPAM đó để Gmail không tự xóa thư, không có chuyển trạng thái nào (SRC-10#L38, SRC-10#L53, SRC-11#L32, SRC-11#L42).

| Trạng thái \ Event | alias xóa | alias khôi phục hoặc Undo | Google gắn SPAM sau khi thư đã tới | alias chọn Not spam | hết 30 ngày | việc chép xếp vào Imported | alias chuyển về Inbox |
| --- | --- | --- | --- | --- | --- | --- | --- |
| active | X-01 | refused (AC-31) | gỡ label SPAM, vẫn active (AC-122) | refused (AC-31) | refused | X-09 | refused |
| spam | X-05 | refused (AC-31) | gỡ label SPAM, vẫn spam | X-04 | X-07 | refused | refused |
| trash | refused, không có xóa vĩnh viễn (AC-62) | X-02 hoặc X-08 | gỡ label SPAM, vẫn trash (AC-122) | refused (AC-31) | X-06 | refused | refused |
| imported | refused (AC-66) | refused (AC-85) | gỡ label SPAM, vẫn imported | refused (AC-85) | refused, Imported không bị dọn (AC-54) | refused | X-10 |
| purged | refused, id trả "not found" (AC-32) | refused, id trả "not found" (AC-32) | gỡ label SPAM | refused, id trả "not found" (AC-32) | refused | refused | refused, id trả "not found" (AC-32) |

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Một thư thuộc alias chỉ khi địa chỉ alias có trong To, Cc hoặc Delivered-To, hoặc hub đã gửi nó (label SENT) với alias là From; From của thư đến không bao giờ được tin (bảng quyết định R-01); ngoại lệ duy nhất là thư có bản ghi sở hữu (DF-09) cho alias đó: do ImportRun của chính alias đó chép vào (R-26), hoặc do alias cùng hub gửi với alias đó trong To, Cc hoặc Bcc (R-12) | SRC-1#L261, SRC-1#L144, SRC-10#L33, SRC-10#L53 |
| R-02 | So khớp địa chỉ bằng cách tách mọi bản của mỗi header thành từng địa chỉ và so không phân biệt chữ hoa (A@x và a@x là một), không bao giờ tìm chuỗi con hay pattern trên header thô | SRC-1#L262 |
| R-03 | Mọi truy vấn hộp thư được dựng ở server từ địa chỉ của alias đang đăng nhập và một trong năm view cố định, không bao giờ từ label, thư mục hay địa chỉ do trình duyệt gửi; trên API, mọi giá trị view ngoài năm view (kể cả tên label Gmail) bị từ chối; trên địa chỉ trang, tên view lạ trở về Inbox; mọi truy vấn hộp thư và mọi kiểm quyền sở hữu (mở, tìm, tải, đánh dấu) thất bại trước khi gọi Google khi địa chỉ alias thiếu, rỗng hoặc chỉ có ký tự trắng (bảng quyết định R-03) | SRC-1#L263, SRC-1#L392 |
| R-04 | Mọi thao tác nhận id thư hoặc hội thoại (mở, đánh dấu đọc hoặc chưa đọc, Not spam, xóa, khôi phục, tải đính kèm, trả lời, chuyển tiếp) chỉ tác động lên thư của alias; id không tồn tại, sai định dạng hay của alias cùng hub nhận cùng một phản hồi 404 "not found", cùng nội dung | SRC-1#L264, SRC-1#L318, SRC-1#L398 |
| R-05 | Mỗi dòng danh sách và mỗi màn hình hội thoại chỉ dựng từ thư của alias: snippet, người gửi, người nhận, trạng thái chưa đọc và số thư bỏ qua thư của alias cùng hub; hội thoại không có thư nào của alias không được hiện; một hội thoại hiện trong mọi view có ít nhất một thư của alias ở view đó, số thư trên dòng chỉ đếm thư của alias ở view đó, và xóa luôn áp dụng cho cả hội thoại, không cho từng thư; xóa và Not spam trên hội thoại có thư ở nhiều trạng thái (imported, active, spam) chỉ áp vào các thư của alias trong hội thoại đang hiện ở view hiện tại, thư ở view khác giữ nguyên; xóa hội thoại ở Inbox chỉ xóa thư alias nhận, thư alias đã gửi giữ ở Sent, và xóa ở Sent thì chỉ xóa thư alias đã gửi, thư alias nhận giữ ở Inbox | SRC-1#L265, SRC-8#L48, SRC-8#L80, SRC-10#L34, SRC-10#L53, SRC-11#L34, SRC-11#L42 |
| R-06 | Trạng thái đã đọc, spam, xóa và khôi phục được giữ riêng theo alias, vì vậy khi một thư thuộc nhiều alias cùng hub, thao tác của alias này chỉ đổi góc nhìn của alias đó; label UNREAD, SPAM và TRASH của Gmail là của cả hộp thư hub, không phải nguồn của trạng thái theo alias; trạng thái ban đầu của thư mới với mỗi alias: chưa đọc với alias nhận, đã đọc với alias tự gửi, spam khi Google gắn SPAM lúc thư tới, còn lại active; trạng thái spam chỉ xác định lúc thư tới: Google gắn SPAM sau khi thư đã ở một view của alias thì app gỡ label SPAM đó khỏi thư để Gmail không tự xóa thư, và view hiện tại của mọi alias sở hữu không đổi | SRC-1#L266, SRC-1#L391, SRC-8#L49, SRC-8#L80, SRC-10#L38, SRC-10#L53, SRC-11#L32, SRC-11#L42 |
| R-07 | Inbox liệt kê hội thoại mới nhất trước, mỗi trang 20 với nút Load more, và mọi trang trừ trang cuối có đúng 20 hội thoại của alias dù hub có thư của alias cùng hub xen kẽ; mỗi dòng hiện tối đa ba tên người gửi (rồi "+N"), tiêu đề, snippet, thời gian đã qua, số thư và dấu chưa đọc khi hội thoại có thư chưa đọc của alias; thư không quá 24 giờ hiện thời gian đã qua dạng "5 phút trước", thư quá 24 giờ hiện ngày, theo múi giờ công ty; thứ tự và thời gian dựa trên thời điểm hub nhận hoặc gửi thư, không theo header Date do người gửi viết; thư alias trả lời trong hội thoại đẩy hội thoại lên đầu Inbox; Load more tiếp ngay sau hội thoại cuối đã hiện, không trùng, không sót; ba tên người gửi đếm mỗi người một lần, kể cả chính alias (hiện là "tôi"); thời gian đã qua làm tròn xuống: dưới 1 phút hiện "vừa xong", dưới 60 phút hiện "N phút trước", còn lại hiện "N giờ trước"; ngày hiện dạng dd/mm, thêm năm (dd/mm/yyyy) khi khác năm hiện tại | SRC-1#L125, SRC-7#L33, SRC-7#L45, SRC-8#L50, SRC-8#L51, SRC-8#L80 |
| R-08 | Sent liệt kê hội thoại có thư alias đã gửi, mới nhất trước, mỗi trang 20, mỗi dòng hiện "To: <người nhận>" (ba người đầu, rồi "+N"), tiêu đề, snippet, thời gian theo cách của R-07 và số thư, không bao giờ có dấu chưa đọc; thư đến giả From là alias không bao giờ vào Sent; "To:" chỉ đếm người nhận To, không đếm Cc và Bcc | SRC-1#L126, SRC-1#L261, SRC-8#L52, SRC-8#L80 |
| R-09 | Hội thoại mở ra hiện thư của alias từ cũ tới mới, thư mới nhất mở rộng (người gửi, From, To, Cc, ngày, nội dung, đính kèm), thư cũ hơn thu gọn còn người gửi, thời gian, snippet và mở được khi bấm; thư alias gửi gắn nhãn "Sent"; link của một thư mở hội thoại với chính thư đó mở rộng; link tới thư không thuộc alias, không tồn tại hay sai định dạng đều hiện cùng câu "This message is not available."; lỗi tải hiện nút "Try again" | SRC-1#L127, SRC-1#L264 |
| R-10 | Alias soạn thư mới với một hoặc nhiều người nhận To, tiêu đề, nội dung văn bản và đính kèm, gửi bằng nút hoặc Ctrl/Cmd+Enter; thư không có người nhận To nào hoặc có người nhận sai định dạng bị chặn và ô đó được tô báo lỗi; mỗi thao tác gửi giao đúng một thư, kể cả khi bấm Send hai lần liên tiếp và khi Retry sau một lần gửi lỗi mà Google đã nhận thư; gửi thành công hiện "Message sent" và thư xuất hiện trong Sent; thư có tiêu đề rỗng hoặc nội dung rỗng vẫn được gửi; app không đặt giới hạn số người nhận ngoài giới hạn của Google; trước mỗi lần thử gửi lại, app tìm Message-ID của thư trong Sent của hub, đã có thì không gửi lại và coi lần gửi là thành công | SRC-1#L128, SRC-1#L138, SRC-8#L53, SRC-8#L80, SRC-10#L36, SRC-10#L53 |
| R-11 | Mọi thư gửi qua hub của alias với tên hiển thị và địa chỉ alias ở From và địa chỉ alias ở Reply-To, địa chỉ hub không có trong From hay Reply-To; tên hiển thị tiếng Việt tới nguyên vẹn; alias chưa đăng ký send-as trên hub thì không gửi được và thấy lỗi, không thư nào rời hub dưới địa chỉ hub | SRC-1#L129, SRC-1#L393 |
| R-12 | Soạn, trả lời và chuyển tiếp có ô Cc và Bcc; người nhận Cc được liệt kê trong thư nhận được; mỗi người nhận Bcc nhận được thư, kể cả khi đó là alias cùng hub (thư vào Inbox của alias đó); không người nhận nào khác, kể cả alias cùng hub, thấy được địa chỉ Bcc nào; lúc gửi, app ghi bản ghi sở hữu (DF-09) cho mọi alias cùng hub có trong To, Cc hoặc Bcc | SRC-1#L130, SRC-10#L33, SRC-10#L53 |
| R-13 | Trả lời đi vào hội thoại gốc với tiêu đề "Re: <tiêu đề>", không thêm khi tiêu đề đã có tiền tố trả lời, và header In-Reply-To, References mang chuỗi trước đó; người nhận của trả lời theo bảng quyết định R-13, không bao giờ là chính alias; tiền tố trả lời "đã có" là "Re:" so không phân biệt chữ hoa, có hoặc không có dấu cách; "Aw:", "TL:" không tính là tiền tố trả lời; chuyển tiếp không thêm "Fwd:" khi tiêu đề đã bắt đầu bằng "Fwd:"; Reply all dùng Reply-To thay người gửi như Reply; khi người nhận của trả lời rỗng thì ô To để trống cho alias tự điền | SRC-1#L131, SRC-1#L132, SRC-8#L54, SRC-8#L80 |
| R-14 | Reply all gửi tới người gửi và mọi người nhận To, Cc của thư được trả lời, trừ chính alias, mỗi địa chỉ một lần, so địa chỉ theo R-02 | SRC-1#L133, SRC-1#L262 |
| R-15 | Chuyển tiếp gửi tới người nhận mới với tiêu đề "Fwd: <tiêu đề>", phần tóm tắt header và nội dung gốc trích bên dưới, kèm đính kèm gốc đúng tên gốc mà không phải tải lên lại; alias bỏ được đính kèm gốc trước khi gửi; tổng đính kèm gốc và mới chịu giới hạn 25 MB của R-19 | SRC-1#L134 |
| R-16 | Mở hội thoại thì đánh dấu đã đọc các thư chưa đọc của alias trong đó, từ mọi danh sách hay link; alias đánh dấu chưa đọc lại được và trạng thái giữ sau khi tải lại trang; đánh dấu đã đọc lỗi thì hội thoại vẫn chưa đọc và lần mở sau thử lại | SRC-1#L135 |
| R-17 | Xóa hội thoại chỉ chuyển thư của alias vào Trash và hiện Undo ngay trong 10 giây; view Trash có Restore đưa thư về view gốc trong 30 ngày; Trash không có thao tác xóa vĩnh viễn; thư của alias cùng hub trong cùng hội thoại vẫn ở view của alias đó; với thư nhiều alias cùng hub sở hữu, app tự đếm 30 ngày theo từng alias kể từ lúc thư vào Trash hoặc Spam của alias đó (DF-04); app chỉ gắn label TRASH chung của Gmail khi mọi alias sở hữu thư đã xóa, và gỡ label TRASH ngay khi ít nhất một alias sở hữu Restore hay Undo (SRC-10#L37, SRC-10#L53); bảng quyết định R-17; Not spam của bất kỳ alias nào gỡ label SPAM chung để Gmail không dọn thư khỏi Inbox của alias đó, còn Spam của alias khác lấy từ trạng thái riêng trong app; Undo còn dùng được ở đúng giây thứ 10 và mất khi tải lại trang hay rời màn hình; thư mới tới một hội thoại alias đã xóa vào Inbox của alias; alias xóa thư từ Spam (X-05) thì app gỡ label SPAM chung khỏi thư khi thư sang Trash, rồi áp bảng quyết định R-17 cho label TRASH như mọi thư khác (SRC-12#L36, SRC-12#L43) | SRC-1#L136, SRC-1#L394, SRC-7#L32, SRC-7#L34, SRC-7#L45, SRC-8#L55, SRC-8#L56, SRC-8#L80, SRC-10#L37, SRC-10#L53, SRC-12#L36, SRC-12#L43 |
| R-18 | View Spam hiện thư của alias mà Google xếp vào spam, không hiện chúng trong Inbox, với cùng thao tác đọc, trả lời, xóa như Inbox; Not spam chuyển hội thoại về Inbox; view Spam hiện thông báo spam tự xóa sau 30 ngày; thư ở Spam của alias quá 30 ngày rời view của alias đó (cách đếm theo marker của R-17) | SRC-1#L137, SRC-1#L394 |
| R-19 | Đính kèm: chọn nhiều tệp khi soạn, trả lời, chuyển tiếp, mỗi tệp hiện tên, kích thước, tiến độ và nút gỡ; gửi khi còn tệp đang tải hoặc lỗi bị chặn với "Attachments are still uploading."; tải 25 MB bị ngắt thì tiếp tục được mà không bắt đầu lại; gửi lỗi thì Retry không phải tải lại; giới hạn theo bảng quyết định R-19, kiểm ở trình duyệt trước khi tải và ở server khi nhận byte, kể cả khi client bỏ qua trình duyệt và khi hai tệp tải song song; 1 MB là 1 048 576 byte, vì vậy 25 MB là 26 214 400 byte và 50 MB là 52 428 800 byte; đính kèm gốc khi chuyển tiếp không tính vào 50 MB tệp chưa gửi; gỡ tệp hay đóng bản soạn trả lại hạn mức ngay và xóa bản tạm; phần tệp server đã nhận khi từ chối giữa chừng bị xóa ngay; alias được mở nhiều bản soạn cùng lúc | SRC-1#L138, SRC-1#L139, SRC-7#L35, SRC-7#L45, SRC-8#L57, SRC-8#L80 |
| R-20 | Mọi đính kèm của thư được liệt kê với tên, kích thước và kiểu dù nằm ở đâu trong cấu trúc thư, tải về đúng tên gốc và đúng từng byte qua mọi lần mở thư; tệp tải lên và tải về chỉ alias tạo ra liệt kê, đọc, tải tiếp hay đính kèm được (alias khác nhận 404 "not found"); link tải không sống quá 5 phút; tệp luôn được giao dạng tải về và không bao giờ hiển thị trong trình duyệt; bản tạm bị xóa ngay sau khi gửi thành công và trong mọi trường hợp không quá 1 giờ, kể cả khi không ai dùng app; link tải sống đúng 5 phút: còn dùng được tới 4 phút 59 giây, hết hạn ở 5 phút 0 giây; 1 giờ của bản tạm tính từ lần dùng cuối; Retry trong vòng 59 phút sau lần gửi lỗi không phải tải lại, 59 phút tính từ lần dùng cuối của bản tạm, để không bản tạm nào sống quá 1 giờ (N-05 giữ nguyên) | SRC-1#L140, SRC-1#L268, SRC-1#L315, SRC-1#L397, SRC-8#L58, SRC-8#L80, SRC-21#L19, SRC-21#L24 |
| R-21 | Nội dung thư chọn theo bảng quyết định R-21: bản HTML đã làm sạch (R-22) nếu thư có phần HTML không phải đính kèm (ở bất kỳ đâu trong cấu trúc thư) (SRC-142#L20, SRC-142#L25); thư có nhiều phần HTML thì dùng phần đầu tiên còn chữ sau khi làm sạch, không phần nào còn chữ thì vẫn dùng phần HTML đầu tiên dù trắng (SRC-143#L18, SRC-143#L22, SRC-143#L25); không có HTML thì phần văn bản thuần đầu tiên không phải đính kèm có chữ, phần văn bản thuần rỗng hoặc chỉ có ký tự trắng tính là không có (SRC-8#L59, SRC-143#L24, SRC-143#L25); không có nữa thì snippet của Google; không bao giờ hiện nội dung đính kèm hay mã HTML thô làm nội dung (SRC-1#L141, phần thứ tự của dòng này được SRC-142#L25 thay); không có nút chuyển sang bản văn bản thuần (SRC-142#L22) | SRC-1#L141, SRC-8#L59, SRC-8#L80, SRC-142#L20, SRC-142#L22, SRC-142#L25, SRC-143#L18, SRC-143#L22, SRC-143#L24, SRC-143#L25 |
| R-22 | HTML chỉ hiển thị qua danh sách cho phép phần tử vô hại (đoạn, tiêu đề, danh sách, bảng, nhấn mạnh, link); script, style, frame, object, form, SVG và ảnh từ xa bị gỡ, ở chỗ ảnh từ xa hiện chữ alt của ảnh nếu người gửi có đặt (SRC-143#L20); không thuộc tính event, style, class hay id nào còn; link chỉ giữ http, https hoặc mailto và mở tab mới mà trang đích không truy cập ngược được trang app; mọi giá trị người gửi kiểm soát ngoài nội dung (tên, địa chỉ, tiêu đề, snippet, tên tệp) và giá trị đưa vào soạn thư từ link luôn hiện dạng văn bản thuần | SRC-1#L269, SRC-1#L270, SRC-143#L20 |
| R-23 | HTML giữ xuống dòng (phần tử khối bắt đầu dòng mới) và nhấn mạnh (đậm, nghiêng, gạch chân, gạch ngang, kể cả khi viết bằng inline style), xuống dòng trong mã HTML không thành dòng trống; địa chỉ http và https trong thư văn bản thuần thành link bấm được, bỏ dấu câu, dấu nháy và dấu ngoặc bao ở cuối, không mất ký tự nào của nội dung; link tới file Google Drive, Docs hoặc Sheets (chỉ trên google.com và subdomain của nó) mở trong trình xem Drive của app, trong thư văn bản thuần và HTML như nhau | SRC-1#L142, SRC-1#L143 |
| R-24 | Từ chối gửi khi người nhận, tiêu đề hoặc tham chiếu trả lời chứa ký tự điều khiển (T-08; tab được phép); mọi thư gửi đi đúng định dạng: nội dung được transfer-encode, header gấp dòng dưới 998 ký tự, tên tệp đính kèm bỏ ký tự điều khiển và đường dẫn thư mục (tên chứa CR LF tới trên một dòng), kiểu tệp giới hạn ở giá trị đã biết với kiểu chung dự phòng | SRC-1#L267, SRC-1#L399 |
| R-25 | Alias tìm thư của mình theo người gửi, người nhận, tiêu đề và từ trong thư; kết quả là từng thư, chỉ gồm thư qua được R-01 dù người dùng gõ gì (kể cả chuỗi rỗng, dấu ngoặc, toán tử tìm kiếm Gmail nêu alias cùng hub hay label); mỗi kết quả mở trong màn hình hội thoại; kết quả xếp mới nhất trước, mỗi trang 20, và mọi trang trừ trang cuối có đúng 20 thư của alias; tìm kiếm chỉ trong Inbox, Sent và Imported, không trong Spam và Trash | SRC-1#L147, SRC-7#L36, SRC-7#L45, SRC-8#L60, SRC-8#L80 |
| R-26 | Admin chép toàn bộ mail của một hộp thư nhân viên vào hub của alias trước khi địa chỉ đó thành alias, bắt đầu bằng chạy thử không đổi gì; thư nhận vào Inbox, thư gửi vào Sent, spam và thùng rác cũ vào view Imported riêng (không bao giờ vào Spam hay Trash, và không bị dọn sau 30 ngày); giữ ngày gốc, trạng thái đã đọc và trạng thái gắn sao của từng thư nguồn, không gắn sao thêm; thư hộp thư cũ nhận qua địa chỉ khác của nó vẫn hiện cho alias; trong view Imported alias đọc, trả lời, chuyển tiếp và chuyển thư về Inbox được, xóa bị từ chối; kết quả chạy thử cho admin chỉ hiện số thư theo view đích, không hiện tiêu đề, người gửi hay nội dung từng thư; thư hộp thư cũ nhận qua địa chỉ khác được gắn với alias bằng bản ghi sở hữu của ImportRun (ngoại lệ của R-01 chỉ cho alias đích, không cho alias cùng hub); draft của hộp thư cũ không được chép mà được đếm riêng và báo trong ImportRun; thư đã lưu trữ (không ở Inbox) vào Imported; label riêng bị bỏ qua; app gỡ label SPAM và TRASH khỏi thư khi nhập, và thư nhập vào không có cửa sổ 30 ngày (SRC-1#L394, SRC-12#L35, SRC-12#L43) | SRC-1#L144, SRC-1#L145, SRC-1#L394, SRC-1#L400, SRC-7#L37, SRC-7#L45, SRC-8#L61, SRC-8#L62, SRC-8#L63, SRC-8#L80, SRC-12#L35, SRC-12#L43 |
| R-27 | Việc chép mail chạy lại được và không trùng (kiểm Message-ID trước khi chép), ghi lỗi từng thư mà không dừng, lùi lại khi Google giới hạn tần suất, và chứng minh đủ: số đếm của nguồn theo từng thư mục (Inbox, Sent, Spam, Trash, Drafts và thư đã lưu trữ) bằng tổng của một lượt chạy gồm đã chép, bỏ qua (thư đã thuộc alias đích từ trước, kể cả do lượt trước chép), lỗi và draft (draft không chép, R-26) (SRC-65#L29, SRC-65#L31); kiểm trùng Message-ID chỉ trong thư đã thuộc alias đích (R-01 hoặc ImportRun của nó), không trong toàn hub; thư không có Message-ID được chép rồi ghi vào ImportRun để lần chạy lại không chép nữa; khi chép hộp thư nhân viên để địa chỉ thành alias, việc chép này là phần chép mail của job chuyển đổi SPEC-2/R-18, và mọi bước chuyển địa chỉ (đổi tên tài khoản cũ, chờ, thêm alias, chép bù, thư thử, giới hạn thời gian, chạy tiếp, xóa tài khoản cũ) theo SPEC-2/R-18, không có đường chuyển địa chỉ riêng (SRC-67#L17, SRC-67#L20) | SRC-1#L124, SRC-1#L146, SRC-1#L338, SRC-1#L401, SRC-8#L64, SRC-8#L80, SRC-10#L39, SRC-10#L53, SRC-65#L29, SRC-65#L31, SRC-67#L17, SRC-67#L20 |
| R-28 | Alias chỉ được giao cho người dùng khi domain chỉ chuyển mail đến về máy chủ mail của Google (mọi bản ghi MX là của Google), có đúng một bản ghi v=spf1 ở apex (0 hay từ 2 bản ghi đều không đạt), và mọi máy chủ MX nhận alias làm người nhận; đây là điều kiện thêm trước khi alias ready (SPEC-2/R-07) | SRC-1#L359 |
| R-29 | Admin của app không dùng được chức năng mail nào (SPEC-1/R-16) và nhận thông báo admin không có hộp thư; log không bao giờ chứa nội dung mail, tệp hay thông tin đăng nhập; tiêu đề, nội dung và tên tệp không bao giờ được ghi vào log; địa chỉ người gửi, người nhận chỉ được ghi dạng che (ví dụ l***@company-domain) | SRC-1#L258, SRC-1#L326, SRC-8#L65, SRC-8#L80 |
| R-30 | Danh sách Inbox và nội dung một thư tải trong thời gian của N-01 và N-02; mốc p95 ≤ 1,5 s của N-01 chặt hơn mốc 3 giây cho trang đầu Inbox của SRC-1#L125 và do owner chốt, vì vậy N-01 là mốc kiểm; thời gian đo từ lúc người dùng bấm tới khi danh sách hoặc thư hiện trên trình duyệt, với dữ liệu staging 200 hội thoại mỗi alias và thư cỡ tới 100 KB không kể đính kèm | BRIEF-1/C-86, BRIEF-1/G-05, SRC-4#L20, SRC-4#L21, SRC-1#L125, SRC-8#L66, SRC-8#L80 |
| R-31 | Khi chuyển từ app đang chạy sang app mới, trạng thái theo alias (R-06) của thư đã có được khởi tạo từ label chung hiện có của Gmail: UNREAD thành chưa đọc, với mọi alias sở hữu thư; không có dữ liệu mail nào khác phải chuyển (ASM-01); thư cũ đang gắn SPAM hoặc TRASH luôn vào view imported của mọi alias sở hữu, không bao giờ vào Spam hay Trash, app gỡ label SPAM và TRASH khỏi thư khi chuyển, và thư này không có cửa sổ 30 ngày (SRC-1#L394, SRC-12#L35, SRC-12#L43) | BRIEF-1/C-88, SRC-4#L24, SRC-1#L394, SRC-10#L53, SRC-12#L35, SRC-12#L43 |
| R-32 | Khi alias trở lại hộp thư thật, app chép thư alias sở hữu (kể cả thư Imported từ trước cutover, T-07), chỉ thư qua được R-01 với alias đó, không thư nào của alias cùng hub; khi tài khoản cũ còn (tên .old đặt lúc chuyển thành alias), thứ tự là: trong lúc alias còn trên hub, chép thư vào tài khoản cũ; gỡ alias khỏi hub; đổi tên tài khoản cũ về địa chỉ; chép bù thư hub nhận cho alias trong lúc chuyển (SRC-65#L17, SRC-65#L19, SRC-65#L33, SRC-65#L35); khi tài khoản cũ đã xóa, tài khoản mới mang mật khẩu ngẫu nhiên, buộc đổi ở lần đăng nhập đầu (SRC-70#L17, SRC-70#L20), và thứ tự là: gỡ alias khỏi hub; tạo tài khoản mới mang địa chỉ; chép toàn bộ thư vào tài khoản mới (SRC-66#L21, SRC-66#L23); bản chép gồm mọi thư alias sở hữu ở Inbox, Sent, Imported, Spam và Trash, giữ trạng thái gắn sao theo label sao của thư trên hub, nên sao do alias khác cùng hub gắn cũng đi theo (SRC-65#L21, SRC-65#L23); view và trạng thái đã đọc của mỗi thư ở hộp thư thật theo trạng thái riêng của alias mà app lưu (R-06), không theo label UNREAD, SPAM, TRASH chung của Gmail, vì vậy thư alias đã xóa vào Trash dù alias cùng hub chưa xóa; thư ở view Imported của alias vào hộp thư thật với nhãn "Imported" (SRC-13#L37, SRC-13#L46); thư trùng Message-ID với thư đã có ở hộp thư thật không chép lại, nhưng nhãn và trạng thái của bản đã có được sửa theo app: đã đọc, Trash, Spam, nhãn Imported, và sao theo label sao của thư trên hub (SRC-66#L17, SRC-66#L19, SRC-65#L23); đây là đường duy nhất đưa alias trở lại hộp thư thật (SRC-68#L17, SRC-68#L19); thư alias đã xóa hẳn (purged) mà bản gốc còn ở tài khoản cũ thì bản gốc được chuyển vào Trash (SRC-69#L25, SRC-69#L27); file và lịch cũng được chép về nhưng sau MVP, MVP chỉ chép mail (SRC-69#L21, SRC-69#L23); thư gửi tới trong vài phút giữa lúc gỡ alias và lúc tài khoản thật nhận địa chỉ có thể bị trả lại cho người gửi, vì vậy vận hành làm việc này ngoài giờ làm việc | SRC-1#L146, SRC-1#L124, SRC-10#L40, SRC-10#L53, SRC-11#L33, SRC-11#L42, SRC-13#L37, SRC-13#L46, SRC-65#L17, SRC-65#L19, SRC-65#L21, SRC-65#L23, SRC-65#L33, SRC-65#L35, SRC-66#L17, SRC-66#L19, SRC-66#L21, SRC-66#L23, SRC-68#L17, SRC-68#L19, SRC-69#L21, SRC-69#L23, SRC-69#L25, SRC-69#L27 |
| R-33 | Mỗi alias có tối đa một chữ ký (DF-10), chỉ chính alias đó xem và sửa ở "Cài đặt → Chữ ký", mở từ mục "Chữ ký" trong menu tài khoản ở thanh phiên; API chữ ký luôn lấy alias từ phiên, không nhận địa chỉ hay id alias từ trình duyệt (như R-03); màn hình Cài đặt và API chữ ký không cho alias xem hay sửa chữ ký của alias khác, kể cả alias cùng hub (chữ ký đã gửi trong thư thì người nhận thấy như mọi nội dung thư); phiên admin không xem và không sửa chữ ký nào (R-29, P-10); chữ ký và logo được lưu trong app (BRIEF-1/K-31) và bị xóa cùng tài khoản alias | BRIEF-1/K-31, SRC-144#L21, SRC-144#L24, SRC-144#L31, SRC-144#L44, SRC-144#L48, SRC-144#L52 |
| R-34 | Chữ ký soạn trong ô soạn có in đậm, in nghiêng, màu chữ, link và chèn ảnh logo, dán được từ Gmail hay Outlook; không có ô nhập HTML thô; lúc lưu và lúc gửi, HTML chỉ giữ phần tử và thuộc tính trong danh sách cho phép của R-22, cộng ba ngoại lệ: màu chữ (giá trị `rgb()`, `#rgb` và tên màu khi dán được đổi sang `#rrggbb`), link `tel:`, và ảnh logo của chính alias; ảnh khác (kể cả logo của alias khác) được thay bằng chữ alt như R-22, script, style ngoài màu, frame, form và thuộc tính event bị gỡ; khi lưu mà bộ lọc đã gỡ bớt nội dung, màn hình báo "Một số định dạng không được hỗ trợ đã bị bỏ."; chữ ký dài tối đa 10 000 ký tự HTML sau khi lọc; chữ ký chỉ gồm ký tự trắng hay phần tử rỗng và không có logo là chữ ký rỗng; nội dung chữ ký và logo không bao giờ được ghi vào log (như R-29) | SRC-144#L25, SRC-144#L31, SRC-144#L45, SRC-144#L48 |
| R-35 | Logo là tệp PNG hoặc JPG tối đa 200 KB (204 800 byte), kiểm ở trình duyệt trước khi tải và ở server khi nhận byte; server xác định kiểu bằng nội dung tệp, tệp có đuôi PNG hay JPG mà nội dung khác bị từ chối; tệp sai kiểu hay quá cỡ hiện "Logo phải là PNG hoặc JPG, tối đa 200 KB."; thư gửi đi nhúng logo thành phần inline có Content-ID và thẻ ảnh trỏ `cid:`, không trỏ địa chỉ ngoài; logo inline tính vào tổng 25 MB mỗi thư của R-19, thư vượt bị chặn với câu báo của R-19 | SRC-144#L26, SRC-144#L31, SRC-144#L45, SRC-144#L48 |
| R-36 | Khi cờ tự chèn bật và chữ ký không rỗng (R-34), bản soạn thư mới, trả lời, Reply all và chuyển tiếp có khối chữ ký dưới thân thư, ở trả lời và chuyển tiếp thì trên phần trích thư gốc; khối chữ ký hiện dạng xem trước, không sửa trực tiếp, có nút "Sửa" mở "Cài đặt → Chữ ký" và nút gỡ chữ ký khỏi riêng bản soạn đó; đã gỡ thì có nút "Chèn chữ ký" để chèn lại; bấm "Sửa" giữ nguyên bản soạn (thân, người nhận, đính kèm đang tải) và khi quay lại khối xem trước hiện chữ ký mới; thư gửi đi dùng chữ ký lúc bấm gửi; trong từng thư chỉ gỡ được chữ ký, mọi lần sửa đều đổi chữ ký chung của alias; thân thư vẫn là văn bản thuần (R-10); thư có chữ ký gửi kèm phần văn bản thuần và phần HTML; phần HTML gồm thân thư và phần trích thư gốc dạng văn bản đã escape nguyên văn (mỗi dòng một dòng, không thẻ nào của người gõ có hiệu lực) và chữ ký; phần văn bản thuần của chữ ký giữ URL của link trong ngoặc sau chữ của link và chữ alt của logo; thư đã gỡ chữ ký giống hệt thư không có chữ ký (chỉ văn bản thuần, không phần inline); cờ tự chèn của alias chưa từng đặt là bật | SRC-144#L27, SRC-144#L28, SRC-144#L31, SRC-144#L38, SRC-144#L41, SRC-144#L42, SRC-144#L45, SRC-144#L48, SRC-144#L56 |
| R-37 | Khi app hiển thị thư có ảnh inline (phần có Content-ID được thẻ ảnh `cid:` của chính thư trỏ tới), ảnh hiện tại chỗ, thuộc tính màu `#rrggbb` được giữ, và phần inline đó không được liệt kê trong danh sách đính kèm của R-20; đây là ngoại lệ của R-22 cho ảnh trong chính thư, ảnh từ xa vẫn bị gỡ | SRC-144#L43, SRC-144#L48 |
| R-38 | Khi tải danh sách hội thoại (cả năm view, trang đầu và Load more; không gồm kết quả tìm của R-25 và màn hình hội thoại của R-09), app hỏi Gmail theo lô tối đa 25 thư; thư bị Gmail từ chối vì giới hạn tần suất, dù là một phần hay toàn bộ, được tự thử lại, mỗi lần chỉ hỏi các thư còn bị từ chối, tối đa 2 lần cho cả lần tải, tổng thời gian chờ trước các lần thử lại (không tính thời gian Gmail trả lời) không quá 3 giây; thử lại đạt thì danh sách hiện đủ như khi không bị từ chối; hết lượt mà vẫn còn thư bị từ chối, hoặc Gmail yêu cầu chờ lâu hơn phần còn lại của 3 giây (khi đó không chờ nữa), thì lần tải trả 503 và màn hình xử lý như mọi lỗi tải: tải đầu hiện lỗi kèm "Try again", không hiện danh sách rỗng hay thiếu, Load more và làm mới giữ các dòng đã hiện theo SPEC-5/R-02 và SPEC-5/R-19; lỗi tạm thời khác của Google, kể cả khi lẫn với thư bị giới hạn tần suất, giữ như F-01 bước 5: báo lỗi ngay, không thử lại; lần tải phải thử lại được phép lâu hơn 1,5 giây nhưng vẫn nằm trong mẫu đo p95 của N-01, mốc N-01 không đổi | SRC-167#L17, SRC-167#L18, SRC-167#L20 |

<!-- decision: R-01 -->
| C: Alias có trong To, Cc hoặc Delivered-To (tách theo R-02) | C: Hub đã gửi thư (label SENT) | C: From là alias | A: Thư thuộc alias |
| --- | --- | --- | --- |
| Y | - | - | có |
| N | Y | Y | có |
| N | Y | N | không, trừ thư có bản ghi sở hữu DF-09 cho alias đó (Bcc từ alias cùng hub theo R-12, hoặc ImportRun theo R-26) |
| N | N | - | không, trừ thư có bản ghi sở hữu DF-09 cho alias đó (ImportRun theo R-26) |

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
| C: Có phần HTML không phải đính kèm | C: Có phần văn bản thuần không phải đính kèm, không rỗng và không chỉ có ký tự trắng | A: Nội dung hiển thị |
| --- | --- | --- |
| Y | - | HTML đã làm sạch theo R-22 |
| N | Y | văn bản thuần |
| N | N | snippet của Google |

<!-- decision: R-17 -->
| C: Sự kiện là Restore hoặc Undo (không thì là xóa) | C: Sau sự kiện, mọi alias sở hữu thư đều ở trash | A: Label TRASH chung của Gmail |
| --- | --- | --- |
| Y | - | gỡ ngay |
| N | Y | gắn |
| N | N | không gắn |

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
| P-10 | Xem và sửa chữ ký của mình | R-33 | N |

## 7. Flows

### F-01 Mở Inbox

1. Server dựng truy vấn từ địa chỉ alias đang đăng nhập và view Inbox (R-03).
2. Lỗi: địa chỉ alias thiếu, rỗng hoặc chỉ có ký tự trắng thì thất bại trước khi gọi Google (R-03); phiên admin thì từ chối (R-29).
3. Chỉ giữ thư của alias (R-01, R-02) và dựng dòng chỉ từ các thư đó (R-05, R-07), với trạng thái theo alias (R-06).
4. Trang đầu 20 hội thoại hiện trong thời gian của N-01 (R-30); Load more lấy 20 hội thoại tiếp (R-07).
5. Lỗi Google tạm thời: hiện lỗi kèm "Try again", không hiện danh sách rỗng (R-09); riêng thư bị Gmail từ chối vì giới hạn tần suất thì app tự thử lại trước khi báo lỗi (R-38).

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
5. Lỗi khi gửi: Retry tìm Message-ID của thư trong Sent của hub trước, đã có thì không gửi lại; chưa có thì gửi lại mà không tải lại đính kèm (R-10, R-19).

### F-04 Chép hộp thư nhân viên vào alias

1. Admin chạy thử job chuyển đổi của SPEC-2/R-18, xem số thư sẽ chép, không đổi gì (R-26).
2. Job chép thật, có thể chạy lại, không trùng, so số đếm (R-27).
3. Lỗi: thư hỏng được ghi lỗi và phần còn lại vẫn được chép; Google giới hạn tần suất thì lùi lại rồi tiếp (R-27).
4. Chuyển địa chỉ và xóa tài khoản cũ theo job chuyển đổi của SPEC-2/R-18, trong đó bước 1 đến 3 là phần chép mail (R-27).
5. Xóa tài khoản cũ theo SPEC-2/R-18 (P-09).

### F-05 Xóa, Undo và khôi phục

1. Alias xóa hội thoại; thư của alias vào Trash, Undo hiện trong 10 giây (R-17, X-01, X-05).
2. Undo trong 10 giây hoặc Restore từ Trash đưa thư về view gốc (R-17, X-02, X-08).
3. Lỗi: xóa trong Trash hay trong Imported bị từ chối (R-17, R-26); Restore thư không ở Trash bị từ chối (lưới mục 4).
4. Hết 30 ngày ở Trash, thư rời view của alias (R-17, X-06).

### F-06 Spam và Not spam

1. Thư tới mà Google gắn SPAM lúc tới ở Spam của alias, không trong Inbox (R-06, R-18); Google gắn SPAM về sau thì app gỡ label SPAM đó và thư giữ view hiện tại (R-06).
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

1. Vận hành chọn thời điểm ngoài giờ làm việc (R-32).
2. Tài khoản cũ còn: admin chạy chép vào tài khoản cũ mọi thư alias sở hữu ở Inbox, Sent, Imported, Spam và Trash; view và trạng thái đã đọc theo trạng thái của alias mà app lưu, không theo label Gmail; thư Imported vào hộp thư thật với nhãn "Imported"; chỉ thư của alias, không thư alias cùng hub; thư trùng Message-ID với thư đã có ở hộp thư thật không chép lại mà sửa nhãn và trạng thái theo app (R-32).
3. Gỡ alias khỏi hub (R-32).
4. Đổi tên tài khoản cũ về địa chỉ; tài khoản cũ đã xóa thì tạo tài khoản mới mang địa chỉ rồi chép toàn bộ thư vào đó (R-32).
5. Chép bù thư hub nhận cho alias trong lúc chuyển, bỏ qua thư trùng Message-ID (R-32).
6. Lỗi: thư gửi tới giữa bước 3 và bước 4 có thể bị trả lại cho người gửi (R-32).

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
| AC-36 | Thư gửi tới alias bị Google xếp vào spam; thư spam khác gửi tới alias B cùng hub | Alias mở Inbox và Spam | Thư có trong Spam, không có trong Inbox; thư của B không có; view Spam hiện thông báo tự xóa sau 30 ngày | R-18, R-06, F-06 |
| AC-37 | Hội thoại ở Spam | Alias chọn Not spam | Hội thoại về Inbox | R-18, X-04, F-06 |
| AC-38 | Tệp 26 214 400 byte; tệp khác 26 214 401 byte | Chọn đính kèm từng tệp | Tệp 26 214 400 byte được nhận; tệp 26 214 401 byte bị từ chối, 0 byte được tải lên | R-19 |
| AC-39 | Hai tệp 13 MB trong một thư | Chọn tệp thứ hai | Bị từ chối với thông báo tổng thư quá 25 MB | R-19 |
| AC-40 | Alias đã có 45 MB tệp chưa gửi trong hai bản soạn | Thêm tệp 10 MB; rồi thêm tệp 5 MB | Tệp 10 MB bị từ chối với thông báo vượt 50 MB; tệp 5 MB (tổng đúng 52 428 800 byte) được nhận | R-19 |
| AC-41 | Một tệp đang tải lên | Bấm Send | Hiện "Attachments are still uploading." và không gửi gì | R-19, F-03 |
| AC-42 | Tải lên tệp 25 MB bị ngắt ở 60 %; một lần gửi lỗi | Tiếp tục tải; bấm Retry trong vòng 10 phút | Tải tiếp từ phần đã có, không bắt đầu lại; Retry gửi thư mà không tải lại đính kèm | R-19, F-03 |
| AC-43 | Thư có PDF cạnh nội dung văn bản thuần và HTML lồng nhau; thư văn bản thuần không đính kèm | Mở từng thư và tải PDF 25 MB, rồi mở lại thư và tải lần nữa | PDF được liệt kê và nội dung vẫn hiện; hai lần tải về giống nhau từng byte và đúng tên gốc; thư văn bản thuần không có danh sách đính kèm | R-20, F-09 |
| AC-44 | Tham chiếu tải của alias A | Alias B dùng tham chiếu đó | Trả 404 | R-20, F-09 |
| AC-46 | Đính kèm tên "a.html" và "b.svg"; bản tạm tạo lúc t, không ai dùng app | Tải từng tệp; kiểm lúc t + 1 giờ 1 phút | Hai tệp được tải về, không mở thành trang; bản tạm không còn | R-20, N-05 |
| AC-47 | Thư có đính kèm và nội dung văn bản thuần, HTML lồng nhau bằng tiếng Việt; thư chỉ có HTML; thư chỉ có đính kèm | Mở từng thư | Thư đầu hiện bản HTML có định dạng, không lỗi dấu và không có mã; thư HTML hiện văn bản có định dạng, không có mã; thư chỉ có đính kèm hiện snippet, không hiện nội dung tệp | R-21 |
| AC-48 | Thư có img onerror, svg onload, iframe onload, link "javascript:", link "java<TAB>script:", link "data:", ảnh từ xa, phần tử có class và id, và một link https; tên người gửi chứa "<script>" | Mở thư trên danh sách, hội thoại và soạn trả lời; bấm link https | Không handler nào chạy, không phần tử payload nào còn, không class hay id nào còn; hai link "java<TAB>script:" và "data:" hiện dạng văn bản; 0 request tới máy chủ ảnh; tên người gửi hiện dạng văn bản; link https mở tab mới mà trang đích không đổi được địa chỉ của trang app | R-22 |
| AC-49 | Thư HTML có chữ ký bằng các div liên tiếp và chữ font-weight 700; thư văn bản thuần có "See https://x.com/a.", "<https://x.com>", "?q=(a)" | Mở thư | Mỗi div một dòng; chữ đậm không còn thuộc tính style; link là https://x.com/a, https://x.com và giữ ")"; không ký tự nào bị mất | R-23 |
| AC-50 | Thư có link docs.google.com/document/d/abc và docs.google.com.evil.test/x | Bấm từng link | Link đầu mở trình xem Drive của app; link sau mở như link ngoài | R-23 |
| AC-51 | Tiêu đề "Hi" CR LF "Bcc: x@evil.com"; tiêu đề khác có tab | Gửi từng thư | Thư đầu bị từ chối, không gì được gửi; thư có tab được gửi | R-24, F-03 |
| AC-52 | Đính kèm tên "../../x/passwd"; tên tiếng Việt 200 ký tự; To 50 người nhận | Gửi thư | Đính kèm tới với tên "passwd"; tên tiếng Việt và 50 người nhận tới nguyên vẹn; không dòng header nào quá 998 ký tự | R-24 |
| AC-53 | Thư của alias có từ "hopdong" trong nội dung; alias cùng hub tên b@x có thư | Tìm "hopdong"; tìm "x OR to:b@x"; mở một kết quả | Thấy thư của mình; không thư nào của b@x; kết quả mở trong màn hình hội thoại | R-25, P-07, F-08 |
| AC-54 | Hộp thư nhân viên có 100 thư gồm 5 spam cũ hơn 30 ngày, 3 thư gắn sao | Admin chạy thử rồi chạy thật | Chạy thử không đổi gì ở hai hộp thư; sau chạy thật 100 thư hiện cho alias với ngày gốc và trạng thái đọc; đúng 3 thư có sao; 5 spam ở Imported, không ở Inbox hay Spam, và còn đó sau 31 ngày | R-26, X-09, F-04, P-08 |
| AC-55 | Hộp thư nguồn có 100 thư gồm 2 draft và 1 thư hỏng; lượt chép đầu bị ngắt sau khi chép 49 thư | Chạy lại | Kết thúc với 0 bản trùng; lượt chạy lại báo 48 đã chép, 49 bỏ qua, 1 lỗi, 2 draft, tổng 100 bằng số đếm của nguồn | R-27, F-04 |
| AC-56 | Địa chỉ chưa là alias trên hub | Admin xóa tài khoản cũ | Bị từ chối; tài khoản cũ vẫn khôi phục được | R-27, P-09, F-04 |
| AC-57 | Domain có 2 bản ghi v=spf1; domain khác có 0 bản ghi; domain thứ ba có MX chỉ Google và 1 bản ghi SPF | Giao alias cho người dùng | Hai domain đầu: alias không được giao; domain thứ ba: alias được giao khi mọi MX nhận alias | R-28 |
| AC-58 | Phiên admin | Gọi Inbox, mở thư, gửi, trả lời, đánh dấu đọc, tải đính kèm và tìm thư | Mọi lời gọi bị từ chối với thông báo admin không có hộp thư | R-29, P-01, P-02, P-03, P-04, P-05, P-06, P-07 |
| AC-59 | Một lượt smoke test ở staging gửi và đọc thư có chuỗi đánh dấu "ZZ-MARK-91" trong tiêu đề, nội dung và tên tệp, đăng nhập bằng mật khẩu "ZZ-Pass-91!" | Quét toàn bộ log sau lượt chạy | Không dòng log nào chứa "ZZ-MARK-91", "ZZ-Pass-91!" hay token phiên | R-29 |
| AC-60 | Phiên alias | Gọi chép mail từ hộp thư nhân viên; gọi xóa tài khoản cũ | Cả hai bị từ chối | P-08, P-09, R-26 |
| AC-62 | Hội thoại của alias ở Trash | Alias gọi xóa vĩnh viễn hội thoại đó | Bị từ chối; hội thoại vẫn ở Trash và Restore vẫn dùng được | R-17, F-05 |
| AC-64 | Múi giờ công ty Asia/Ho_Chi_Minh, trình duyệt đặt UTC; bây giờ là 10:00 ngày 27/10 giờ Việt Nam | Inbox có thư đến lúc 10:01 ngày 26/10 (23 giờ 59 phút trước) và thư đến lúc 06:00 ngày 26/10 giờ Việt Nam (23:00 ngày 25/10 UTC) | Thư thứ nhất hiện "23 giờ trước"; thư thứ hai hiện ngày 26/10, không phải 25/10 | R-07 |
| AC-65 | Alias có 25 thư khớp từ khóa "baocao" với ngày khác nhau, xen với 30 thư khớp của alias cùng hub | Tìm "baocao" rồi tải trang sau | Trang đầu có đúng 20 thư của alias, mới nhất trước; trang sau có 5 thư còn lại; không thư nào của alias cùng hub | R-25, F-08 |
| AC-66 | Alias có thư ở view Imported | Trả lời, chuyển tiếp, chuyển về Inbox, rồi gọi xóa một thư Imported khác | Trả lời, chuyển tiếp và chuyển về Inbox thành công; xóa bị từ chối và thư vẫn ở Imported | R-26, X-10, F-10 |
| AC-67 | Thư m2 của alias B cùng hub, id "999999" không tồn tại, id "@@" sai định dạng | Alias A lần lượt gọi mở, đánh dấu đọc, đánh dấu chưa đọc, Not spam, xóa, khôi phục, tải đính kèm, trả lời và chuyển tiếp với từng id | Mọi lời gọi trả 404 với cùng nội dung; trạng thái thư m2 với B không đổi | R-04, P-02, P-04, P-05, P-06 |
| AC-68 | Phiên có địa chỉ alias "   " | Tìm "abc" và mở thư theo một id | Cả hai thất bại và có 0 lời gọi tới Google | R-03, F-08 |
| AC-69 | Hội thoại 3 thư của alias; id "999999" không tồn tại | Mở link của thư 1; mở link tới "999999" và tới "@@" | Hội thoại mở với thư 1 mở rộng; hai link sau hiện đúng câu "This message is not available." | R-09, F-02 |
| AC-70 | Google đã nhận thư nhưng phản hồi bị mất, app báo lỗi gửi | Alias bấm Retry | App tìm thấy Message-ID của thư trong Sent của hub và không gửi lại; người nhận nhận đúng 1 thư; app hiện "Message sent" | R-10, F-03 |
| AC-71 | Thư mới không có người nhận To, chỉ có Bcc 1 người | Bấm Send | Không gửi, ô To được tô báo lỗi | R-10 |
| AC-72 | Alias A gửi To X, Bcc alias B cùng hub và Bcc Z | B mở Inbox và mở thư; X mở thư | Thư có trong Inbox của B, chưa đọc, nhờ bản ghi sở hữu DF-09 cho B ghi lúc gửi; B không thấy địa chỉ Z ở đâu; X không thấy B hay Z | R-12, R-01 |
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
| AC-83 | Một hộp thư đang chuyển thành alias | Chuyển đổi chạy, gửi 1 thư thử tới địa chỉ ở mỗi bước: sau khi chép, sau khi đổi tên tài khoản cũ, sau khi thêm alias | Cả 3 thư thử tới nơi, 0 thư bị trả về | R-27, F-04 |
| AC-84 | App đang chạy có thư t1 gắn UNREAD, thư t2 không gắn UNREAD, thư t3 gắn SPAM, thư t4 gắn TRASH, mỗi thư thuộc alias A và B cùng hub | Chuyển sang app mới rồi A và B mở các view | Với cả A và B: t1 chưa đọc, t2 đã đọc, t3 và t4 ở Imported, không ở Spam hay Trash; t3 không còn label SPAM, t4 không còn label TRASH | R-31 |
| AC-85 | Thư ở Imported | Alias gọi Restore và Not spam với thư đó; rồi chuyển thư về Inbox, xóa, và Restore | Restore và Not spam đầu bị từ chối; sau khi chuyển về Inbox và xóa, Restore đưa thư về Inbox | R-26, X-10, X-01, X-02, F-10 |
| AC-86 | Hội thoại có thư 1 và thư 2 tới alias A ở Inbox, thư 3 tới A bị Google gắn SPAM, thư 4 tới alias B cùng hub | A mở Inbox và Spam | Dòng ở Inbox hiện số thư 2; dòng ở Spam hiện số thư 1; không dòng nào đếm thư 4 | R-05 |
| AC-87 | Hội thoại 3 thư của alias ở Inbox | Alias mở hội thoại và xóa | Không có thao tác xóa từng thư; cả 3 thư vào Trash cùng lúc | R-05, R-17, X-01 |
| AC-88 | Thư m1 từ X tới alias; thư m2 alias gửi tới X; thư m3 tới alias mà Google gắn SPAM lúc tới | Alias mở Inbox, Sent và Spam | m1 ở Inbox, chưa đọc; m2 ở Sent, đã đọc; m3 ở Spam, không ở Inbox | R-06 |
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
| AC-102 | Thư m1 thuộc A và B cùng hub, Google gắn SPAM, ở Spam của cả hai | m1 vào Spam của A và B lúc t; A chọn Not spam lúc t + 5 ngày; kiểm lúc t + 30 ngày − 1 phút và t + 30 ngày + 1 phút | m1 không còn label SPAM; m1 ở Inbox của A ở cả hai lần kiểm; m1 còn ở Spam của B lúc t + 30 ngày − 1 phút và đã rời Spam của B lúc t + 30 ngày + 1 phút | R-17, R-18, X-04, X-07 |
| AC-103 | Alias vừa xóa hội thoại H1 ở Inbox | Bấm Undo ở đúng giây thứ 10; xóa H2 rồi tải lại trang ở giây thứ 2; xóa H3 rồi mở Sent ở giây thứ 2; xóa H4 rồi chờ 11 giây | H1 về Inbox; sau khi tải lại và sau khi rời màn hình không còn nút Undo, H2 và H3 ở Trash; sau 11 giây nút Undo của H4 không còn và H4 ở Trash | R-17, X-01, X-02, F-05 |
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
| AC-118 | Staging có hub 30 alias, mỗi alias 200 hội thoại, nội dung thư 102 400 byte không kể đính kèm | Đo 500 lần từ lúc bấm tới khi danh sách Inbox hiện trên trình duyệt và 500 lần tới khi một thư hiện | p95 mở Inbox ≤ 1,5 s và p95 mở thư ≤ 1 s | R-30, N-01, N-02, F-01 |
| AC-119 | Alias A gửi To X, Cc alias C cùng hub, Bcc alias B cùng hub | B và C mở Inbox; alias D cùng hub không có trong người nhận mở Inbox | Thư có trong Inbox của B và của C; có bản ghi sở hữu DF-09 cho B và C; thư không có trong view nào của D | R-12, R-01 |
| AC-120 | Hội thoại H của alias có thư m1 ở Imported, thư m2 ở Inbox, thư m3 ở Spam | Alias xóa H từ Inbox; rồi chọn Not spam trên H từ Spam | Sau xóa: m2 ở Trash, m1 vẫn ở Imported, m3 vẫn ở Spam; sau Not spam: m3 ở Inbox, m1 vẫn ở Imported, m2 vẫn ở Trash | R-05, R-17, R-18, X-01, X-04 |
| AC-121 | Lúc chuyển sang app mới t0, thư m1 của alias A gắn TRASH, thư m3 của A gắn SPAM | A gọi Restore với m1 và Not spam với m3; kiểm lúc t0 + 31 ngày | Restore và Not spam bị từ chối; lúc t0 + 31 ngày m1 và m3 vẫn ở Imported của A, không có label TRASH hay SPAM | R-31, R-26 |
| AC-122 | Thư m1 tới alias A và B cùng hub không có SPAM lúc tới, ở Inbox của A và ở Trash của B | Google gắn SPAM cho m1 sau đó; A và B mở các view | App gỡ label SPAM khỏi m1; m1 vẫn ở Inbox của A, không có trong Spam của A; m1 vẫn ở Trash của B | R-06 |
| AC-123 | Lần gửi đầu báo lỗi mạng và Google không nhận thư | Alias bấm Retry | App không tìm thấy Message-ID trong Sent của hub, gửi lại; người nhận nhận đúng 1 thư | R-10, F-03 |
| AC-124 | Thư m1 thuộc A và B cùng hub, cả hai đã xóa và m1 có label TRASH | A bấm Restore; rồi A xóa lại | Sau Restore: m1 không có label TRASH, ở Inbox của A, vẫn ở Trash của B; sau A xóa lại: m1 có label TRASH | R-17, X-02 |
| AC-125 | Thư m1 thuộc A và B cùng hub; A xóa m1 lúc t − 1 phút; B xóa m1 lúc t và m1 có label TRASH | B bấm Undo lúc t + 5 giây | m1 không có label TRASH; m1 ở Inbox của B, vẫn ở Trash của A | R-17, X-02 |
| AC-126 | Hộp thư nhân viên lan@ đang chuyển thành alias; 1 thư tới tài khoản cũ sau khi chép xong và trước khi địa chỉ hết trỏ về tài khoản cũ | Chuyển đổi chạy | Alias chỉ được thêm vào hub sau khi địa chỉ không còn trỏ về tài khoản cũ; thư tới trong lúc chờ được chép bù và hiện cho lan@; 0 bản trùng | R-27, F-04 |
| AC-127 | Alias lan@ sở hữu 2 thư Inbox, 3 thư Sent, 1 thư Imported, 1 thư Spam, 1 thư Trash, 1 thư Inbox gắn sao; hộp thư thật đã có thư cùng Message-ID với 1 trong 2 thư Inbox | Admin đưa alias về hộp thư thật | Hộp thư thật nhận 8 thư mới theo trạng thái của lan@ trong app: thư gắn sao vẫn có sao, thư Spam ở Spam, thư Trash ở Trash, thư Imported có nhãn "Imported"; thư trùng Message-ID bị bỏ qua | R-32, F-11 |
| AC-128 | Tài khoản cũ của lan@ đã bị xóa; lan@ có 5 thư trên hub | Admin đưa alias về hộp thư thật | Alias bị gỡ khỏi hub trước, rồi tài khoản mới lan@ được tạo, rồi 5 thư được chép vào đó; tài khoản mới có đủ 5 thư | R-32, F-11 |
| AC-129 | Alias lan@ có 4 thư trên hub; tài khoản cũ còn | Admin đưa alias về hộp thư thật; 1 thư mới từ X tới lan@ sau khi chép xong và trước khi gỡ alias khỏi hub | Thứ tự: chép, gỡ alias, đổi tên tài khoản cũ về lan@, chép bù; hộp thư thật có đủ 5 thư, 0 bản trùng | R-32, F-11 |
| AC-130 | Alias lan@ đã gỡ khỏi hub, tài khoản thật chưa nhận địa chỉ lan@ | Thư từ X gửi tới lan@ lúc này | Thư có thể bị trả lại cho người gửi; F-11 chỉ chạy ngoài giờ làm việc | R-32, F-11 |
| AC-131 | Hội thoại H của alias có thư nhận m1, m2 ở Inbox và thư alias đã gửi m3 ở Sent | Alias xóa H từ Inbox; rồi alias xóa H từ Sent | Sau xóa từ Inbox: m1, m2 ở Trash, m3 vẫn ở Sent; sau xóa từ Sent: m3 ở Trash | R-05, R-17, X-01 |
| AC-132 | Thư m1 chỉ thuộc alias A, ở Spam của A, có label SPAM | A xóa m1 | m1 ở Trash của A; m1 không còn label SPAM và có label TRASH | R-17, X-05 |
| AC-133 | Thư m1 thuộc A và B cùng hub, có label SPAM, ở Spam của cả hai | A xóa m1; rồi B xóa m1; rồi A bấm Restore | Sau A xóa: m1 không còn label SPAM, không có label TRASH, ở Trash của A và vẫn ở Spam của B; sau B xóa: m1 có label TRASH; sau A Restore: m1 không có label TRASH, ở Spam của A, vẫn ở Trash của B | R-17, X-05, X-08 |
| AC-134 | Hộp thư nhân viên có thư s1 gắn SPAM và thư t1 gắn TRASH | Admin chạy thật; kiểm lúc 31 ngày sau | s1 và t1 ở Imported của alias, không có label SPAM hay TRASH; lúc 31 ngày sau cả hai vẫn ở Imported | R-26, X-09 |
| AC-135 | Thư m1 từ X thuộc lan@ và B cùng hub, đã đọc với lan@; lan@ đã xóa m1, B chưa xóa nên m1 không có label TRASH và ở Inbox của B | Admin đưa lan@ về hộp thư thật | m1 ở Trash của hộp thư thật lan@, không ở Inbox, và đã đọc; m1 vẫn ở Inbox của B trên hub | R-32, R-06, F-11 |
| AC-136 | Tệp tải lên lúc t; lần gửi lỗi lúc t (lần dùng cuối của bản tạm); thư khác cùng điều kiện | Bấm Retry lúc t + 58 phút 59 giây; bấm Retry thư khác lúc t + 59 phút 1 giây | Retry lúc t + 58 phút 59 giây gửi thư mà không tải lại đính kèm; lúc t + 59 phút 1 giây bản tạm không còn, alias phải tải lại đính kèm; không bản tạm nào còn sau t + 1 giờ | R-20, N-05, F-03 |
| AC-139 | Tài khoản cũ lan.old-20261106@ còn; lan@ sở hữu thư m1 đã chép tới lan@ khi chuyển thành alias (gắn sao ở nguồn) và thư m2 tới sau (không sao) | Admin đưa alias về hộp thư thật | m2 được chép vào lan.old-20261106@ không sao trong lúc alias còn trên hub; m1 có sao ở đó | R-32 |
| AC-140 | Tài khoản cũ lan.old-20261106@ còn, đã có bản gốc của thư m1 (Inbox, chưa đọc) cùng Message-ID; trong app lan@ đã đọc m1 rồi xóa vào Trash | Admin đưa alias về hộp thư thật | m1 không bị chép thêm bản thứ hai; bản gốc ở lan.old-20261106@ thành đã đọc và nằm ở Trash | R-32 |
| AC-143 | Tài khoản cũ lan.old-20261106@ còn bản gốc của thư m2 (Inbox, chưa đọc); trong app m2 của lan@ đã quá 30 ngày ở Trash và đã bị xóa hẳn | Admin đưa alias về hộp thư thật | m2 không được chép; bản gốc m2 ở lan.old-20261106@ nằm ở Trash | R-32 |
| AC-144 | Tài khoản cũ của lan@ đã bị xóa | Admin đưa alias về hộp thư thật | Tài khoản mới lan@ được tạo với mật khẩu ngẫu nhiên không ai được báo, và bị buộc đổi mật khẩu ở lần đăng nhập đầu | R-32 |
| AC-145 | Thư forward có cả phần văn bản thuần "FYI ..." và phần HTML có chữ đậm "Thời gian" và một bảng 2 cột | Mở thư | Hiện bản HTML: "Thời gian" in đậm, bảng có 2 cột; không hiện dấu "*" bao quanh chữ như bản văn bản thuần; không có nút chuyển sang bản văn bản thuần | R-21, R-22 |
| AC-146 | Thư HTML có ảnh tải từ máy chủ ngoài https://example.test/a.png với alt "Logo công ty", một ảnh ngoài khác không có alt, và một đoạn "Nội dung" | Mở thư | Hiện "Nội dung" và chữ "Logo công ty" ở chỗ ảnh thứ nhất; ảnh thứ hai không để lại chữ nào; không có phần tử ảnh nào và trình duyệt không gửi request tới example.test | R-21, R-22 |
| AC-147 | Thư forward có hai phần HTML ở hai nhánh multipart: phần đầu có "Lời nhắn", phần sau có "Thư gốc" | Mở thư | Hiện "Lời nhắn"; không hiện "Thư gốc" | R-21 |
| AC-148 | Thư có phần HTML chỉ gồm một ảnh ngoài không có alt, cùng phần văn bản thuần "Xin chào" | Mở thư | Hiện bản HTML (không có chữ nào), không hiện "Xin chào" | R-21, R-22 |
| AC-149 | Thư forward có hai phần HTML: phần đầu chỉ có một ảnh ngoài không alt, phần sau có "Thư gốc"; thư khác chỉ có một tệp đính kèm "trang.html" | Mở từng thư | Thư đầu hiện "Thư gốc"; thư sau hiện snippet, không hiện nội dung tệp "trang.html" | R-21 |
| AC-150 | A lưu chữ ký "Lan Nguyễn – 0901 234 567 – InApps" với "Lan Nguyễn" in đậm, cờ tự chèn bật | A soạn thư mới tới k@example.com và gửi | Bản soạn có khối chữ ký xem trước dưới thân; thư k@example.com nhận có phần HTML với "Lan Nguyễn" in đậm và phần văn bản thuần chứa "Lan Nguyễn – 0901 234 567 – InApps" | R-33, R-36 |
| AC-151 | A và B cùng hub, A lưu chữ ký "Chữ ký A", B lưu "Chữ ký B" | Mỗi người mở "Cài đặt → Chữ ký" và soạn thư mới | A chỉ thấy "Chữ ký A", B chỉ thấy "Chữ ký B" | R-33 |
| AC-152 | Admin đã đăng nhập; A và B là alias cùng hub, B có chữ ký "Chữ ký B" | Admin gọi API đọc rồi API sửa chữ ký; A gọi API sửa chữ ký kèm địa chỉ của B trong yêu cầu | Admin bị từ chối cả hai với cùng lỗi quyền của admin (R-29); yêu cầu của A chỉ đổi chữ ký của A, chữ ký của B vẫn là "Chữ ký B" | R-33, P-10 |
| AC-153 | A dán vào ô soạn chữ ký HTML có `<script>`, `onclick`, `style="font-size:40px"`, `<iframe>`, `<img src="https://x.com/a.png" alt="Logo X">`, ảnh trỏ tới logo của B, chữ in đậm, link https://inapps.net, link `tel:+84901234567`, chữ màu `rgb(255, 0, 0)` | Lưu, rồi gửi thư mới | Màn hình báo "Một số định dạng không được hỗ trợ đã bị bỏ."; chữ ký lưu và thư nhận không còn script, onclick, font-size, iframe, ảnh ngoài, logo của B; ảnh ngoài thành chữ "Logo X"; còn chữ in đậm, hai link và màu `#ff0000` | R-34 |
| AC-154 | A chọn logo | Tải lần lượt PNG 204 800 byte, JPG 50 KB, PNG 204 801 byte, GIF 10 KB; gọi thẳng API với tệp `a.png` 10 KB có nội dung SVG và với PNG 300 KB bỏ qua trình duyệt | PNG 204 800 byte và JPG được nhận; PNG 204 801 byte và GIF bị từ chối ở trình duyệt với "Logo phải là PNG hoặc JPG, tối đa 200 KB."; tệp SVG đổi đuôi và tệp 300 KB bị server từ chối, không lưu byte nào | R-35 |
| AC-155 | Chữ ký của A có logo và chữ đỏ `#ff0000`; B là alias cùng hub | A gửi thư mới tới k@example.com và B; B mở thư trong app | Thư nhận có logo là phần MIME inline có Content-ID, thẻ ảnh trỏ `cid:` của phần đó, không địa chỉ ảnh ngoài; trong app B thấy logo tại chỗ và chữ đỏ, danh sách đính kèm không có logo | R-35, R-37 |
| AC-156 | Chữ ký của A không rỗng, cờ tự chèn bật; thư gốc có dòng "Thư gốc <b>x</b>" | A trả lời, Reply all, rồi chuyển tiếp thư đó, mỗi lần gõ thân `<b>Giá</b>` và gửi | Ở cả ba bản soạn khối chữ ký nằm dưới thân và trên phần trích; ở ba thư nhận, phần HTML có thân hiện nguyên văn "`<b>Giá</b>`", rồi chữ ký, rồi phần trích hiện nguyên văn "Thư gốc <b>x</b>" | R-36 |
| AC-157 | Chữ ký của A không rỗng, cờ tự chèn bật | A gỡ chữ ký khỏi một bản soạn rồi gửi; ở bản soạn thứ hai gỡ rồi bấm "Chèn chữ ký"; soạn thư mới thứ ba | Thư thứ nhất chỉ có phần văn bản thuần, không phần HTML, không phần inline; bản soạn thứ hai có lại khối chữ ký; bản soạn thứ ba có khối chữ ký | R-36 |
| AC-158 | Chữ ký của A không rỗng | A tắt cờ tự chèn rồi soạn thư mới; A bật lại cờ, lần lượt lưu chữ ký chỉ có dấu cách, chữ ký `<p><br></p>`, chữ ký chỉ có logo, mỗi lần soạn thư mới | Hai bản soạn đầu và bản soạn với chữ ký dấu cách, `<p><br></p>` không có khối chữ ký; bản soạn với chữ ký chỉ có logo có khối chữ ký | R-34, R-36 |
| AC-159 | A đang soạn thư tới k@example.com, thân "Chào anh", một tệp đang tải; khối chữ ký "Lan" | A bấm vào khối chữ ký; bấm "Sửa", đổi chữ ký thành "Lan Nguyễn", lưu, quay lại bản soạn rồi gửi | Bấm vào khối không mở ô sửa; "Sửa" mở "Cài đặt → Chữ ký"; quay lại bản soạn vẫn có người nhận, thân, tệp, khối hiện "Lan Nguyễn"; thư nhận có "Lan Nguyễn" | R-36 |
| AC-160 | Cờ tự chèn của A chưa từng được đặt | A mở "Cài đặt → Chữ ký"; A lưu chữ ký "Lan" mà không chạm cờ rồi soạn thư mới | Cờ tự chèn đang bật; bản soạn có khối chữ ký "Lan" | R-36 |
| AC-161 | Chữ ký của A có link chữ "InApps" tới https://inapps.net và logo alt "InApps logo" | A gửi thư mới | Phần văn bản thuần của thư có "InApps (https://inapps.net)" và "InApps logo" | R-36 |
| AC-162 | A có đính kèm tổng 26 214 400 byte; chữ ký có logo 10 KB | A bấm gửi | Thư bị chặn với câu báo giới hạn của R-19; không thư nào được gửi | R-35 |
| AC-163 | Chữ ký của A dài 10 000 ký tự HTML sau khi lọc; A dán chữ ký 10 001 ký tự | Lưu từng chữ ký | Chữ ký 10 000 ký tự được lưu; chữ ký 10 001 ký tự bị từ chối, chữ ký cũ giữ nguyên; log của hai lần lưu không chứa nội dung chữ ký | R-34 |
| AC-164 | A đã đăng nhập | Mở menu tài khoản ở thanh phiên, bấm "Chữ ký"; lưu khi server lỗi | Trang "Cài đặt → Chữ ký" mở; lưu lỗi hiện banner lỗi, nội dung đang soạn giữ nguyên | R-33 |
| AC-165 | Trang đầu Inbox của A có 20 hội thoại gồm 60 thư; Gmail từ chối 2 thư vì giới hạn tần suất ở lần hỏi đầu và ở lần thử lại thứ nhất, không kèm thời gian chờ yêu cầu, rồi trả cả 2 thư ở lần thử lại thứ hai | A mở Inbox | Danh sách hiện đủ 20 hội thoại với đúng người gửi, tiêu đề, snippet và số thư, không báo lỗi; lần hỏi đầu chia ba lô 25, 25 và 10 thư; mỗi lần thử lại chỉ hỏi lại đúng 2 thư đó; tổng thời gian chờ không quá 3 giây | R-38, F-01 |
| AC-166 | Trang đầu Inbox của A có 20 hội thoại; Gmail từ chối 1 thư vì giới hạn tần suất ở lần hỏi đầu và ở cả 2 lần thử lại | A mở Inbox | Không có lần thử lại thứ ba; tổng thời gian chờ không quá 3 giây; lần tải trả 503; màn hình hiện lỗi kèm "Try again", không hiện danh sách rỗng hay danh sách thiếu | R-38, F-01 |
| AC-167 | Ở lần hỏi đầu, Gmail trả lỗi máy chủ (500) cho 1 thư của trang đầu Inbox và từ chối 1 thư khác vì giới hạn tần suất | A mở Inbox | Màn hình hiện lỗi kèm "Try again" ngay, không thử lại thư nào | R-38, F-01 |
| AC-168 | Sent của A có 21 hội thoại, hội thoại thứ 21 có 26 thư; không có thư mới sau khi trang đầu tải xong; khi lấy trang hai, Gmail từ chối thư m1 ở lần hỏi đầu và thư m2 ở lần hỏi đầu và lần thử lại thứ nhất | A mở Sent rồi bấm Load more | Lần hỏi đầu chia hai lô 25 và 1 thư; lần thử lại thứ nhất hỏi m1 và m2, lần thứ hai chỉ hỏi m2; hội thoại thứ 21 hiện với số thư 26 | R-38 |
| AC-169 | Inbox của A có 1 hội thoại 1 thư; lần hỏi đầu Gmail từ chối toàn bộ vì giới hạn tần suất, lần sau trả đủ | A mở Inbox | Danh sách hiện 1 hội thoại, không báo lỗi, chỉ có 1 lần thử lại | R-38 |
| AC-170 | Inbox của A có 2 hội thoại; Gmail từ chối cả 2 thư vì giới hạn tần suất và yêu cầu chờ 4 giây | A mở Inbox | Lần tải trả 503 ngay, không chờ, không thử lại | R-38 |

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
| 0.2.0 | 2026-10-27 | Claude | Detail: lưới trạng thái đầy đủ, 5 bảng quyết định, AC-01 tới AC-85; câu trả lời của owner trong SRC-7; xử lý review specs/review/SPEC-3-0.2.0.md (thêm trạng thái imported, R-31, R-32, flow F-05 tới F-11, các câu hỏi mở cho owner) |
| 0.2.0 | 2026-10-27 | Claude | Áp câu trả lời của owner trong SRC-8 (AC-86 tới AC-118) và SRC-10 Q7 tới Q15: bản ghi sở hữu DF-09 cho Bcc cùng hub (R-01, R-12), thao tác trên hội thoại nhiều trạng thái (R-05), Restore và 30 ngày của thư chuyển sang (R-31, DF-04), Retry kiểm Message-ID (R-10), gỡ TRASH (R-17, bảng quyết định R-17), bỏ X-03 vì spam chỉ xác định lúc thư tới (R-06), bước chờ và chép bù khi chuyển địa chỉ (R-27), phạm vi chép khi trở lại (R-32), bỏ BRIEF-1/C-87 khỏi phạm vi; bỏ AC trùng AC-45, AC-61, AC-63 (gộp vào AC-103); sửa AC-70, AC-72, AC-102; thêm AC-119 tới AC-128; tổng 125 acceptance criteria, 6 bảng quyết định |
| 0.2.0 | 2026-10-27 | Claude | Áp SRC-11 Q6 tới Q8: app gỡ label SPAM Google gắn sau khi thư tới, thư giữ view (R-06, lưới mục 4, F-06, AC-121, AC-122); thứ tự trở lại hộp thư thật gồm chép bù và làm ngoài giờ (R-32, F-11, AC-128, thêm AC-129, AC-130); xóa ở Inbox hay Sent chỉ áp thư của view đó (R-05, thêm AC-131); tổng 128 acceptance criteria |
| 0.2.0 | 2026-10-27 | Claude | Áp SRC-12 Q7, Q8 (SRC-12#L35, SRC-12#L36, SRC-12#L43): theo SRC-1#L394 thư cũ gắn SPAM hay TRASH khi chuyển hay khi nhập luôn vào Imported, app gỡ label SPAM và TRASH, không có cửa sổ 30 ngày; bỏ phần Restore và 30 ngày của SRC-10#L35 (R-31, R-26, DF-04, sửa AC-84, viết lại AC-121); xóa thư từ Spam gỡ label SPAM rồi áp quy tắc label TRASH của R-17 (R-17, X-05, thêm AC-132, AC-133); thêm AC-134 cho gỡ label khi nhập; tổng 131 acceptance criteria |
| 0.2.0 | 2026-10-27 | Claude | Áp SRC-13 Q8 (SRC-13#L37, SRC-13#L46): khi alias trở lại hộp thư thật, view và trạng thái đã đọc của bản chép theo trạng thái riêng của alias mà app lưu (R-06), không theo label Gmail; thư Imported vào hộp thư thật với nhãn "Imported" (R-32, F-11, sửa AC-127, thêm AC-135 cho hai alias sở hữu cùng hub); bỏ câu lặp về Spam của alias khác trong R-17; chuyển AC-132 tới AC-134 xuống sau AC-131, không đổi số; tổng 132 acceptance criteria |
| 0.2.1 | 2026-10-27 | Claude | Áp SRC-21 Q1 (SRC-21#L19, SRC-21#L24): R-20 viết Retry trong vòng 59 phút không phải tải lại, 59 phút tính từ lần dùng cuối của bản tạm, để việc dọn mỗi 1 phút xóa bản không dùng quá 59 phút và không bản tạm nào sống quá 1 giờ; N-05 giữ nguyên; thêm AC-136 cho biên 58 phút 59 giây và 59 phút 1 giây; tổng 133 acceptance criteria |
| 0.2.0 | 2026-10-27 | HoaNguyen | Approved revision of 0.1.0 (minor): detail: acceptance criteria and decision tables; detailed: depth full; review skipped: Các phát hiện còn lại là đường lỗi, đồng thời và biên; chuyển sang DSN hoặc revision sau, xem docs/phat-hien-chuyen-sang-dsn.md |
| 0.2.1 | 2026-10-28 | HoaNguyen | Approved revision of 0.2.0 (patch): R-20: Retry trong vòng 59 phút không phải tải lại (SRC-21 Q1); review skipped: Các thay đổi cuối theo câu trả lời owner (SRC-18..SRC-21), đã qua review độc lập ở các vòng trước; phát hiện còn lại ghi ở docs/phat-hien-chuyen-sang-dsn.md |
| 0.3.0 | 2026-11-07 | HoaNguyen | Approved revision of 0.2.1 (minor): ba số đếm và tổng gồm thư lưu trữ; chuyển địa chỉ gộp về SPEC-2/R-18; trở lại hộp thư thật một đường, chép vào tài khoản .old hay tài khoản mới, sửa bản trùng, sao theo STARRED trên hub (SRC-65, SRC-66, SRC-67, SRC-68) |
| 0.4.0 | 2026-11-07 | HoaNguyen | Approved revision of 0.3.0 (minor): SRC-70: mật khẩu tài khoản mới khi trở lại hộp thư thật |
| 1.0.0 | 2026-11-30 | HoaNguyen | Approved revision of 0.4.0 (major): R-21 ưu tiên HTML đã làm sạch (SRC-142, SRC-143, chép từ SPEC-3 1.0.0 nhánh rich-content); chữ ký theo alias R-33..R-37 (SRC-144, SRC-146); đưa lên main theo SRC-147#L26, SRC-147#L30 |
| 1.1.0 | 2026-12-24 | HoaNguyen | Approved revision of 1.0.0 (minor): SRC-167: danh sách hội thoại tự thử lại thư bị Gmail từ chối vì giới hạn tần suất (R-38, F-01, AC-165 tới AC-170) |
