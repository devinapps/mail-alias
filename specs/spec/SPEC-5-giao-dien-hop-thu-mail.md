---
id: SPEC-5
title: Giao diện hộp thư mail
version: 3.1.0
status: approved
owner: HoaNguyen
flow: feature
depth: full
risk: high
review: specs/review/SPEC-5-3.1.0.md
parent: []
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-30
approved_hash: sha256:03f69d99e77c5a83d129817e
---

# SPEC-5: Giao diện hộp thư mail

<!-- Skyline SPEC (feature flow, outline): the trunk. Scope, glossary, key data, states and main transitions, rules with their conditions, permissions, main flows and stated NFR, every row with its Source: enough to agree scope and estimate. Acceptance criteria, decision tables, exact guards and boundaries come with skyline:detail (depth: full), required before design or planning. One row, one fact. Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). Each unknown becomes a CLARIFY marker; never guess. -->

## 1. Scope

Owner yêu cầu tập trung phát triển UI/UX cho bản MVP (SRC-27#L16), theo design system hướng A đã duyệt (SRC-78#L15) và bắt đầu từ các màn hình mail của SPEC-3 (SRC-27#L19), cùng thanh phiên ở đầu mọi màn hình sau đăng nhập theo yêu cầu "cải tiến header" (SRC-29#L16). SPEC này chỉ nói giao diện của khung ứng dụng mail, danh sách thư và màn hình hội thoại; hành vi mail giữ theo SPEC-3.

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | View | Một trong năm danh sách thư: Inbox, Sent, Spam, Trash, Imported | SRC-78#L58 |
| T-02 | Khung ứng dụng | Bố cục ba cột chung của Hộp thư, Lịch và Drive: cột icon ứng dụng, cột menu của ứng dụng đang mở (nút tạo và các view), cột nội dung; thanh trên có logo, nút ☰, ô tìm của ứng dụng đang mở và menu tài khoản | SRC-72#L18, SRC-72#L20, SRC-72#L21, SRC-72#L22, SRC-72#L23 |
| T-03 | Skeleton | Năm dòng thư giả hiện trong lúc danh sách đang tải | SRC-78#L59 |
| T-04 | Banner lỗi | Dải thông báo lỗi đặt trên danh sách, có nút Thử lại | SRC-78#L61 |
| T-05 | Token giao diện | Giá trị màu, chữ, khoảng cách, bo góc của hướng A | SRC-78#L34 |
| T-06 | Thanh phiên | Thanh trên duy nhất ở đầu mọi màn hình sau đăng nhập (cũng là thanh trên của R-17), có logo InApps, nút ☰ ở mép phải cột menu khi cột menu hiện và ngay bên phải logo khi cột menu thu gọn (màn alias trong khung ba cột, SRC-73#L22, SRC-74#L18, SRC-74#L21), ô tìm của ứng dụng đang mở và nút menu tài khoản (tên hiển thị và "▾") mở menu Đổi mật khẩu, Chữ ký (chỉ phiên alias), Lịch sử bảo mật, Đăng xuất | SRC-29#L16, SRC-50#L17, SRC-53#L17, SRC-53#L19, SRC-53#L21 |
| T-07 | Màn hình soạn thư | Form ở /mail/compose gồm To, Cc, Bcc, Tiêu đề, Nội dung, khối tệp đính kèm và nút gửi; hành vi theo SPEC-3/R-10 | SRC-40#L15, SRC-40#L16 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | Dòng thư.tiêu đề và snippet | text | yes | cắt một dòng (R-03) | SRC-78#L62 |

## 4. States

| Code | Machine | State | Kind |
| --- | --- | --- | --- |
| S-01 | Danh sách thư | đang tải | initial |
| S-02 | Danh sách thư | có thư | normal |
| S-03 | Danh sách thư | rỗng | normal |
| S-04 | Danh sách thư | lỗi lần tải đầu | normal |
| S-05 | Danh sách thư | có thư kèm lỗi tải thêm | normal |
| S-06 | Danh sách thư | dữ liệu cũ kèm lỗi làm mới do bấm | normal |

| Code | From | Event | Guard | To | Rules |
| --- | --- | --- | --- | --- | --- |
| X-01 | S-01 | tải xong | threads > 0 | S-02 | R-02 |
| X-02 | S-01 | tải xong | threads = 0 | S-03 | R-02 |
| X-03 | S-01 | tải lỗi | | S-04 | R-02 |
| X-04 | S-04 | bấm Thử lại | | S-01 | R-02 |
| X-05 | S-02 | đổi view | | S-01 | R-01 |
| X-06 | S-03 | đổi view | | S-01 | R-01 |
| X-07 | S-02 | tải thêm lỗi | | S-05 | R-02, R-08 |
| X-08 | S-05 | bấm Thử lại | | S-02 | R-02 |
| X-09 | S-05 | đổi view | | S-01 | R-01 |
| X-10 | S-04 | đổi view | | S-01 | R-01 |
| X-11 | S-02 | làm mới xong | threads > 0 | S-02 | R-19 | Ở năm view của danh sách thư, khi danh sách đã tải xong lần đầu (S-02, S-03, S-05, S-06), đầu danh sách có nút "Làm mới" (English "Refresh"); bấm thì tải lại danh sách của view đang xem tại chỗ, không hiện skeleton, các dòng đang hiện vẫn ở đó cho tới khi có kết quả (SRC-86#L18, SRC-86#L21, SRC-86#L28). Trong lúc danh sách đang hiện và tab đang hiện, danh sách tự làm mới mỗi 5 phút; tab bị ẩn thì không tự làm mới; tab hiện lại thì làm mới ngay (SRC-86#L18, SRC-86#L22, SRC-86#L28). Đã bấm Load more thì làm mới (bấm hay tự động) tải lại đủ số dòng đang hiện, không chỉ trang đầu, để không hội thoại nào biến mất ở chỗ nối, không dòng nào lặp, và Load more sau đó tiếp từ cuối danh sách mới; hội thoại vừa chuyển đi đang chờ Undo (SPEC-3/R-17) vẫn ẩn (SRC-86#L23, SRC-86#L28). Làm mới lỗi do tự làm mới thì giữ danh sách cũ, không hiện thông báo; do bấm "Làm mới" thì giữ danh sách cũ và hiện banner lỗi của R-02 có nút "Try again" phía trên danh sách, nút Load more và banner tải thêm ẩn cho tới khi làm mới xong (SRC-86#L24, SRC-86#L28). Các điểm sau theo ASM-04: mỗi lúc chỉ có một lần làm mới; trong lúc đang làm mới (bấm hay tự động) nút "Làm mới" bị khóa và tab hiện lại không gọi thêm; lần làm mới do đồng hồ hay do tab hiện lại là tự làm mới; đồng hồ 5 phút đếm lại sau mỗi lần tải đầu hay làm mới xong, Load more không đếm lại; kết quả tìm của R-12 không có nút "Làm mới"; đổi view hay tìm thư trong lúc đang làm mới thì kết quả đến muộn bị bỏ. Trong bảng chuyển trạng thái, trigger = button là làm mới do bấm "Làm mới" hay "Try again" của banner làm mới, trigger = timer là tự làm mới | SRC-86#L18, SRC-86#L21, SRC-86#L22, SRC-86#L23, SRC-86#L24, SRC-86#L28 |
| X-12 | S-02 | làm mới xong | threads = 0 | S-03 | R-19 |
| X-13 | S-03 | làm mới xong | threads > 0 | S-02 | R-19 |
| X-14 | S-03 | làm mới xong | threads = 0 | S-03 | R-19 |
| X-15 | S-02 | làm mới lỗi | trigger = button | S-06 | R-19, R-02 |
| X-16 | S-03 | làm mới lỗi | trigger = button | S-06 | R-19, R-02 |
| X-17 | S-02 | làm mới lỗi | trigger = timer | S-02 | R-19 |
| X-18 | S-03 | làm mới lỗi | trigger = timer | S-03 | R-19 |
| X-19 | S-06 | làm mới xong | threads > 0 | S-02 | R-19 |
| X-20 | S-06 | làm mới xong | threads = 0 | S-03 | R-19 |
| X-21 | S-06 | làm mới lỗi | | S-06 | R-19 |
| X-22 | S-06 | đổi view | | S-01 | R-01 |
| X-23 | S-05 | làm mới xong | | S-05 | R-19 |
| X-24 | S-05 | làm mới lỗi | trigger = timer | S-05 | R-19 |
| X-25 | S-05 | làm mới lỗi | trigger = button | S-06 | R-19, R-02 |

Các ô còn lại của lưới bị từ chối vì màn hình không có điều khiển đó: S-01 không có Thử lại, đổi view hay tải thêm; S-03 và S-04 không có tải thêm; S-02, S-03 và S-04 không có Thử lại; sau "tải xong" của S-01, các trạng thái khác không nhận thêm "tải xong"; S-01 và S-04 không có làm mới (chưa có danh sách để làm mới, S-04 đã có Thử lại); S-06 không có tải thêm (ở S-06 nút Load more và banner tải thêm không hiện, R-19). "Làm mới" ở S-06 là bấm nút "Try again" của banner hay nút "Làm mới", hay tự làm mới (R-19). Ở S-05, làm mới xong thì banner tải thêm và nút "Try again" của nó giữ nguyên ở cuối (X-23).

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Ở bề rộng 1280 khung ứng dụng là ba cột theo R-17: cột menu của Hộp thư có nút "Soạn thư" rồi năm view, ô "Tìm thư" nằm ở thanh trên; ở bề rộng 375 cột icon và cột menu ẩn, nút ☰ ở thanh trên mở ngăn kéo chứa ba ứng dụng và menu của Hộp thư, không còn thanh dưới năm view hay nút Soạn thư nổi | SRC-72#L18, SRC-72#L20, SRC-72#L21, SRC-72#L29, SRC-72#L31, SRC-78#L19 |
| R-02 | Danh sách thư hiện đúng một trong bốn trạng thái: skeleton năm dòng khi đang tải; câu giải thích ngắn theo view và không có nút nào ngoài nút "Làm mới" của R-19 khi rỗng; banner lỗi trên danh sách, giữ dữ liệu đã tải (các dòng thư hay câu giải thích khi rỗng) và có nút Thử lại khi lỗi; danh sách khi có thư (SRC-86#L21, SRC-86#L24 cho nút "Làm mới" và banner lỗi làm mới) | SRC-78#L59, SRC-78#L60, SRC-78#L61, SRC-86#L21, SRC-86#L24 |
| R-03 | Mỗi dòng thư cắt tiêu đề và snippet ở một dòng, hiện tối đa ba tên người gửi rồi "+N", và hiện thời gian theo cách của SPEC-3/R-07 | SRC-78#L62, SRC-78#L22 |
| R-04 | Giao diện dùng các token của SRC-78 ở chế độ sáng, và bộ màu "Chế độ tối" của SRC-78 khi giao diện là Tối theo R-18 (SRC-76#L16, SRC-76#L28), font Plus Jakarta Sans tải từ Google Fonts với phương án dự phòng system-ui, cỡ chữ thân không nhỏ hơn 14px | SRC-78#L34, SRC-78#L47, SRC-78#L49, SRC-78#L69, SRC-61#L26, SRC-76#L16, SRC-76#L28, SRC-78 |
| R-05 | Chữ và nền có độ tương phản tối thiểu 4.5:1 | SRC-78#L20 |
| R-06 | Mỗi màn hình dùng được ở bề rộng 375 và 1280 mà không phải cuộn ngang trang | SRC-78#L19 |
| R-07 | Màn hình hội thoại dùng cùng token và cùng bốn trạng thái tải, rỗng, lỗi, có nội dung của R-02 | SRC-78#L59, SRC-78#L61, SRC-27#L19 |
| R-08 | Nút Load more nằm cuối danh sách, mỗi trang 20 hội thoại | SRC-78#L29 |
| R-09 | Thanh phiên là thanh trên duy nhất của mọi màn hình sau đăng nhập của alias và admin (với màn alias trong khung ba cột, nó cũng là thanh trên của R-17: logo, nút ☰, ô tìm, nút tài khoản, SRC-72#L23, SRC-72#L41); thanh hiện logo InApps (ảnh tải thẳng từ https://inapps.net/wp-content/uploads/2026/08/inapps-logo.svg, chữ thay thế "InApps") thay cho chữ "Mail Alias" (SRC-50#L17, SRC-50#L21); bấm logo thì phiên alias về /inbox, phiên admin về /admin (SRC-50#L18, SRC-50#L24); rồi nút menu tài khoản gồm tên hiển thị và mũi tên "▾"; bấm nút thì mở menu thả xuống có ba mục theo thứ tự "Đổi mật khẩu" (tới /change-password), "Lịch sử bảo mật", "Đăng xuất", phiên alias có thêm mục "Chữ ký" (tới trang Cài đặt chữ ký) ngay sau "Đổi mật khẩu" (SRC-144#L44, SRC-146#L20), kèm hai nhóm chọn "Ngôn ngữ" và "Giao diện" của R-18 phía trên "Đăng xuất" (SRC-76#L34) (chữ #b91c1c theo token danger, có đường kẻ #e5e5e5 theo token border phía trên); bấm ra ngoài, nhấn Esc hay chọn một mục thì menu đóng; nút và các mục dùng được bằng bàn phím: Tab tới nút, Enter mở menu, Tab tới từng mục, Enter chọn mục (SRC-53#L17, SRC-53#L19, SRC-53#L21); trong lúc yêu cầu đăng xuất đang chờ, "Đăng xuất" bị khóa; phiên đang phải đổi mật khẩu (SPEC-1/R-14) vẫn có thanh phiên và menu ba mục, không có mục "Chữ ký" vì phiên đó chỉ được đổi mật khẩu, xem lịch sử bảo mật và đăng xuất, qua đó vẫn xem được lịch sử bảo mật và đăng xuất (SPEC-1/AC-60); dùng token của SRC-78; tên hiển thị dài bị cắt một dòng; không làm trang cuộn ngang ở 375 và 1280 | SRC-29#L16, SRC-78#L34, SRC-78#L19, SRC-50#L17, SRC-50#L18, SRC-50#L21, SRC-50#L24, SRC-53#L17, SRC-53#L19, SRC-53#L21, SRC-78#L43, SRC-78#L45, SRC-61#L26 |
| R-10 | Ở chế độ Sáng (chế độ Tối dùng token cùng tên của SRC-78), màn hình soạn thư nằm trong một thẻ nền #ffffff, viền #e5e5e5, bo góc 12px; mỗi nhãn nằm trên ô của nó; ô nhập và ô nội dung rộng bằng form, viền #e5e5e5, bo góc 8px, cao ít nhất 40px (ô nội dung ít nhất 240px), khi focus có viền #b8380f (token accent của SRC-78); khối tệp đính kèm có viền #e5e5e5 bo góc 8px; nút gửi nền #3f4040 chữ #ffffff bo góc 8px cao ít nhất 40px; không đổi chữ, trường hay hành vi của SPEC-3/R-10 | SRC-40#L16, SRC-40#L18, SRC-78#L34, SRC-78#L45, SRC-78#L52, SRC-78#L46, SRC-78#L55, SRC-78#L64, SRC-78#L63, SRC-61#L26 |
| R-11 | Bấm vào bất kỳ chỗ nào của một dòng thư (người gửi, tiêu đề, snippet, thời gian) mở hội thoại của dòng đó (SRC-41#L17, SRC-42#L17); nút "Chuyển vào Trash" trên dòng chỉ làm việc của nó, không mở hội thoại (ASM-02); tiêu đề không có kiểu link, cùng màu chữ với dòng (SRC-42#L24); dòng nhận tiêu điểm bằng Tab và mở hội thoại khi nhấn Enter (ASM-02) | SRC-41#L17, SRC-42#L17, SRC-42#L24, SRC-42#L26 |
| R-12 | Ô "Tìm thư" nằm ở thanh trên (R-17) là ô nhập: bấm vào là nhập được, không chuyển trang; nhấn Enter thì tìm theo SPEC-3/R-25; ô rỗng hoặc chỉ có dấu cách thì Enter không làm gì (SRC-42#L18, SRC-42#L29); kết quả hiện ở vùng nội dung với tiêu đề "Kết quả cho "<từ khóa>"", không có form tìm thứ hai, ô trên cùng giữ từ khóa (SRC-42#L19); bấm một view ở điều hướng thì về view đó và ô tìm trống (SRC-42#L20); ở bề rộng 375 ô "Tìm thư" nằm ở hàng thứ hai của thanh trên, ngay phía trên danh sách, rộng hết khung nhìn, hoạt động như ở 1280 (SRC-42#L21); kết quả dùng cùng bốn trạng thái của R-02 | SRC-41#L17, SRC-42#L18, SRC-42#L19, SRC-42#L20, SRC-42#L21, SRC-42#L29 |
| R-13 | Thư đang mở trong màn hội thoại có ba nút "Reply", "Reply all", "Forward" ở cuối nội dung thư, thay cho ba liên kết chữ dưới dòng "Ngày:"; "Reply" là nút chính (nền #3f4040, chữ #ffffff), "Reply all" và "Forward" là nút phụ; mỗi nút mở màn soạn thư đúng chế độ như liên kết cũ (SRC-43#L17, SRC-43#L22) | SRC-43#L17, SRC-43#L20, SRC-43#L22, SRC-78#L30, SRC-78#L40, SRC-61#L26 |
| R-14 | Đính kèm của thư đang mở hiện dưới nội dung, trên ba nút của R-13, với tiêu đề "Đính kèm (N)"; mỗi tệp là một thẻ viền #e5e5e5 bo góc 12px có biểu tượng theo loại tệp (PDF, ảnh, tài liệu, khác), tên tệp, kích thước và nút "Tải về"; bấm nút hay bấm cả thẻ đều tải tệp về theo SPEC-3/R-20; các thẻ xếp thành lưới và ở bề rộng 375 không vượt khung nhìn (SRC-46#L17, SRC-46#L19, SRC-46#L21); tải lỗi thì hiện "Không tải được tệp. Hãy thử lại." màu #b91c1c trong thẻ đó (ASM-03) | SRC-46#L17, SRC-46#L19, SRC-46#L21, SRC-78#L52, SRC-61#L26 |
| R-15 | Các nút thao tác ở thanh trên màn hội thoại (Mark unread, Chuyển vào Trash, Restore, Not spam, Chuyển về Inbox) và trên dòng thư là nút icon: chỉ có icon SVG nội tuyến, nét 2px, cỡ 18px, cùng màu chữ, không thêm thư viện; di chuột hiện tên nút và trình đọc màn hình đọc tên nút (SRC-47#L17, SRC-47#L21, SRC-47#L27); nút "Reply", "Reply all", "Forward" giữ chữ như R-13 (SRC-47#L21) | SRC-47#L17, SRC-47#L21, SRC-47#L27 |
| R-16 | Trong thư đang mở, một đường kẻ mảnh #e5e5e5 (chế độ Sáng; token border ở chế độ Tối) tách nội dung thư với phần cuối (đính kèm của R-14 rồi nút của R-13), phần cuối cách nội dung 24px; hàng nút cách phần đính kèm 16px; các nút cách nhau 8px (SRC-47#L18, SRC-47#L24) | SRC-47#L18, SRC-47#L24, SRC-61#L26 |
| R-17 | Mọi màn hình alias sau đăng nhập (Hộp thư kể cả soạn thư và hội thoại, Lịch, Drive, Đổi mật khẩu, Lịch sử bảo mật) dùng chung bố cục ba cột; phiên mật khẩu tạm đang bị buộc đổi (SPEC-1/R-14) chỉ có thanh trên, không có cột icon và cột menu; admin giữ khung quản trị riêng của SPEC-6 (SRC-72#L39, SRC-72#L41). Cột 1 rộng 72px chỉ có ba mục Hộp thư, Lịch, Drive, mỗi mục là icon lucide 24px với nhãn nhỏ bên dưới và tên khi di chuột; cột 2 rộng 256px là menu của ứng dụng đang mở với nút tạo ở đầu ("Soạn thư" rồi năm view của Hộp thư; chỉ nút "Tạo sự kiện" ở Lịch; "New" rồi My Drive, Recent, Starred, Trash ở Drive, thanh dung lượng của SPEC-9/R-09 nằm cuối cột 2); ở Đổi mật khẩu và Lịch sử bảo mật cột 2 là menu của Hộp thư; mục đang mở ở cột 1 và mục đang chọn ở cột 2 nền #fff4ed chữ #9a3412 ở chế độ Sáng, token accent-soft và accent-soft-text của SRC-78 ở chế độ Tối (SRC-72#L43, SRC-72#L45); hai dòng điều hướng "nav w375" và "nav w1280" cũ của SRC-62 nay là SRC-78#L58, SRC-78#L65 và khớp quy tắc này; cột 3 là nội dung, khối thông báo đặt lại mật khẩu (SPEC-7/R-05) nằm đầu cột 3 ngay dưới thanh trên; thanh trên là thanh phiên của R-09 (SRC-72#L23, SRC-72#L25, SRC-72#L27): logo InApps, nút ☰ (ở mép phải cột menu khi cột menu hiện, ngay bên phải logo khi thu gọn; SRC-73#L22, SRC-74#L18, SRC-74#L21), ô tìm của ứng dụng đang mở (Hộp thư: ô "Tìm thư" theo R-12; Drive: ô tìm sẵn có của SPEC-9, phím `/` của SPEC-9/R-21 vẫn đưa tiêu điểm vào ô; Lịch, Đổi mật khẩu, Lịch sử bảo mật: không có ô) và nút menu tài khoản; ở bề rộng 1280 nút ☰ ẩn hoặc hiện cột 2 (ẩn cả thanh dung lượng), trạng thái này giữ khi đổi view hay đổi ứng dụng và không cần giữ qua lần tải lại trang (SRC-72#L33, SRC-72#L35); nút ☰ có `aria-expanded` theo trạng thái; ở bề rộng 375 cột 1 và cột 2 ẩn, ô tìm nằm ở hàng thứ hai của thanh trên, nút ☰ mở ngăn kéo chứa ba ứng dụng và menu của ứng dụng đang mở, tiêu điểm vào ngăn kéo khi mở và trả về nút ☰ khi đóng; ngăn kéo đóng khi chọn bất kỳ mục nào (ứng dụng, view, nút tạo), khi nhấn Escape hay bấm lớp phủ (SRC-72#L29, SRC-72#L31); chữ của nút và mục giữ như hiện có, không thêm chức năng mới | SRC-72#L18, SRC-72#L20, SRC-72#L21, SRC-72#L22, SRC-72#L23, SRC-72#L25, SRC-72#L27, SRC-72#L29, SRC-72#L31, SRC-72#L33, SRC-72#L35, SRC-72#L39, SRC-72#L41, SRC-72#L43, SRC-72#L45 |
| R-18 | Menu tài khoản ở thanh trên, của alias và của admin, có thêm hai nhóm chọn: "Ngôn ngữ" với Tiếng Việt và English (mặc định Tiếng Việt), và "Giao diện" với Sáng, Tối và Theo hệ thống (mặc định Theo hệ thống, theo cài đặt sáng hay tối của máy) (SRC-76#L16, SRC-76#L26, SRC-76#L28, SRC-76#L32, SRC-76#L34); mục đang chọn có dấu chọn; lựa chọn lưu trên trình duyệt đó, không lưu trên server và không theo tài khoản; trình duyệt chặn lưu thì dùng mặc định và vẫn đổi được trong phiên đó; đổi ở một tab thì các tab khác của cùng trình duyệt áp theo; khi đang Theo hệ thống mà máy đổi sáng hay tối thì giao diện đổi theo ngay (SRC-76#L28, SRC-76#L32, SRC-76#L34); đổi lựa chọn thì áp ngay, không tải lại trang, không mất thư đang soạn và không đóng hộp thoại đang mở; mọi màn web (alias, admin, đăng nhập, đổi mật khẩu kể cả khi bị buộc đổi) theo lựa chọn đã lưu; trang đăng nhập dùng lựa chọn đã lưu trên trình duyệt đó hay mặc định; thuộc tính `lang` của trang là `vi` hay `en` theo ngôn ngữ (SRC-76#L32, SRC-76#L34); khi chọn English mọi chữ giao diện dùng bản dịch đã duyệt (SRC-77), tên thứ và tên tháng bằng tiếng Anh, ngày giữ dạng dd/mm hay dd/mm/yyyy (SRC-76#L36, SRC-76#L38), thông báo lỗi có mã từ server hiện bằng chữ của ngôn ngữ đang chọn; nội dung thư, tiêu đề thư, tên tệp, tên sự kiện, tên hub, địa chỉ, tên hiển thị và mọi dữ liệu người dùng không dịch (SRC-76#L32, SRC-76#L34); chữ tiếng Việt của SPEC-6/R-07 và SPEC-7/R-07 giữ nguyên khi chọn Tiếng Việt (SRC-76#L22, SRC-76#L24); chế độ Tối dùng bộ màu "Chế độ tối" của SRC-78, nút chính nền #cf4416 (cam logo làm đậm) chữ #ffffff, tương phản chữ không dưới 4.5 (SRC-76#L40, SRC-76#L42, SRC-76#L46); chữ thân trên nền có tương phản không dưới 4.5 ở cả hai chế độ (SRC-78#L20, SRC-78) | SRC-76#L16, SRC-76#L20, SRC-76#L22, SRC-76#L24, SRC-76#L26, SRC-76#L28, SRC-76#L32, SRC-76#L34, SRC-76#L36, SRC-76#L38, SRC-76#L40, SRC-76#L42, SRC-77, SRC-78, SRC-78#L20 |
| R-19 | Ở năm view của danh sách thư (không gồm kết quả tìm của R-12), khi danh sách đã tải xong lần đầu (S-02, S-03, S-05, S-06), đầu danh sách có nút "Làm mới"; bấm thì tải lại trang đầu của view đang xem tại chỗ, không hiện skeleton, các dòng đang hiện vẫn ở đó cho tới khi có kết quả; trong lúc đang làm mới nút bị khóa (SRC-86#L18, SRC-86#L21, SRC-86#L28). Trang đang mở, tab đang hiện thì danh sách tự làm mới mỗi 5 phút kể từ lần làm mới hay lần tải gần nhất; tab bị ẩn thì không tự làm mới; tab hiện lại thì làm mới ngay rồi đếm lại 5 phút (SRC-86#L18, SRC-86#L22, SRC-86#L28). Kết quả làm mới thay 20 hội thoại của trang đầu; các hội thoại đã tải thêm bằng Load more (R-08) vẫn giữ ở dưới, bỏ dòng trùng với trang đầu mới, và nút Load more giữ con trỏ cũ; hội thoại vừa chuyển đi đang chờ Undo (SPEC-3/R-17) vẫn ẩn (SRC-86#L23, SRC-86#L28). Làm mới lỗi do tự làm mới thì giữ danh sách cũ, không hiện thông báo; do bấm "Làm mới" thì giữ danh sách cũ và hiện banner lỗi của R-02 có nút "Thử lại" phía trên danh sách (SRC-86#L24, SRC-86#L28). Đổi view hay tìm thư thì hủy lần làm mới đang chờ, kết quả đến muộn bị bỏ. Trong bảng chuyển trạng thái, trigger = button là làm mới do bấm "Làm mới" hay "Thử lại" của banner làm mới, trigger = timer là tự làm mới | SRC-86#L18, SRC-86#L21, SRC-86#L22, SRC-86#L23, SRC-86#L24, SRC-86#L28 |
| R-20 | Mọi thư lời mời mà lời mời chưa bị người tổ chức hủy (alias trả lời No vẫn tính): mỗi dòng ATTACH trong tệp lịch của chính thư đó có link hợp lệ theo SPEC-8/R-27 (link https host drive.google.com hoặc docs.google.com) là một chip ở cột phải của thẻ lời mời (SPEC-8/R-25), theo thứ tự trong tệp lịch, kể cả khi sự kiện chưa có trên lịch alias; tệp trùng cả tên và link chỉ có một chip, cùng tên khác link là hai chip; chip có biểu tượng theo loại và tên (tệp không có tên thì hiện link làm tên), tên dài cắt bằng dấu ba chấm trong chip, tên hiện dạng văn bản thuần (SPEC-8/R-16); bấm chip mở link trong tab mới không có referrer, app không tải nội dung tệp (SPEC-8/R-27); các tệp này không nằm trong khu "Đính kèm (N)" của R-14, khu đó chỉ có đính kèm thật của thư (kể cả invite.ics, gộp theo R-21) và không hiện khi thư không có đính kèm thật, như R-14; mở thư không tự đồng bộ lịch; thư hủy (METHOD:CANCEL) hoặc sự kiện trên lịch đã bị hủy thì thẻ không có chip; đọc lịch lỗi thì vẫn hiện chip từ thư | SRC-87#L17, SRC-88#L21, SRC-89#L18, SRC-89#L27, SRC-93#L18, SRC-93#L21, SRC-93#L24, SRC-94#L22, SRC-95#L34, SRC-95#L35, SRC-95#L39, SRC-96#L18, SRC-97#L24, SRC-98#L16, SRC-98#L19, SRC-99#L18 |
| R-21 | Trong mọi thư, các phần lịch (loại text/calendar, application/ics, hoặc tên tệp đuôi .ics) có cùng tên tệp và nội dung tệp (sau khi giải mã truyền tải) giống hệt từng byte chỉ hiện một thẻ trong khu "Đính kèm (N)" và chỉ tính một lần vào N; thẻ đó tải về phần loại text/calendar nếu có, không thì phần gặp trước khi duyệt cây MIME của thư từ trên xuống; tải lỗi thì thẻ hiện lỗi như R-14, không tự chuyển sang phần còn lại; phần lịch khác tên hoặc khác nội dung, kể cả cùng tên và cùng kích thước, vẫn là thẻ riêng | SRC-90#L18, SRC-90#L19, SRC-90#L39, SRC-91#L16, SRC-92#L16, SRC-93#L24 |

<!-- decision: R-02 -->
| C: Lần tải đầu đã xong | C: Lần tải đầu lỗi | C: Lần làm mới bấm tay gần nhất lỗi | C: Số hội thoại đã tải > 0 | A: Danh sách hiện |
| --- | --- | --- | --- | --- |
| N | - | - | - | skeleton năm dòng |
| Y | Y | - | - | banner lỗi và nút Thử lại, không có dòng thư |
| Y | N | N | N | câu giải thích ngắn theo view, chỉ có nút "Làm mới" |
| Y | N | N | Y | các dòng thư |
| Y | N | Y | N | banner lỗi và nút Thử lại phía trên câu giải thích theo view |
| Y | N | Y | Y | banner lỗi và nút Thử lại phía trên các dòng thư đã có |

## 6. Permissions

| Code | Action | BRIEF-1/A-01 Alias user | BRIEF-1/A-02 Admin |
| --- | --- | --- | --- |
| P-01 | Thấy khung ứng dụng mail và năm view | Y | N |
| P-02 | Thấy thanh phiên | Y | Y |

## 7. Flows

### F-01 Mở một view

1. Alias đăng nhập và thấy khung ứng dụng với Inbox đang chọn (R-01).
2. Danh sách hiện skeleton (S-01, R-02).
3. Có thư thì danh sách hiện các dòng (X-01, R-03); không có thì hiện câu giải thích theo view (X-02).
4. Tải lỗi thì hiện banner lỗi, alias bấm Thử lại để tải lại (X-03, X-04).
5. Alias bấm view khác ở cột menu (hay trong ngăn kéo ở 375) thì quay về bước 2 (X-05, X-06, X-10, R-17).
6. Còn hơn 20 hội thoại thì alias bấm Load more ở cuối danh sách (R-08); lỗi khi tải thêm thì giữ các dòng đã tải và hiện banner lỗi, bấm Thử lại để tải tiếp (X-07, X-08); đổi view trong lúc đó thì quay về bước 2 (X-09).
7. Alias bấm "Làm mới" ở đầu danh sách, hoặc chờ lần tự làm mới 5 phút, thì trang đầu cập nhật tại chỗ (R-19, X-11 đến X-24).

### F-03 Tìm thư

1. Alias bấm vào ô "Tìm thư" ở trên cùng, gõ từ khóa và nhấn Enter (R-12).
2. Vùng nội dung hiện "Kết quả cho "<từ khóa>"" và các thư tìm được, theo bốn trạng thái của R-02 (R-12).
3. Alias bấm một view ở điều hướng thì về view đó và ô tìm trống (R-12).

### F-02 Mở một hội thoại

1. Alias bấm vào bất kỳ chỗ nào của một dòng thư, hoặc nhấn Enter khi dòng đang có tiêu điểm (R-11); màn hình hội thoại hiện skeleton rồi các thư (R-07).
2. Tải lỗi thì hiện banner lỗi có nút Thử lại (R-07).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |
| AC-01 | Alias đăng nhập, màn hình rộng 1280 | Mở /mail | Cột menu hiện nút Soạn thư rồi năm view đúng thứ tự Inbox, Sent, Spam, Trash, Imported với Inbox đang chọn; ô tìm kiếm ở thanh trên; không có thanh dưới | R-01, P-01, F-01 |
| AC-02 | Alias đăng nhập, màn hình rộng 375 | Mở /mail | Không có thanh dưới, nút Soạn thư nổi hay cột menu; bấm ☰ thì ngăn kéo hiện nút Soạn thư rồi năm view đúng thứ tự trên với Inbox đang chọn | R-01, F-01 |
| AC-03 | Khung mail đang hiện với phiên admin và API mail trả 403 (lưới an toàn của SPEC-3/R-29) | Khung nhận 403 | Trang hiện "Tài khoản admin không có hộp thư." và không có cột icon, cột menu hay nút Soạn thư | P-01 |
| AC-04 | API trả lời chậm, Inbox có 3 hội thoại | Mở /mail | Hiện đúng 5 dòng skeleton; khi API trả lời, skeleton biến mất và hiện 3 dòng thư | R-02, X-01, F-01 |
| AC-05 | Inbox có 0 hội thoại | Mở /mail | Hiện một câu giải thích riêng của Inbox, không có dòng thư và không có nút nào trong vùng danh sách ngoài nút "Làm mới" | R-02, X-02, F-01 |
| AC-06 | API trả lỗi ở lần tải đầu | Mở /mail | Hiện banner lỗi có nút "Try again" phía trên danh sách và 0 dòng thư | R-02, X-03, F-01 |
| AC-07 | Đang ở banner lỗi của AC-06, API đã hồi phục và có 3 hội thoại | Bấm "Try again" | Hiện 5 dòng skeleton rồi 3 dòng thư; banner biến mất | R-02, X-04, F-01 |
| AC-08 | Inbox có 21 hội thoại, đã tải 20 | Bấm Load more nhưng API trả lỗi | 20 dòng đã tải vẫn hiện; banner lỗi có nút "Try again" hiện ngay dưới các dòng đó, thay chỗ của nút Load more (không có nút Load more riêng) | R-02, R-08, X-07, F-01 |
| AC-09 | Đang ở trạng thái của AC-08, API đã hồi phục | Bấm "Try again" | Hiện 21 dòng thư, banner biến mất, nút Load more không còn | R-02, X-08, F-01 |
| AC-10 | Danh sách đang ở một trong S-02, S-03, S-04, S-05 | Bấm Sent ở sidebar (1280) hoặc thanh dưới (375) | Danh sách hiện 5 dòng skeleton rồi dữ liệu của Sent; mục Sent đang chọn | R-01, X-05, X-06, X-09, X-10, F-01 |
| AC-11 | Một hội thoại có tiêu đề 200 ký tự, snippet 300 ký tự và 5 người gửi | Mở Inbox | Tiêu đề và snippet mỗi cái chiếm đúng một dòng và bị cắt; hiện tên 3 người gửi rồi "+2" | R-03, DF-01 |
| AC-12 | Inbox có 21 hội thoại | Mở /mail | Hiện 20 dòng thư và nút Load more ở cuối danh sách; bấm Load more hiện 21 dòng và nút biến mất | R-08, F-01 |
| AC-13 | Mọi view ở bề rộng 375 và 1280, chế độ Sáng | Mở từng view | Nền #ffffff, chữ #2b2c2c, màu nhấn #b8380f, font Plus Jakarta Sans, cỡ chữ thân không nhỏ hơn 14px; đã chọn Sáng thì vẫn sáng khi hệ điều hành đặt chế độ tối | R-04 |
| AC-14 | Mọi view ở bề rộng 375 và 1280, chế độ Sáng | Đo chữ chính #2b2c2c và chữ phụ #5c5d5d trên nền #ffffff | Tỷ lệ tương phản của cả hai không thấp hơn 4.5:1 | R-05, N-01 |
| AC-15 | Mọi view ở bề rộng 375 và 1280, danh sách có dòng tiêu đề 200 ký tự | Mở từng view | Chiều rộng cuộn của trang không lớn hơn chiều rộng khung nhìn | R-06, N-02 |
| AC-16 | Một hội thoại có 3 thư, đang tải, rồi API lỗi, rồi hồi phục | Mở hội thoại | Hiện skeleton khi tải, banner lỗi có nút "Try again" khi lỗi, và 3 thư dùng cùng token của AC-13 khi có nội dung | R-07, F-02 |
| AC-17 | Một hội thoại có đúng 3 người gửi, một hội thoại khác có 4 người gửi | Mở Inbox | Hội thoại 3 người hiện 3 tên và không có "+N"; hội thoại 4 người hiện 3 tên rồi "+1" | R-03 |
| AC-18 | Alias vào /mail, chế độ Sáng | Mở trang | Không có chữ nào dùng cặp màu dưới 4.5:1: chữ #94a3b8 trên nền #ffffff (2.56:1) không xuất hiện ở bất kỳ view nào | R-05, N-01 |
| AC-19 | Phiên admin ở bề rộng 375 và 1280 | Mở /mail | Trang chuyển về /admin; không có cột menu, ngăn kéo thư hay nút Soạn thư | P-01, R-01 |
| AC-20 | Alias "Nguyen An" đăng nhập, màn hình rộng 1280 | Mở /inbox | Thanh phiên là hàng trên cùng của trang và là thanh trên duy nhất: bên trái logo InApps có chữ thay thế "InApps" rồi nút ☰, bên phải nút "Nguyen An ▾"; không có liên kết "Lịch sử bảo mật" hay nút "Đăng xuất" hiện trực tiếp trên thanh; nền #ffffff, viền dưới #e5e5e5 | R-09, P-02, T-06 |
| AC-21 | Alias có tên hiển thị 80 ký tự, màn hình rộng 375 rồi 1280 | Mở /inbox rồi bấm nút menu tài khoản | Tên hiển thị trên nút bị cắt một dòng và "▾" vẫn nằm trong thanh; menu mở, bốn mục ("Đổi mật khẩu", "Chữ ký", "Lịch sử bảo mật", "Đăng xuất") thấy được và bấm được, không vượt khung nhìn; chiều rộng cuộn của trang không lớn hơn chiều rộng khung nhìn | R-09 |
| AC-22 | Phiên admin "Quản trị" ở bề rộng 375 và 1280 | Mở /admin rồi bấm nút menu tài khoản | Cùng thanh phiên với nút "Quản trị ▾"; menu có đúng ba mục theo thứ tự "Đổi mật khẩu", "Lịch sử bảo mật", "Đăng xuất", cùng màu và cùng đích như của alias (AC-45) | R-09, P-02 |
| AC-23 | Alias đăng nhập; API đăng xuất trả lời chậm rồi trả 500 | Mở menu tài khoản, bấm "Đăng xuất"; trong lúc chờ mở lại menu | Trong lúc chờ, "Đăng xuất" trong menu bị khóa; sau khi API trả 500 vẫn ở trang hiện tại, menu đóng, hiện thông báo "Không đăng xuất được. Hãy thử lại." ngay dưới thanh phiên; mở lại menu thì "Đăng xuất" bấm được | R-09 |
| AC-24 | Alias đăng nhập, màn hình rộng 1280, chế độ Sáng | Mở /mail/compose | Form nằm trong thẻ nền #ffffff, viền #e5e5e5, bo góc 12px; mỗi nhãn To, Cc, Bcc, Tiêu đề, Nội dung nằm phía trên ô của nó; các ô rộng bằng form, viền #e5e5e5, bo góc 8px, cao ít nhất 40px; ô Nội dung cao ít nhất 240px | R-10, T-07 |
| AC-25 | Alias ở /mail/compose, màn hình rộng 1280, chế độ Sáng | Bấm vào ô Tiêu đề | Viền ô thành #b8380f | R-10 |
| AC-26 | Alias ở /mail/compose, màn hình rộng 1280, chế độ Sáng | Mở trang | Khối tệp đính kèm có viền #e5e5e5 bo góc 8px; nút "Send" nền #3f4040, chữ #ffffff, bo góc 8px, cao ít nhất 40px | R-10 |
| AC-27 | Alias ở /mail/compose, màn hình rộng 375 | Mở trang | Các ô rộng bằng form; chiều rộng cuộn của trang không lớn hơn chiều rộng khung nhìn | R-10, R-06, N-02 |
| AC-28 | Inbox có hội thoại "Re: Kiem tra thu den" | Bấm vào chữ người gửi của dòng; lần khác bấm vào snippet; lần khác bấm vào thời gian | Mỗi lần màn hình hội thoại "Re: Kiem tra thu den" mở | R-11, F-02 |
| AC-29 | Inbox có một hội thoại | Bấm "Chuyển vào Trash" trên dòng | Không mở hội thoại; vẫn ở Inbox | R-11 |
| AC-30 | Inbox có một hội thoại, màn hình rộng 1280 | Xem tiêu đề dòng; rồi Tab tới dòng và nhấn Enter | Tiêu đề không gạch chân và cùng màu chữ #2b2c2c của dòng; nhấn Enter mở hội thoại | R-11, F-02 |
| AC-31 | Alias ở Inbox, màn hình rộng 1280 rồi 375 | Bấm vào ô "Tìm thư" ở trên cùng và gõ "kiem tra" rồi nhấn Enter | Không chuyển trang trước khi nhấn Enter; sau Enter vùng nội dung hiện "Kết quả cho "kiem tra"" và các thư tìm được; không có ô "Từ khóa tìm" hay nút "Tìm" thứ hai; ô trên cùng vẫn là "kiem tra" | R-12, F-03 |
| AC-32 | Alias ở Inbox | Nhấn Enter trong ô "Tìm thư" khi ô rỗng, rồi khi ô chỉ có ba dấu cách | Không gọi API tìm; vẫn ở Inbox | R-12 |
| AC-33 | Đang xem kết quả cho "kiem tra" | Bấm "Sent" ở điều hướng | Hiện view Sent; ô "Tìm thư" trống | R-12, F-03 |
| AC-34 | API tìm trả lời chậm rồi trả 0 thư; lần khác trả lỗi | Tìm "zzz" | Hiện skeleton rồi câu giải thích không có kết quả; lần lỗi hiện banner lỗi có nút "Try again" | R-12, R-02, F-03 |
| AC-35 | Hội thoại có một thư đang mở, màn hình rộng 1280 rồi 375 | Mở hội thoại | Ba nút "Reply", "Reply all", "Forward" nằm dưới phần nội dung thư, không còn liên kết chữ dưới dòng "Ngày:"; "Reply" nền #3f4040 chữ #ffffff; ở 375 ba nút nằm trong khung nhìn | R-13, R-06 |
| AC-36 | Hội thoại có thư id "m1" đang mở | Bấm "Reply", rồi quay lại và bấm "Reply all", rồi "Forward" | Lần lượt mở màn soạn thư của "m1" ở chế độ reply, replyAll, forward | R-13 |
| AC-37 | Thư đang mở có đính kèm "Dặn dò trước khi khám.pdf" 261,5 KB và "anh.png" 12 KB, màn hình rộng 1280 rồi 375 | Mở hội thoại | Dưới nội dung và trên nút "Reply" có tiêu đề "Đính kèm (2)" và hai thẻ: thẻ PDF có biểu tượng PDF, tên, "261,5 KB" và nút "Tải về"; thẻ ảnh có biểu tượng ảnh; ở 375 hai thẻ không vượt khung nhìn | R-14, R-06 |
| AC-38 | Thư đang mở có đính kèm "Dặn dò trước khi khám.pdf" | Bấm "Tải về"; lần khác bấm vào tên tệp trên thẻ | Mỗi lần trình duyệt tải về tệp tên "Dặn dò trước khi khám.pdf" | R-14 |
| AC-39 | Thư đang mở có một đính kèm; API cấp link tải trả lỗi | Bấm "Tải về" | Thẻ hiện "Không tải được tệp. Hãy thử lại." màu #b91c1c; không có tệp nào được tải | R-14 |
| AC-40 | Màn hội thoại ở view Inbox, màn hình rộng 1280 rồi 375 | Mở hội thoại; di chuột lên nút đầu của thanh trên | Thanh trên có hai nút icon, mỗi nút có tên truy cập "Mark unread" và "Chuyển vào Trash", không có chữ hiển thị trên nút; di chuột hiện "Mark unread"; icon cao 18px | R-15 |
| AC-41 | Inbox có một hội thoại; Spam có một hội thoại | Mở Inbox rồi Spam | Mỗi dòng có nút icon thay cho chữ: ở Inbox nút tên "Chuyển vào Trash"; ở Spam hai nút tên "Not spam" và "Chuyển vào Trash"; bấm nút vẫn làm đúng thao tác cũ và không mở hội thoại | R-15, R-11 |
| AC-42 | Thư đang mở có nội dung và một đính kèm | Mở hội thoại | Giữa nội dung và tiêu đề "Đính kèm (1)" có đường kẻ màu #e5e5e5 và hai phần cách nhau không dưới 24px; thẻ tệp và nút "Reply" cách nhau không dưới 16px; "Reply", "Reply all", "Forward" cách nhau 8px | R-16 |
| AC-43 | Thư đang mở không có đính kèm | Mở hội thoại | Đường kẻ nằm giữa nội dung và hàng nút "Reply", hai phần cách nhau không dưới 24px | R-16 |
| AC-44 | Alias đang ở /mail/sent; lần khác phiên admin đang ở /admin/hubs | Bấm logo InApps ở thanh phiên | Alias về /inbox; admin về /admin; ảnh logo có nguồn https://inapps.net/wp-content/uploads/2026/08/inapps-logo.svg | R-09 |
| AC-45 | Alias đăng nhập ở /inbox, chế độ Sáng | Bấm nút menu tài khoản | Menu mở với bốn mục theo thứ tự "Đổi mật khẩu", "Chữ ký", "Lịch sử bảo mật", "Đăng xuất" và hai nhóm "Ngôn ngữ", "Giao diện" phía trên "Đăng xuất"; "Đăng xuất" chữ #b91c1c và có đường kẻ #e5e5e5 phía trên; bấm "Đổi mật khẩu" thì tới /change-password và menu đóng; mở lại và bấm "Lịch sử bảo mật" thì tới /security-history và menu đóng | R-09 |
| AC-46 | Menu tài khoản đang mở | Bấm ra vùng ngoài menu; mở lại rồi nhấn Esc; dùng Tab tới nút menu, nhấn Enter, Tab tới "Đăng xuất" rồi nhấn Enter | Sau khi bấm ra ngoài menu đóng; sau Esc menu đóng; Enter trên nút thì menu mở; Enter trên "Đăng xuất" thì gọi đăng xuất | R-09 |
| AC-47 | Alias có mật khẩu tạm vừa đăng nhập, đang ở /change-password (SPEC-1/R-14) | Mở menu tài khoản, bấm "Lịch sử bảo mật"; mở menu, bấm "Đăng xuất" | Menu có ba mục và hai nhóm "Ngôn ngữ", "Giao diện"; "Lịch sử bảo mật" tới /security-history; "Đăng xuất" đưa về trang đăng nhập | R-09 |
| AC-48 | Alias đăng nhập, màn hình rộng 1280, chế độ Sáng | Mở /inbox | Từ trái sang: cột icon rộng 72px có ba mục Hộp thư, Lịch, Drive, mỗi mục icon 24px có nhãn nhỏ bên dưới và tên khi di chuột, Hộp thư nền #fff4ed chữ #9a3412; cột menu rộng 256px có nút "Soạn thư" rồi năm view Inbox, Sent, Spam, Trash, Imported, Inbox nền #fff4ed chữ #9a3412; cột nội dung là danh sách Inbox; một thanh trên duy nhất có logo InApps, nút ☰, ô "Tìm thư" và nút menu tài khoản | R-17, R-01, R-09 |
| AC-49 | Alias ở /inbox, màn hình rộng 1280 | Bấm icon Lịch ở cột icon; rồi bấm icon Drive | Ở Lịch cột menu chỉ có nút "Tạo sự kiện" và thanh trên không có ô tìm; ở Drive cột menu có nút "New" rồi My Drive, Recent, Starred, Trash và thanh dung lượng ở cuối, thanh trên có ô tìm của Drive; nhấn `/` thì tiêu điểm vào ô tìm Drive | R-17 |
| AC-54 | Alias ở /inbox, màn hình rộng 1280, đã bấm ☰ để ẩn cột menu | Bấm view Sent qua cột icon Hộp thư, rồi bấm icon Drive; sau đó tải lại trang | Cột menu vẫn ẩn sau khi đổi view và đổi ứng dụng (cả thanh dung lượng ẩn); nút ☰ có aria-expanded="false"; sau khi tải lại trang cột menu có thể hiện lại | R-17 |
| AC-55 | Alias ở /inbox, màn hình rộng 375 | Bấm ☰; nhấn Escape; bấm ☰ rồi bấm lớp phủ; bấm ☰ rồi bấm "Soạn thư"; bấm ☰ rồi bấm icon Lịch | Khi mở, tiêu điểm vào ngăn kéo và ☰ có aria-expanded="true"; mỗi lần Escape, bấm lớp phủ, bấm "Soạn thư" hay bấm icon Lịch thì ngăn kéo đóng và tiêu điểm trả về nút ☰; "Soạn thư" mở màn soạn thư, icon Lịch mở Lịch | R-17 |
| AC-56 | Alias tên hiển thị dài 80 ký tự, màn hình rộng 375 | Mở /inbox, rồi mở /drive | Thanh trên có logo, ☰ và nút tài khoản (tên cắt một dòng) ở hàng đầu, ô "Tìm thư" (ở Drive là ô tìm Drive) ở hàng thứ hai rộng hết khung nhìn; trang không cuộn ngang | R-17, R-12, R-09, R-06 |
| AC-57 | Phiên mật khẩu tạm đang bị buộc đổi (SPEC-1/R-14), màn hình rộng 1280 và 375 | Mở /change-password | Chỉ có thanh trên với logo và nút tài khoản; không có nút ☰, cột icon, cột menu hay ô tìm | R-17 |
| AC-58 | Alias có 2 thông báo đặt lại mật khẩu, màn hình rộng 1280 | Mở /security-history | Khung ba cột với cột menu của Hộp thư; khối thông báo nằm đầu cột nội dung ngay dưới thanh trên; thanh trên không có ô tìm | R-17 |
| AC-50 | Alias ở /inbox, màn hình rộng 1280, cột menu đang hiện | Bấm nút ☰ ở thanh trên; bấm lần nữa | Lần đầu cột menu ẩn, cột icon và nội dung vẫn hiện, nội dung rộng ra; lần sau cột menu hiện lại | R-17 |
| AC-51 | Alias đăng nhập, màn hình rộng 375 | Mở /inbox | Không thấy cột icon, cột menu, thanh dưới năm view hay nút Soạn thư nổi; thanh trên có logo, nút ☰ và ô "Tìm thư"; danh sách chiếm hết bề rộng, không cuộn ngang | R-01, R-17, R-06 |
| AC-52 | Alias ở /inbox, màn hình rộng 375 | Bấm nút ☰; bấm "Sent" trong ngăn kéo | Ngăn kéo mở với ba ứng dụng Hộp thư, Lịch, Drive và menu của Hộp thư (nút "Soạn thư", năm view); sau khi bấm "Sent" ngăn kéo đóng và hiện view Sent | R-01, R-17 |
| AC-53 | Alias ở /calendar, màn hình rộng 1280 rồi 375 | Mở trang | Ở cả hai bề rộng thanh trên không có ô tìm kiếm | R-17 |
| AC-61 | Trình duyệt chưa lưu lựa chọn nào, máy đặt chế độ sáng; alias ở /inbox, rộng 1280 | Mở menu tài khoản | Menu có nhóm "Ngôn ngữ" với Tiếng Việt (đang chọn) và English, nhóm "Giao diện" với Sáng, Tối, Theo hệ thống (đang chọn); nút tạo ở cột menu là "Soạn thư"; nền trang #f7f7f7 | R-18 |
| AC-62 | Alias ở /inbox đang soạn dở một thư có tiêu đề "Báo cáo" | Chọn English ở menu tài khoản | Không tải lại trang; nút tạo thành "Compose", ô tìm có chữ gợi ý "Search mail", menu tài khoản có "Change password", "Signature", "Security history", "Sign out"; thư đang soạn vẫn giữ tiêu đề "Báo cáo" | R-18 |
| AC-63 | Đã chọn English ở AC-62 | Tải lại trang, rồi đăng xuất và mở /login | Sau khi tải lại vẫn là English; trang đăng nhập có tiêu đề "Sign in" và nút "Sign in" | R-18 |
| AC-64 | Đã chọn English; danh sách có thư tiêu đề "Họp giao ban" nhận lúc 9 giờ hôm trước, một tệp Drive tên "bao-cao-q3.pdf" | Mở /inbox rồi /drive | Tiêu đề thư vẫn là "Họp giao ban", tên tệp vẫn là "bao-cao-q3.pdf"; nhãn thời gian và tên cột hiện bằng tiếng Anh; không còn chữ tiếng Việt nào của giao diện | R-18 |
| AC-65 | Trình duyệt chưa lưu lựa chọn nào, máy đặt chế độ tối; alias ở /inbox, rộng 1280 rồi 375 | Mở trang | Nền trang #141515, nền thẻ danh sách #1f2020, chữ #e8e6e3; tương phản chữ trên nền không dưới 4.5 ở mọi chữ thân; logo InApps hiện đủ | R-18 |
| AC-66 | Máy đặt chế độ tối; alias đã chọn "Sáng" ở menu tài khoản | Tải lại trang | Nền trang #f7f7f7 theo lựa chọn đã lưu, không theo máy; chọn "Theo hệ thống" thì nền thành #141515 ngay, không tải lại | R-18 |
| AC-67 | Admin đăng nhập, đã chọn English và Tối | Mở trang Tài khoản của quản trị | Tiêu đề "Accounts", nút "Create alias", nền trang #141515 | R-18 |
| AC-68 | Trình duyệt chặn localStorage; alias ở /inbox | Chọn English rồi Tối ở menu tài khoản; sau đó tải lại trang | Trước khi tải lại: chữ English, nền #141515, không có thông báo lỗi; sau khi tải lại: về mặc định Tiếng Việt và Theo hệ thống | R-18 |
| AC-69 | Alias ở /calendar, đang mở form "Sự kiện mới" đã nhập tiêu đề "Họp nhóm" | Chọn English rồi Tối ở menu tài khoản | Form vẫn mở, tiêu đề vẫn "Họp nhóm", nhãn form thành "New event", "Title", nền form theo token surface tối #1f2020 | R-18 |
| AC-70 | Admin ở /admin | Mở menu tài khoản, chọn English | Menu có hai nhóm "Language" và "Theme"; trang đổi sang English ngay, không tải lại | R-18 |
| AC-71 | Trình duyệt chưa lưu lựa chọn nào, máy đặt chế độ tối | Mở /login | Nền trang #141515, thẻ đăng nhập nền #1f2020, chữ #e8e6e3; chữ tiêu đề "Đăng nhập" | R-18 |
| AC-72 | Phiên mật khẩu tạm bị buộc đổi, ở /change-password | Mở menu tài khoản | Menu có hai nhóm "Ngôn ngữ", "Giao diện"; chọn English thì nút thành "Change password" | R-18 |
| AC-73 | Đã chọn English; đăng nhập sai mật khẩu | Gửi form đăng nhập | Thông báo "Incorrect address or password." | R-18 |
| AC-74 | Đã chọn English; alias ở /calendar xem tuần có ngày 7/11/2026 | Mở trang | Tên thứ "Saturday" (hay dạng ngắn tiếng Anh), ngày hiện "07/11"; tiêu đề tháng "November 2026" | R-18 |
| AC-75 | Hai tab /inbox mở cùng trình duyệt, cả hai Tiếng Việt | Ở tab 1 chọn English | Tab 2 đổi sang English mà không phải tải lại | R-18 |
| AC-76 | Đang "Theo hệ thống", máy đặt chế độ sáng, alias ở /inbox | Máy đổi sang chế độ tối | Nền trang thành #141515 ngay, không tải lại | R-18 |
| AC-77 | Alias ở /inbox | Chọn English rồi chọn Tiếng Việt | Thuộc tính `lang` của trang lần lượt là `en` rồi `vi` | R-18 |
| AC-78 | Đã chọn English | Mở menu tài khoản | Nhóm giao diện có chữ "Light", "Dark", "System"; nhóm ngôn ngữ có "Tiếng Việt", "English" | R-18 |
| AC-79 | Chế độ Tối, alias ở /inbox | Đo nút "Compose" | Nút nền #cf4416, chữ #ffffff, tương phản chữ trên nền nút ≥ 4.5 | R-18 |
| AC-80 | Alias ở Inbox đã tải 3 hội thoại; server có thêm hội thoại mới "Thu moi" | Bấm "Làm mới" | Không hiện skeleton, 3 dòng cũ vẫn hiện trong lúc chờ và nút "Làm mới" bị khóa; khi API trả lời, "Thu moi" hiện ở đầu danh sách, nút mở lại | R-19, X-11, F-01 |
| AC-81 | Alias ở Inbox đã tải 3 hội thoại, tab đang hiện; server có thêm "Thu moi" | Chờ 5 phút không thao tác | Danh sách tự gọi API một lần và hiện "Thu moi" ở đầu, không hiện skeleton; sau 4 phút 59 giây chưa gọi | R-19, X-11 |
| AC-82 | Alias ở Inbox, tab bị ẩn | Tab ẩn 10 phút rồi hiện lại | Trong lúc ẩn không gọi API danh sách; khi tab hiện lại gọi đúng một lần ngay | R-19 |
| AC-83 | Inbox có 25 hội thoại, đã bấm Load more và đang hiện 25 dòng; server có thêm "Thu moi" | Bấm "Làm mới" | Hiện 26 dòng, "Thu moi" ở đầu, không dòng nào lặp, hội thoại thứ 20 và thứ 21 cũ đều còn; 5 dòng đã tải thêm vẫn còn | R-19, R-08 |
| AC-84 | Alias vừa chuyển hội thoại "A" vào Trash và Undo còn hiện; API vẫn trả "A" ở trang đầu | Bấm "Làm mới" | "A" không hiện lại; bấm Undo thì "A" trở lại | R-19 |
| AC-85 | Alias ở Inbox đã tải 3 hội thoại; API danh sách trả lỗi | Bấm "Làm mới" | 3 dòng vẫn hiện; banner lỗi có nút "Try again" hiện phía trên; API hồi phục, bấm "Try again" thì banner biến mất và danh sách cập nhật | R-19, R-02, X-15, X-19, F-01 |
| AC-86 | Alias ở Inbox đã tải 3 hội thoại; API danh sách trả lỗi | Chờ lần tự làm mới 5 phút | 3 dòng vẫn hiện, không có banner lỗi hay thông báo nào | R-19, X-17, F-01 |
| AC-87 | Inbox có 0 hội thoại, đang hiện câu giải thích; server có thêm "Thu moi" | Bấm "Làm mới" | Câu giải thích biến mất, hiện 1 dòng "Thu moi" | R-19, X-13 |
| AC-88 | Alias ở Inbox, API làm mới trả lời chậm | Bấm "Làm mới" rồi bấm Sent trước khi API trả lời | Hiện view Sent; kết quả của Inbox đến muộn không hiện trong Sent | R-19, X-05 |
| AC-89 | Đang xem kết quả tìm "kiem tra"; lần khác danh sách đang skeleton; lần khác đang banner lỗi lần tải đầu | Mở màn hình | Không có nút "Làm mới" | R-19 |
| AC-90 | Inbox đang hiện 1 hội thoại; hội thoại đó đã bị xóa ở nơi khác, API trả 0 | Bấm "Làm mới"; rồi bấm lần nữa khi API vẫn trả 0 | Lần đầu dòng biến mất và hiện câu giải thích của Inbox; lần sau vẫn câu giải thích, không có skeleton | R-19, X-12, X-14 |
| AC-91 | Inbox có 0 hội thoại, đang hiện câu giải thích; API danh sách trả lỗi | Bấm "Làm mới"; lần khác chờ lần tự làm mới 5 phút | Lần bấm: câu giải thích vẫn hiện và banner lỗi có nút "Try again" hiện phía trên; lần tự làm mới: câu giải thích vẫn hiện, không có banner | R-19, X-16, X-18 |
| AC-92 | Đang ở banner lỗi làm mới của AC-85 | API vẫn lỗi, bấm "Try again"; sau đó API trả 0 hội thoại, bấm "Try again" | Lần đầu banner vẫn hiện, 3 dòng vẫn hiện; lần sau banner biến mất và hiện câu giải thích của Inbox | R-19, X-21, X-20 |
| AC-93 | Đang ở banner lỗi làm mới của AC-85 | Bấm Sent | Hiện skeleton rồi dữ liệu Sent, không còn banner | R-01, X-22 |
| AC-94 | Inbox có 21 hội thoại, đã tải 20, Load more lỗi, banner tải thêm đang hiện (AC-08); server có thêm "Thu moi" | Bấm "Làm mới"; lần khác API làm mới trả lỗi khi bấm; lần khác API làm mới trả lỗi ở lần tự làm mới | Lần đầu "Thu moi" hiện ở đầu, banner tải thêm và nút "Try again" của nó vẫn ở cuối; lần lỗi khi bấm 20 dòng vẫn hiện, banner lỗi làm mới hiện phía trên và banner tải thêm ẩn; lần tự làm mới lỗi danh sách và banner tải thêm giữ nguyên, không thông báo | R-19, X-23, X-24, X-25 |
| AC-95 | Alias ở Inbox đã tải 3 hội thoại, tab đang hiện | Bấm "Làm mới" ở phút 3; chờ tới phút 8 | Không gọi API danh sách ở phút 5; gọi đúng một lần ở phút 8 | R-19 |
| AC-96 | Alias ở Inbox đã tải 21 hội thoại (20 hiện, có Load more), tab đang hiện | Bấm Load more ở phút 4; chờ tới phút 5 | Lần tự làm mới chạy ở phút 5 | R-19 |
| AC-97 | Lần tự làm mới đang chờ API trả lời chậm | Bấm "Làm mới"; rồi ẩn và hiện lại tab; rồi API trả lỗi | Nút "Làm mới" bị khóa, không có lần gọi thứ hai; khi lỗi không hiện banner | R-19 |
| AC-98 | Alias ở Inbox, API làm mới trả lời chậm | Bấm "Làm mới" rồi tìm "abc" trước khi API trả lời | Hiện "Kết quả cho "abc""; dòng của Inbox đến muộn không hiện trong kết quả tìm | R-19, R-12 |
| AC-99 | Đã chọn English; alias ở Inbox, rộng 375 rồi 1280 | Mở trang | Nút "Refresh" ở đầu danh sách, nằm trong khung nhìn, dưới ô tìm ở 375; trang không cuộn ngang | R-19, R-18, R-06 |
| AC-100 | Thư lời mời "Họp kế hoạch" có invite.ics với ATTACH "Agenda.pdf" | Mở hội thoại; bấm chip "Agenda.pdf" | Thẻ lời mời có chip "Agenda.pdf" với biểu tượng PDF; tab mới mở link của Google không có referrer; khu "Đính kèm (1)" ở cuối thư chỉ có "invite.ics" với "Tải về" | R-20, R-14 |
| AC-101 | Thư lời mời có invite.ics với dòng ATTACH "Agenda.pdf" link https://drive.google.com/file/d/1; sự kiện chưa có trên lịch alias | Mở hội thoại | Thẻ lời mời có chip "Agenda.pdf"; khu "Đính kèm (1)" chỉ có "invite.ics"; không có lời gọi đồng bộ | R-20 |
| AC-102 | Thư thường không phải lời mời, có một đính kèm | Mở hội thoại | Không có thẻ lời mời; khu "Đính kèm (1)" như R-14 | R-20 |
| AC-103 | Thư lời mời có invite.ics với ATTACH "Agenda.pdf"; sự kiện tương ứng trên lịch đã bị người tổ chức hủy | Mở hội thoại | Thẻ lời mời không có chip; khu "Đính kèm (1)" chỉ có "invite.ics" | R-20 |
| AC-104 | Thư lời mời không có đính kèm thật; invite.ics có ATTACH "Agenda.pdf" rồi "Ke hoach" rồi một tệp tên 120 ký tự, đều link Google; màn hình rộng 375 | Mở hội thoại; bấm chip "Ke hoach" | Thẻ có ba chip theo thứ tự ATTACH; tên dài cắt bằng dấu ba chấm, không chip nào vượt khung nhìn; tab mới mở link của "Ke hoach"; không có khu "Đính kèm" | R-20 |
| AC-114 | invite.ics có ATTACH "Agenda.pdf" link https://drive.google.com/file/d/1 và "Hoa don.pdf" link https://evil.example/login | Mở hội thoại | Thẻ có đúng một chip "Agenda.pdf"; không có chip "Hoa don.pdf" | R-20 |
| AC-115 | invite.ics có ATTACH "A.pdf" link https://drive.google.com.evil.example/file/d/5, "B.pdf" link http://drive.google.com/file/d/4 và "C.pdf" link https://docs.google.com/document/d/2 | Mở hội thoại | Thẻ chỉ có chip "C.pdf" | R-20 |
| AC-116 | Thư hủy (METHOD:CANCEL) có invite.ics với ATTACH "Agenda.pdf" | Mở hội thoại | Thẻ không có chip | R-20 |
| AC-117 | invite.ics có ATTACH "Agenda.pdf"; Google Calendar trả lỗi khi đọc sự kiện | Mở hội thoại | Thẻ vẫn có chip "Agenda.pdf"; thư mở được | R-20 |
| AC-105 | Thư lời mời có hai phần "invite.ics" 1707 byte cùng nội dung; phần loại application/ics gặp trước phần loại text/calendar khi duyệt cây MIME | Mở hội thoại; bấm "Tải về" | Khu "Đính kèm (1)" có đúng một thẻ "invite.ics"; tệp tải về lấy từ phần loại text/calendar | R-21 |
| AC-106 | Thư có hai phần lịch "invite.ics" 1707 byte và "update.ics" 900 byte | Mở hội thoại | Khu "Đính kèm (2)" có hai thẻ "invite.ics" và "update.ics" | R-21 |
| AC-107 | Thư chuyển tiếp có hai phần "invite.ics" cùng 1707 byte nhưng nội dung khác nhau (UID khác nhau) | Mở hội thoại | Khu "Đính kèm (2)" có hai thẻ "invite.ics" | R-21 |
| AC-109 | invite.ics có ATTACH "Agenda.pdf" link https://drive.google.com/file/d/1 hai lần và "Agenda.pdf" link https://drive.google.com/file/d/9 | Mở hội thoại | Thẻ có hai chip: một cho link /d/1 và một cho link /d/9 | R-20 |
| AC-110 | Hội thoại có thư lời mời ban đầu (ATTACH "Agenda.pdf") và thư cập nhật (ATTACH "Agenda.pdf" và "Ke hoach") của cùng sự kiện | Mở cả hai thư | Thẻ của thư ban đầu có chip "Agenda.pdf"; thẻ của thư cập nhật có chip "Agenda.pdf" và "Ke hoach" | R-20 |
| AC-111 | Alias đã trả lời No cho sự kiện mà invite.ics có ATTACH "Agenda.pdf"; lần khác invite.ics có ATTACH không có FILENAME, link https://drive.google.com/file/d/7 | Mở hội thoại | Lần đầu thẻ vẫn có chip "Agenda.pdf"; lần sau chip hiện tên "https://drive.google.com/file/d/7" | R-20 |
| AC-112 | Thẻ "invite.ics" đã gộp; API cấp link tải trả lỗi | Bấm "Tải về" | Thẻ hiện "Không tải được tệp. Hãy thử lại." màu #b91c1c; không có tệp nào được tải | R-21, R-14 |
| AC-113 | Thư lời mời không có đính kèm thật, invite.ics có ATTACH "Agenda.pdf" | Mở hội thoại | Không có khu "Đính kèm"; đường kẻ #e5e5e5 của R-16 nằm giữa nội dung và hàng nút "Reply", cách nhau không dưới 24px | R-20, R-16 |
| AC-108 | Thư thường không phải lời mời có hai phần "a.ics" loại application/octet-stream, nội dung giống hệt | Mở hội thoại | Khu "Đính kèm (1)" có một thẻ "a.ics" | R-21 |

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Tương phản | tỷ lệ tương phản chữ và nền | không thấp hơn 4.5:1 | SRC-78#L20 |
| N-02 | Bề rộng | bề rộng màn hình phải chụp và kiểm | 375 và 1280 pixel | SRC-78#L19 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |
| ASM-01 | Giao diện không đổi hành vi hay API đã duyệt của SPEC-3 | review diff của các task: chỉ đổi tệp giao diện |
| ASM-02 | Nút "Chuyển vào Trash" không mở hội thoại, và cả dòng nhận tiêu điểm bằng Tab, nhấn Enter mở hội thoại: Claude đề xuất (SRC-42#L17, SRC-42#L26); owner trả lời "bor link nayf" cho phần kiểu link và "dong y" cho điểm 2 đến 5, chưa trả lời riêng hai ý này | owner xác nhận khi duyệt |
| ASM-03 | Chữ "Đính kèm (N)", "Tải về" và "Không tải được tệp. Hãy thử lại.", cách chia bốn loại biểu tượng và việc hiện lỗi trong thẻ là đề xuất của Claude theo lựa chọn của owner ở SRC-46#L21 | owner xác nhận khi duyệt |
| ASM-04 | Chữ nút "Làm mới" (English "Refresh"), vị trí ở đầu danh sách, mỗi lúc một lần làm mới và khóa nút khi đang làm mới, tab hiện lại tính là tự làm mới, đếm lại 5 phút sau mỗi lần làm mới (Load more không đếm lại), đồng hồ chỉ chạy khi danh sách đang hiện, không có nút ở kết quả tìm, bỏ kết quả đến muộn khi đổi view hay tìm thư, và khi đã Load more thì làm mới tải lại đủ số dòng đang hiện (thay cho "chỉ cập nhật trang đầu" của SRC-86#L23, để không mất hội thoại ở chỗ nối) là đề xuất của Claude sau review (SRC-86#L21, SRC-86#L23); owner trả lời "Đồng ý, mở change" (SRC-86#L28) cho đề xuất ban đầu, chưa trả lời riêng các điểm này | owner xác nhận khi duyệt |

## 11. Out of scope

- Đăng nhập, đổi mật khẩu và màn hình admin: làm ở các vòng sau (SRC-27#L19); giao diện soạn thư đưa vào từ 0.4.0 (SRC-40#L16); ô tìm thư và màn kết quả tìm đưa vào từ 0.5.0 (SRC-41#L17).
- Chế độ tối (SRC-26#L18).
- Làm thư về server sớm hơn: R-19 chỉ lấy lại dữ liệu server đang có; độ trễ đồng bộ từ Gmail về server xem riêng (SRC-86#L25).

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-11-01 | Claude | Bản nháp outline từ SRC-27 và SRC-25 |
| 0.1.0 | 2026-11-01 | HoaNguyen | Approved |
| 0.1.1 | 2026-11-01 | Claude | AC-03 và AC-19 sửa theo hành vi đã duyệt của SPEC-3: guard chuyển phiên admin về /admin; thông báo chỉ hiện khi API mail trả 403. AC-08 sửa theo SPEC-3/R-09: lỗi khi Load more hiện banner có Thử lại thay chỗ nút Load more. Nhãn nút trong AC ghi đúng chữ giao diện "Try again", nguyên văn SPEC-3/R-09 |
| 0.1.1 | 2026-11-01 | HoaNguyen | Approved revision of 0.1.0 (patch): AC-03 và AC-19 sai so với hành vi đã duyệt của SPEC-3: phiên admin bị guard chuyển về /admin; thông báo chỉ hiện khi API mail trả 403 |
| 0.2.0 | 2026-11-01 | Claude | Thêm thanh phiên (T-06, R-09, P-02, AC-20 tới AC-23) theo SRC-29 |
| 0.2.0 | 2026-11-01 | HoaNguyen | Approved revision of 0.1.1 (minor): thêm thanh phiên (header) vào phạm vi giao diện theo yêu cầu của owner |
| 0.3.0 | 2026-11-05 | HoaNguyen | Approved revision of 0.2.0 (minor): trích SRC-62 thay SRC-25; đổi màu viền và nền nhạt theo SRC-62 (SRC-38); review skipped: SPEC-6 chỉ đổi trích dẫn SRC-25 sang SRC-62 |
| 0.4.0 | 2026-11-05 | Claude | Thêm giao diện màn soạn thư (T-07, R-10, AC-24 tới AC-27) theo SRC-40 và SRC-62; bỏ soạn thư khỏi Out of scope |
| 0.4.0 | 2026-11-05 | HoaNguyen | Approved revision of 0.3.0 (minor): thêm giao diện màn Soạn thư theo SRC-62 (SRC-40) |
| 0.5.0 | 2026-11-05 | Claude | Minor: bấm cả dòng thư mở hội thoại, bỏ kiểu link ở tiêu đề (R-11), ô Tìm thư nhập tại chỗ và màn kết quả (R-12, F-03), AC-28..AC-34, ASM-02; ba nút Reply, Reply all, Forward ở cuối thư (R-13, AC-35, AC-36); thu hẹp mục ngoài phạm vi; theo SRC-41#L17, SRC-42, SRC-43#L22 |
| 0.5.0 | 2026-11-05 | HoaNguyen | Approved revision of 0.4.0 (minor): Bấm cả dòng thư mở hội thoại, bỏ kiểu link ở tiêu đề, ô Tìm thư nhập tại chỗ (SRC-41#L17, SRC-42#L24, SRC-42#L29) |
| 0.6.0 | 2026-11-05 | Claude | Minor: thẻ tệp đính kèm có nút Tải về (R-14, AC-37..AC-39, ASM-03) theo SRC-46#L21 |
| 0.6.0 | 2026-11-05 | HoaNguyen | Approved revision of 0.5.0 (minor): Thẻ tệp đính kèm có nút Tải về (SRC-46#L17, SRC-46#L21) |
| 0.7.0 | 2026-11-05 | Claude | Minor: nút thao tác dạng icon (R-15), tách phần cuối thư (R-16), AC-40..AC-43 theo SRC-47 |
| 0.7.0 | 2026-11-05 | HoaNguyen | Approved revision of 0.6.0 (minor): Nút thao tác dạng icon, tách phần cuối thư (SRC-47#L17, SRC-47#L21, SRC-47#L24, SRC-47#L27) |
| 0.8.0 | 2026-11-05 | Claude | Minor: logo InApps thay chữ "Mail Alias" ở thanh phiên, bấm về /inbox hay /admin (R-09, AC-20, AC-44) theo SRC-50 |
| 0.8.0 | 2026-11-05 | HoaNguyen | Approved revision of 0.7.0 (minor): Logo InApps ở thanh phiên, bấm về Inbox hay trang chủ admin (SRC-50#L17, SRC-50#L18, SRC-50#L21, SRC-50#L24) |
| 1.0.0 | 2026-11-05 | Claude | Major: gom Đổi mật khẩu, Lịch sử bảo mật, Đăng xuất vào menu thả xuống ở thanh phiên (R-09, AC-20..AC-23 đổi, thêm AC-45..AC-47, T-06) theo SRC-53 |
| 1.0.0 | 2026-11-05 | HoaNguyen | Approved revision of 0.8.0 (major): Gom Đổi mật khẩu, Lịch sử bảo mật, Đăng xuất vào menu thả xuống (SRC-53#L17, SRC-53#L21) |
| 1.1.0 | 2026-11-06 | HoaNguyen | Approved revision of 1.0.0 (minor): màu theo logo InApps, Hướng B của SRC-62 (SRC-61#L26); review skipped: chỉ đổi mã màu và trích dẫn sang SRC-62 (SRC-61), hành vi không đổi |
| 1.2.0 | 2026-11-07 | HoaNguyen | Approved revision of 1.1.0 (minor): SRC-72: bố cục ba cột kiểu Gmail |
| 1.3.0 | 2026-11-07 | HoaNguyen | Approved revision of 1.2.0 (minor): SRC-73: nút ☰ nằm bên phải logo; review skipped: chỉ đổi thứ tự ☰ và logo |
| 1.3.1 | 2026-11-07 | HoaNguyen | Approved revision of 1.3.0 (patch): SRC-74: ☰ ở mép phải cột menu khi hiện, sát logo khi thu gọn; review skipped: chỉ đổi vị trí ☰ theo trạng thái cột menu |
| 1.4.0 | 2026-11-07 | HoaNguyen | Approved revision of 1.3.1 (minor): SRC-76: chuyển Anh/Việt và chế độ sáng/tối |
| 1.4.1 | 2026-11-07 | HoaNguyen | Approved revision of 1.4.0 (patch): đổi trích dẫn SRC-62 sang SRC-78 (SRC-62 superseded), nghĩa không đổi; review skipped: chỉ đổi trích dẫn SRC-62 sang SRC-78; màu accent theo SRC-78#L40 |
| 1.5.0 | 2026-11-17 | HoaNguyen | Approved revision of 1.4.1 (minor): Thêm nút Làm mới và tự làm mới 5 phút cho danh sách thư (SRC-86) |
| 1.6.0 | 2026-11-18 | HoaNguyen | Approved revision of 1.5.0 (minor): Đính kèm Drive của lời mời và gộp invite.ics trùng (SRC-87, SRC-88, SRC-89, SRC-90, SRC-91, SRC-92); chuyển lên main, đổi mã thành R-20, R-21, AC-100..AC-108 |
| 2.0.0 | 2026-11-18 | HoaNguyen | Approved revision of 1.6.0 (major): Tệp Drive của lời mời thành chip trong thẻ lời mời, khu Đính kèm chỉ còn đính kèm thật (SRC-94, SRC-95, SRC-96) |
| 3.0.0 | 2026-11-18 | HoaNguyen | Approved revision of 2.0.0 (major): Chip tệp lấy từ ATTACH của invite.ics trong thư (SRC-98) |
| 3.1.0 | 2026-11-30 | HoaNguyen | Approved revision of 3.0.0 (minor): menu tài khoản thêm mục Chữ ký cho phiên alias (SPEC-3/R-33, SRC-144#L44, SRC-146) |
