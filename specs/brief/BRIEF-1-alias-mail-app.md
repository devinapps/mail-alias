---
id: BRIEF-1
title: Alias Mail App
version: 1.1.0
status: approved
owner: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-30
approved_hash: sha256:10f25ad5b5e9ba8456cdf0b0
risk: high
---

# BRIEF-1: Alias Mail App

<!-- Skyline BRIEF: why, for whom, what. Every row cites the exact source lines (SRC-n#Lx). Nothing without a source; each unknown becomes a CLARIFY marker holding a one-sentence question. -->

## 1. Problem

Nhân viên không có licence Google Workspace riêng chưa có một tài khoản làm việc đầy đủ và riêng tư trên domain công ty: mail, lịch, file và tài liệu của chính họ, dưới địa chỉ và đăng nhập của chính họ. (SRC-1#L15)

Cấp cho mỗi người một licence thì tốn một licence mỗi người; mục tiêu là chỉ tốn chi phí của một hộp thư dùng chung. (SRC-1#L15)

Google chỉ cho tối đa 30 alias trên một người dùng Workspace, vì vậy các alias phải chia ra nhiều tài khoản "hub" dùng chung. (SRC-1#L15, SRC-1#L376)

Google coi plain alias là một quy tắc chuyển mail chứ không phải một danh tính, vì vậy app phải tự cho mỗi alias một góc nhìn cô lập trên hub dùng chung. (SRC-1#L377, SRC-1#L391)

App hiện tại tải nội dung email khá lâu, và nội dung từng email chưa được bảo vệ: admin đọc được toàn bộ nội dung. Bản này là bản refactoring của app hiện tại. (SRC-3#L22)

## 2. Goals

| Code | Goal | Success measure | Source |
| --- | --- | --- | --- |
| G-01 | Cho nhân viên không có licence Workspace một tài khoản làm việc đầy đủ, riêng tư trên domain công ty: mail, lịch, file và tài liệu của riêng họ, dưới địa chỉ và đăng nhập của riêng họ | 60 alias trên 5 hub dùng được app vào ngày ra mắt 15/11/2026 | SRC-1#L15, SRC-4#L18, SRC-4#L27 |
| G-02 | Cung cấp các tài khoản đó với chi phí của một hộp thư dùng chung thay vì một licence cho mỗi người | 0 seat Workspace hoặc Cloud Identity Premium trả phí được mua cho mỗi alias | SRC-1#L15, SRC-1#L86, SRC-1#L462 |
| G-03 | Giữ mỗi alias cô lập: một alias chỉ thấy và đổi mail, sự kiện và file của chính nó, mọi thứ khác trả về "not found" | 0 lần đọc hoặc đổi mail, sự kiện hay file của alias khác | SRC-1#L15, SRC-1#L31 |
| G-04 | Truy cập Google qua một danh tính dịch vụ không dùng key, không bao giờ qua tài khoản hay mật khẩu của một người | 0 key service account được lưu và 0 thông tin đăng nhập cá nhân được backend dùng | SRC-1#L15, SRC-1#L25, SRC-1#L96 |
| G-05 | Rút ngắn thời gian tải danh sách mail và nội dung email so với app hiện tại | p95 mở danh sách Inbox ≤ 1,5 s và p95 mở một email ≤ 1 s, đo ở staging với hub có 30 alias | SRC-3#L22, SRC-4#L20, SRC-4#L21 |
| G-06 | Bảo mật nội dung từng email: chỉ alias nhận hoặc gửi email đó đọc được nội dung của nó, admin của app (admin@inapps.net) không đọc được mà không để lại dấu vết | Mọi lần admin truy cập hộp thư alias đều để lại dấu vết alias thấy được | SRC-3#L22, SRC-4#L33, SRC-6#L17, SRC-8#L28, SRC-8#L80 |

## 3. Non-goals

| Code | Non-goal | Source |
| --- | --- | --- |
| NG-01 | Mua seat Workspace hoặc Cloud Identity Premium trả phí cho mỗi alias | SRC-1#L462 |
| NG-02 | Hộp thư riêng trong app cho vai trò Admin | SRC-1#L15 |
| NG-03 | Bộ lọc spam riêng của app | SRC-1#L394 |
| NG-04 | Khôi phục mật khẩu đã quên qua email | SRC-1#L20 |
| NG-05 | Cam kết rằng người khác được vào một cuộc họp Google Meet do alias tổ chức | SRC-1#L418 |

## 4. Actors

| Code | Actor | Description | Source |
| --- | --- | --- | --- |
| A-01 | Alias user | Nhân viên làm việc bằng một địa chỉ alias | SRC-1#L15 |
| A-02 | Admin | Tạo và quản lý đăng nhập alias, gửi thông báo; không có hộp thư riêng trong app | SRC-1#L15 |
| A-03 | Workspace admin | Quản lý phía Google: tài khoản hub, alias, delegation, cài đặt SSO | SRC-1#L15 |
| A-04 | External user | Bất kỳ ai gửi mail, mời họp hoặc chia sẻ file với một alias | SRC-1#L15 |
| A-05 | Operator | Vận hành hệ thống: giám sát, cảnh báo, và công tắc tắt việc dùng mail mời làm bằng chứng | SRC-1#L71, SRC-1#L99 |

## 5. Capabilities

| Code | Capability | Priority | Source |
| --- | --- | --- | --- |
| C-01 | Alias user và admin đăng nhập bằng địa chỉ và mật khẩu của mình, nhận một phiên riêng có thời hạn, kết thúc khi đăng xuất và khi cài đặt bảo mật của tài khoản thay đổi (F-ACC-01) | Must | SRC-1#L19 |
| C-02 | Người dùng tự đổi mật khẩu theo một chính sách chung; mật khẩu quên được khôi phục qua admin (F-ACC-02) | Must | SRC-1#L20 |
| C-03 | Đăng nhập admin tách khỏi hộp thư alias; admin cấp hoặc thu hồi vai trò admin, kiểm tra ở server (F-ACC-03) | Must | SRC-1#L21 |
| C-04 | Admin liệt kê, tạo, vô hiệu hóa, xóa và đặt lại mật khẩu đăng nhập alias trong khu admin, không cần Google console (F-ACC-04) | Must | SRC-1#L22 |
| C-05 | Tạo hoặc xóa một alias thì dựng hoặc gỡ trong một bước mọi thứ Google cần (địa chỉ trên hub, danh tính send-as, tài khoản liên kết), đối chiếu với trạng thái thật của Google (F-ACC-05) | Must | SRC-1#L23 |
| C-06 | Admin theo dõi các hộp thư hub với sức chứa và tải, gán mỗi alias cho đúng một hub, thêm hoặc cho nghỉ hub (F-ACC-06) | Must | SRC-1#L24 |
| C-07 | Backend truy cập hộp thư hub và directory Google qua quyền dịch vụ được ủy quyền, không lưu key, không dùng thông tin đăng nhập cá nhân, và kiểm tra được quyền đó còn hoạt động (F-ACC-07) | Must | SRC-1#L25 |
| C-08 | Admin gửi một thông báo tới hộp thư riêng của mọi alias (F-ACC-08) | Should | SRC-1#L26 |
| C-09 | Admin chuyển một hộp thư nhân viên có licence thành alias và ngược lại, không mất dữ liệu, không trả mail về (F-ACC-09) | Should | SRC-1#L27 |
| C-10 | Admin chuyển alias từ hub này sang hub khác với khoảng một giây gián đoạn cho mỗi alias (F-ACC-10) | Should | SRC-1#L28 |
| C-11 | Admin nâng cấp plain alias của Workspace lên dạng group để mail nội bộ và lời mời họp giữ đúng địa chỉ alias (F-ACC-11) | Should | SRC-1#L29 |
| C-12 | Alias user làm việc với danh sách hội thoại Inbox và Sent của riêng mình, mới nhất trước, có đánh dấu chưa đọc và phân trang (F-MAIL-01) | Must | SRC-1#L30 |
| C-13 | Tối đa 30 alias dùng chung một hộp thư hub, mỗi alias chỉ xem, đổi, trả lời hoặc tải mail của chính nó; backend kiểm tra ở mọi thao tác liệt kê, đọc và thay đổi (F-MAIL-02) | Must | SRC-1#L31 |
| C-14 | Alias user mở một hội thoại để đọc các thư theo thứ tự với người gửi, người nhận, ngày, nội dung và tệp đính kèm, hoặc mở một thư từ đường link (F-MAIL-03) | Must | SRC-1#L32 |
| C-15 | Alias user soạn và gửi mail mới mà người nhận thấy là từ địa chỉ alias, không bao giờ từ hub, với header không thể bị lạm dụng (F-MAIL-04) | Must | SRC-1#L33 |
| C-16 | Alias user trả lời, trả lời tất cả và chuyển tiếp mail, hội thoại vẫn liền mạch ở cả hai phía (F-MAIL-05) | Must | SRC-1#L34 |
| C-17 | Alias user theo dõi thư đã đọc, cứu mail bị xếp nhầm vào spam, và xóa mail có thể lấy lại trong 30 ngày của Google (F-MAIL-06) | Must | SRC-1#L35 |
| C-18 | Alias user gửi và nhận tệp tới 25 MB mỗi mail, tải tệp nhận được một cách an toàn, không lộ gì cho alias khác (F-MAIL-07) | Must | SRC-1#L36 |
| C-19 | Nội dung mail hiển thị dễ đọc với link hoạt động, nhưng không gì người gửi viết có thể chạy code trong app hay theo dõi lúc mail được đọc (F-MAIL-08) | Must | SRC-1#L37 |
| C-20 | Khi hộp thư nhân viên thành alias hoặc alias trở lại hộp thư thật, mail đi theo không mất, không trùng, không trả về; spam và thùng rác nhập vào nằm trong mục Imported riêng (F-MAIL-09) | Must | SRC-1#L38 |
| C-21 | Domain công ty được cấu hình để mail tới mọi alias tới được Google và không bị trả về (F-MAIL-10) | Must | SRC-1#L39 |
| C-22 | Alias user tìm mail của mình theo người gửi, người nhận, tiêu đề hoặc từ khóa, không có cách nào chạm tới mail của alias cùng hub (F-MAIL-11) | Should | SRC-1#L40 |
| C-23 | Mỗi alias có lịch riêng trên hub dùng chung mà alias khác không xem hay đổi được (F-CAL-01) | Must | SRC-1#L41 |
| C-24 | Alias user xem lịch theo tuần, ngày và tháng; sự kiện chồng nhau và kéo dài nhiều ngày vẫn đọc được (F-CAL-02) | Must | SRC-1#L42 |
| C-25 | Alias user tạo, sửa, hủy cuộc họp và mời khách; khách thấy alias là người tổ chức, không bao giờ thấy hub (F-CAL-03) | Must | SRC-1#L43 |
| C-26 | Mọi lời mời, cập nhật, phản hồi và hủy đều gửi từ địa chỉ alias theo định dạng chuẩn mà Gmail, Outlook và Apple Mail hiện nút Accept và Decline (F-CAL-04) | Must | SRC-1#L44 |
| C-27 | Lời mời gửi tới alias, kể cả lời mời bị xếp vào spam, vào lịch riêng của alias cùng với phản hồi và lệnh hủy của khách (F-CAL-05) | Must | SRC-1#L45 |
| C-28 | Alias user trả lời lời mời Yes, Maybe hoặc No; câu trả lời lưu trên lịch và người tổ chức được báo bằng email từ alias (F-CAL-06) | Must | SRC-1#L46 |
| C-29 | Mọi thời gian lưu và hiển thị theo một múi giờ công ty cấu hình được, lời mời từ múi giờ khác hiện đúng giờ địa phương (F-CAL-07) | Must | SRC-1#L47 |
| C-30 | Nội dung lời mời được coi là không tin cậy: không thể chạy code hay dẫn người dùng tới link họp giả (F-CAL-08) | Must | SRC-1#L48 |
| C-31 | Mỗi địa chỉ alias là một Google Group chuyển mail về hub, để lời mời từ đồng nghiệp giữ đúng địa chỉ alias; plain alias có sẵn được chuyển đổi không mất mail (F-CAL-09) | Must | SRC-1#L49 |
| C-32 | Cuộc họp lặp lại, nhận hay tạo, hiện ở mọi ngày diễn ra, đổi một lần lặp chỉ ảnh hưởng lần đó (F-CAL-10) | Should | SRC-1#L50 |
| C-33 | Người tổ chức gắn link Google Meet vào sự kiện; lời mời nhận được giữ link của người tổ chức để alias tham gia (F-CAL-11) | Should | SRC-1#L51 |
| C-34 | Mỗi alias có My Drive riêng trong Drive của hub; không alias nào xem hay chạm được file của alias khác hoặc tài liệu riêng của hub, và hộp thư hub không bao giờ lộ ra (F-DRV-01) | Must | SRC-1#L52 |
| C-35 | Người dùng duyệt My Drive theo từng thư mục có breadcrumb, chuyển sang Recent, Starred và Trash; danh sách sắp xếp được và tới được mọi mục (F-DRV-02) | Must | SRC-1#L53 |
| C-36 | Người dùng tạo thư mục, đổi tên, di chuyển và gắn sao file và thư mục của mình (F-DRV-03) | Must | SRC-1#L54 |
| C-37 | Người dùng tải lên một hoặc nhiều file, kể cả file lớn, bằng nút New hoặc kéo thả, thấy tiến độ và kết quả từng file (F-DRV-04) | Must | SRC-1#L55 |
| C-38 | Mỗi alias có hạn mức lưu trữ riêng lấy từ dung lượng chung của tổ chức, hiện ở thanh bên và được kiểm ở mọi lần tải lên (F-DRV-05) | Must | SRC-1#L56 |
| C-39 | Người dùng tải file về từng cái hoặc thành một gói nén, xem trước các loại file phổ biến an toàn trong app mà không cần tài khoản Google (F-DRV-06) | Must | SRC-1#L57 |
| C-40 | Xóa một mục thì chuyển vào Trash khôi phục được; từ Trash người dùng khôi phục hoặc xóa vĩnh viễn (F-DRV-07) | Must | SRC-1#L58 |
| C-41 | Người dùng chia sẻ file và thư mục dưới địa chỉ alias, xem ai có quyền và gỡ quyền; người nhận chỉ thấy alias (F-DRV-08) | Must | SRC-1#L59 |
| C-42 | Người dùng thao tác như Google Drive: double-click để mở, menu chuột phải, chọn nhiều với thao tác hàng loạt và phím tắt (F-DRV-09) | Should | SRC-1#L60 |
| C-43 | Người dùng tìm trong toàn bộ Drive theo tên và nội dung file, kết quả chỉ có file của mình (F-DRV-10) | Should | SRC-1#L61 |
| C-44 | Admin chuyển file của một người dùng Workspace có sẵn vào Drive của một alias, link và lịch sử file vẫn hoạt động (F-DRV-11) | Should | SRC-1#L62 |
| C-45 | Mỗi alias thấy một danh sách file người khác đã chia sẻ tới địa chỉ của nó, mới nhất trước, kèm chủ sở hữu và thời điểm chia sẻ (F-SHR-01) | Must | SRC-1#L63 |
| C-46 | App xác định từng file một lượt chia sẻ thực sự dành cho alias nào và chỉ hiện cho alias đó (F-SHR-02) | Must | SRC-1#L64 |
| C-47 | Với lượt chia sẻ Viewer và Commenter, app chỉ nhận mail thông báo chia sẻ của Google làm bằng chứng khi mail đó thật sự từ Google và không thể bị giả bởi lời nhắn của người chia sẻ hay người ngoài (F-SHR-03) | Must | SRC-1#L65 |
| C-48 | Alias user mở file được chia sẻ từ danh sách, từ link Google dán vào hoặc từ link trong mail, bằng trình soạn của Google khi được và bằng chế độ chỉ đọc trong app nếu không; mỗi lần mở đều kiểm lại lượt chia sẻ (F-SHR-04) | Must | SRC-1#L66 |
| C-49 | Alias nhận đúng vai trò chủ file đã cấp (Viewer, Commenter hoặc Editor) và không hơn; app không có thao tác nào đổi hoặc xóa file của chủ khác (F-SHR-05) | Must | SRC-1#L67 |
| C-50 | App nói rõ cho nhân viên và người chia sẻ loại chia sẻ nào app nhận ra được và phải làm gì khi thiếu (F-SHR-06) | Must | SRC-1#L68 |
| C-51 | File được chia sẻ ở mọi kích thước, kể cả Google Docs rất lớn, mở không có lỗi khó hiểu; giới hạn kích thước được giải thích là giới hạn kích thước (F-SHR-07) | Must | SRC-1#L69 |
| C-52 | Danh sách chia sẻ tự cập nhật khi alias mở Drive, vẫn phản hồi với alias có nhiều thông báo, bỏ file đã bị thu hồi quyền, và giữ danh sách tốt gần nhất khi Google tạm không truy cập được (F-SHR-08) | Must | SRC-1#L70 |
| C-53 | Operator tắt mọi việc dùng mail mời làm bằng chứng trong một bước, và mỗi bản phát hành đều kiểm lại bằng chứng với các lần giả mạo thật (F-SHR-09) | Must | SRC-1#L71 |
| C-54 | Alias user gắn sao file được chia sẻ và ẩn file không cần nữa, riêng tư, không ảnh hưởng đồng nghiệp cùng hub hay chính file đó (F-SHR-10) | Should | SRC-1#L72 |
| C-55 | Alias user tải về hoặc sao chép một file được chia sẻ vào Drive của mình (F-SHR-11) | Should | SRC-1#L73 |
| C-56 | Alias user xem với mỗi file được chia sẻ: ai sở hữu, ai chia sẻ, khi nào, vai trò gì, và app đã xác định lượt chia sẻ đó bằng cách nào (F-SHR-12) | Could | SRC-1#L74 |
| C-57 | Alias user tạo Google Docs và Sheets mới trong thư mục riêng, trống hoặc từ nội dung có sẵn (F-DOC-01) | Must | SRC-1#L75 |
| C-58 | Mọi thao tác trên tài liệu và bảng tính chỉ áp dụng cho file alias đang đăng nhập sở hữu (F-DOC-02) | Must | SRC-1#L76 |
| C-59 | Trước khi một lần lưu có thể làm mất nội dung hoặc ghi đè thay đổi mới hơn của người khác, app nêu rõ rủi ro và backend bắt buộc người dùng xác nhận (F-DOC-03) | Must | SRC-1#L77 |
| C-60 | Người dùng đọc Google Docs và file Word, Excel đã tải lên ngay trong app ở chế độ chỉ đọc, trung thực với bản gốc (F-DOC-04) | Should | SRC-1#L78 |
| C-61 | Người dùng tải Docs và Sheets về dạng Word, Excel, PDF, RTF, CSV, HTML hoặc văn bản thuần, có thông báo rõ và phương án nhẹ hơn khi chạm giới hạn export của Google (F-DOC-05) | Should | SRC-1#L79 |
| C-62 | Người dùng sửa Google Docs bằng trình soạn dự phòng trong app khi không dùng được trình soạn của Google (F-DOC-06) | Should | SRC-1#L80 |
| C-63 | Người dùng sửa từng ô Google Sheets bằng lưới soạn dự phòng trong app khi không dùng được trình soạn của Google (F-DOC-07) | Should | SRC-1#L81 |
| C-64 | Tài liệu và bảng tính lớn vẫn mở và tải về ổn định, kèm giải thích dễ hiểu khi chạm giới hạn của Google (F-DOC-08) | Should | SRC-1#L82 |
| C-65 | Người dùng xem Google Slides và file PowerPoint đã tải lên ở chế độ chỉ đọc trong app (F-DOC-09) | Could | SRC-1#L83 |
| C-66 | Màn hình tài liệu và bảng tính trông giống Google Docs và Sheets (F-DOC-10) | Could | SRC-1#L84 |
| C-67 | Mỗi alias cần trình soạn của Google có một tài khoản Google riêng, miễn phí, chỉ để soạn, suy ra từ địa chỉ alias, tạo ở lần dùng đầu và xóa cùng alias (F-SSO-01) | Must | SRC-1#L85 |
| C-68 | Cơ chế danh tính không tốn licence nào, và alias không thể dùng dung lượng chung của tổ chức vượt hạn mức riêng qua danh tính Google của nó (F-SSO-02) | Must | SRC-1#L86 |
| C-69 | App là nhà cung cấp đăng nhập OpenID Connect cho danh tính alias, vì vậy alias đã đăng nhập app vào được Google mà không cần mật khẩu Google (F-SSO-03) | Must | SRC-1#L87 |
| C-70 | App chỉ xác nhận danh tính của chính alias đang đăng nhập, vì vậy tài khoản nhân viên, hub và admin không bao giờ đăng nhập được qua nó (F-SSO-04) | Must | SRC-1#L88 |
| C-71 | Alias user mở một file đang thấy trong app bằng trình soạn Docs, Sheets, Slides hoặc trình xem Drive của Google trong tab mới, với đúng quyền mình có (F-SSO-05) | Must | SRC-1#L89 |
| C-72 | Các bản ghi ngắn hạn dùng để chuyển người dùng sang Google tách khỏi phiên app: dùng một lần, sống ngắn, không gọi được app, và bị xóa khi quyền thay đổi (F-SSO-06) | Must | SRC-1#L90 |
| C-73 | Khóa dùng để xác nhận danh tính được giữ bí mật, chỉ công bố nửa công khai, và thay được mà không gián đoạn (F-SSO-07) | Must | SRC-1#L91 |
| C-74 | Mọi sự kiện và lần từ chối của nhà cung cấp đăng nhập đều được ghi log, để công ty luôn trả lời được ai nhận phiên Google, cho file nào, với quyền gì (F-SSO-08) | Must | SRC-1#L92 |
| C-75 | Trước khi danh tính của alias được thêm vào tài liệu của chủ ngoài hub, người dùng thấy chủ file sẽ thấy địa chỉ nào và đồng ý (F-SSO-09) | Should | SRC-1#L93 |
| C-76 | Operator phát hành qua pipeline tự động lên production và một môi trường staging tách hẳn, có kiểm tra hệ thống sau phát hành và rollback một bước (F-OPS-01) | Must | SRC-1#L94 |
| C-77 | Mọi cài đặt và công tắc tính năng được khai báo theo môi trường và kiểm khi khởi động; bí mật chỉ nằm trong kho bí mật được quản lý (F-OPS-02) | Must | SRC-1#L95 |
| C-78 | Backend truy cập Google qua service account có domain-wide delegation, không lưu key, không dùng token cá nhân (F-OPS-03) | Must | SRC-1#L96 |
| C-79 | Bản ghi riêng của app (tài khoản, vai trò, danh sách hub, chỉ mục chia sẻ, nhật ký audit) được sao lưu và khôi phục được; nội dung mail, lịch và file nằm ở Google (F-OPS-04) | Must | SRC-1#L97 |
| C-80 | Tệp đính kèm và file lớn hoạt động ổn định trong giới hạn của Google và nền tảng hosting, và các màn hình chính giữ tốc độ khi số người dùng tăng (F-OPS-05) | Must | SRC-1#L98 |
| C-81 | Các luồng chính đạt mục tiêu sẵn sàng, sự cố ở một hub chỉ ảnh hưởng hub đó, và kiểm tra tự động cảnh báo vận hành trước khi người dùng báo lỗi (F-OPS-06) | Must | SRC-1#L99 |
| C-82 | Mọi request đều được xác thực và phân quyền, mỗi alias chỉ thấy dữ liệu của mình, và web app chống đoán mật khẩu, chèn script và gọi chéo trang (F-OPS-07) | Must | SRC-1#L100 |
| C-83 | App chạy trên mọi trình duyệt phổ biến trên máy tính và điện thoại, xử lý đúng tiếng Việt và múi giờ công ty ở mọi nơi (F-OPS-08) | Must | SRC-1#L101 |
| C-84 | Operator chẩn đoán mọi lỗi từ log không bao giờ chứa nội dung mail hay thông tin đăng nhập; mọi thao tác quản trị hoặc liên quan bảo mật đều để lại bản ghi audit (F-OPS-09) | Should | SRC-1#L102 |
| C-85 | Unit test tự động chạy ở mọi thay đổi, smoke test chạy với dịch vụ Google thật ở staging (F-OPS-10) | Should | SRC-1#L103 |
| C-86 | Alias user mở danh sách mail và nội dung email trong thời gian ngắn hơn app hiện tại | Must | SRC-3#L22 |
| C-87 | Nội dung từng email chỉ alias sở hữu email đó đọc được; admin của app (admin@inapps.net) không đọc được nội dung email của alias; mọi lần admin truy cập hộp thư alias (qua mật khẩu tạm) đều để lại dấu vết alias thấy được | Must | SRC-3#L22, SRC-4#L33, SRC-6#L17, SRC-8#L28, SRC-8#L80 |
| C-88 | Alias, mật khẩu, hub và chỉ mục chia sẻ của app đang chạy được chuyển sang app mới | Must | SRC-4#L23, SRC-4#L24 |

## 6. Constraints

| Code | Constraint | Source |
| --- | --- | --- |
| K-01 | Google cho tối đa 30 alias trên một người dùng Workspace, vì vậy alias được chia ra nhiều hơn một hộp thư hub, mỗi hub có sức chứa được kiểm (mặc định 30) | SRC-1#L376, SRC-1#L390, SRC-1#L403, SRC-1#L476 |
| K-02 | Google coi plain alias là quy tắc chuyển mail, vì vậy mỗi địa chỉ alias là một Google Group chuyển về hub để mail nội bộ và lời mời giữ đúng địa chỉ alias | SRC-1#L377, SRC-1#L406 |
| K-03 | Một địa chỉ chỉ thuộc một user, alias hoặc group tại một thời điểm; chuyển alias giữa các hub làm từng alias một, xóa ở hub cũ rồi thêm ở hub mới; bàn giao địa chỉ bằng đổi tên, không bằng xóa | SRC-1#L378, SRC-1#L379, SRC-1#L402 |
| K-04 | Directory của Google nhất quán sau một thời gian và trả cùng một lỗi xung đột cho nhiều nguyên nhân, vì vậy mọi thay đổi directory được xác nhận bằng đọc lại có thử lại | SRC-1#L380, SRC-1#L381, SRC-1#L382, SRC-1#L478 |
| K-05 | Backend dùng domain-wide delegation không key (identity federation và ký qua IAM Credentials); health check chuyển từng lỗi Google thành cách sửa dễ hiểu | SRC-1#L25, SRC-1#L96, SRC-1#L387, SRC-1#L480 |
| K-06 | Lệnh Directory API mạo danh một quản trị viên Workspace riêng đặt trong cấu hình, tách khỏi các hub; lệnh Gmail mạo danh hộp thư hub; tài khoản test của dev không có quyền super-admin | SRC-1#L386, SRC-1#L483 |
| K-07 | Danh sách scope delegation là một trường bị ghi đè mỗi lần lưu, vì vậy giữ một danh sách chuẩn và lấy token cho từng scope riêng để kiểm | SRC-1#L388, SRC-1#L421, SRC-1#L482 |
| K-08 | Gmail lặng lẽ thay địa chỉ From không có send-as bằng địa chỉ hub, vì vậy alias chỉ sẵn sàng gửi khi một thư thử tới nơi với alias là người gửi, và việc gửi bị chặn tới lúc đó | SRC-1#L385, SRC-1#L393, SRC-1#L405 |
| K-09 | Gmail không tách alias trong một hub, vì vậy backend kiểm cô lập ở mọi thao tác mail và lịch, từ chối mọi truy vấn có địa chỉ alias rỗng, trả cùng một "not found" cho id không thuộc alias hoặc sai định dạng, và tự giữ trạng thái đã đọc, spam, thùng rác cho từng alias | SRC-1#L391, SRC-1#L392, SRC-1#L398, SRC-1#L403 |
| K-10 | Mail có đính kèm giới hạn 25 MB, cần cách gửi qua upload và xử lý dạng stream; giới hạn kích thước request của hosting (khoảng 6 MB ở nhiều nền tảng serverless) buộc phải chia phần, upload thẳng lên Google hoặc dùng link ngắn hạn | SRC-1#L396, SRC-1#L486, SRC-1#L487 |
| K-11 | Thông báo của Google Calendar và Drive đi từ hub, vì vậy mọi lệnh ghi yêu cầu Google không gửi thông báo, và app tự gửi mọi lời mời, cập nhật, phản hồi, hủy và thông báo chia sẻ từ alias | SRC-1#L404, SRC-1#L432 |
| K-12 | Lời mời nhận được thì import chứ không tạo lại; app giữ danh sách khách riêng; RSVP ghi theo địa chỉ riêng của lịch và được đọc lại; sự kiện đã hủy coi như không tồn tại | SRC-1#L409, SRC-1#L410, SRC-1#L411, SRC-1#L412 |
| K-13 | Google Calendar chỉ nhận tên múi giờ IANA, vì vậy tên múi giờ Windows được ánh xạ, múi giờ công ty là mặc định dự phòng, và múi giờ được đặt rõ ở mọi lệnh ghi | SRC-1#L416, SRC-1#L484 |
| K-14 | Google Meet cần tài khoản Google để chủ trì hoặc cho người vào, vì vậy alias tham gia như khách; việc tạo Meet bị giới hạn tần suất; Workspace admin phải bật Meet API cho cuộc họp mở | SRC-1#L418, SRC-1#L419, SRC-1#L420 |
| K-15 | Quyền Drive tính theo tài khoản, vì vậy backend tách các alias với nhau và với file riêng của hub bằng thẻ chủ sở hữu (tối đa 124 byte) trong mọi truy vấn và kiểm quyền sở hữu ở mọi mục, và chỉ nhận diện mục bằng id | SRC-1#L422, SRC-1#L423, SRC-1#L427 |
| K-16 | Dung lượng Google Workspace là một kho chung của cả tổ chức, vì vậy app tự kiểm và báo hạn mức của từng alias | SRC-1#L425, SRC-1#L485 |
| K-17 | Alias user không có link tải của Google, vì vậy backend stream hoặc chuẩn bị mọi lượt tải và xem trước sau khi kiểm quyền; file lớn tải thẳng lên Google qua phiên resumable do backend mở và kiểm | SRC-1#L428, SRC-1#L429 |
| K-18 | Trạng thái Drive theo người dùng (gắn sao, lần xem gần nhất, các trường chủ sở hữu và người chia sẻ) thuộc về hub, vì vậy trạng thái từng alias giữ trong app và các trường về người bị gỡ trước khi tới trình duyệt | SRC-1#L424, SRC-1#L446 |
| K-19 | Mục Drive trong thùng rác coi như không tồn tại, trừ thao tác Restore và Delete forever; mọi lệnh ghi Drive được xác nhận bằng đọc lại mục đó | SRC-1#L426, SRC-1#L433 |
| K-20 | Chia sẻ tới một alias thuộc chính hub sở hữu mục đó bị từ chối trước khi gọi Google | SRC-1#L431 |
| K-21 | Google không cho biết một lượt chia sẻ dành cho alias nào qua tìm kiếm, activity hay token: chia sẻ Editor xác định từ Drive, chia sẻ Viewer và Commenter từ mail mời của Google (chỉ nhận khi DMARC pass khớp google.com, và chỉ đọc phần HTML đã escape), chia sẻ qua link không xác định được | SRC-1#L437, SRC-1#L438, SRC-1#L440, SRC-1#L441, SRC-1#L442 |
| K-22 | Danh sách Shared-with-me của hub là tập ứng viên và là căn cứ cho việc lượt chia sẻ còn hay không, vì mail thông báo tồn tại lâu hơn lượt chia sẻ | SRC-1#L436, SRC-1#L443 |
| K-23 | Google giới hạn kết quả export ở 10 MB, vì vậy lỗi vì kích thước được giải thích là lỗi kích thước, không phải bị từ chối quyền, và file lớn mở qua API đọc hoặc trình soạn của Google | SRC-1#L444, SRC-1#L454 |
| K-24 | Lưu tài liệu trong app phải yêu cầu rõ kiểu Doc gốc, chỉ sửa qua HTML sạch, không lưu bảng tính qua vòng CSV mà không cảnh báo mất công thức, và không bao giờ xóa revision | SRC-1#L447, SRC-1#L448, SRC-1#L450, SRC-1#L453 |
| K-25 | Lệnh Docs và Sheets dùng scope Drive với các API đó bật trên cloud project, thay vì thêm scope delegation | SRC-1#L457 |
| K-26 | Alias không phải danh tính Google, vì vậy mở trình soạn của Google dùng một tài khoản Cloud Identity Free riêng cho mỗi alias, chỉ để soạn, địa chỉ suy ra từ alias, tạo ở lần dùng đầu, trong số licence miễn phí (mặc định 50), ở một OU riêng tắt cấp licence tự động | SRC-1#L462, SRC-1#L463, SRC-1#L464, SRC-1#L465, SRC-1#L467 |
| K-27 | App tự là nhà cung cấp danh tính OIDC và mọi lần đăng nhập bắt đầu ở Google; discovery khai authorization-code flow với PKCE (S256), endpoint userinfo và scope profile; token mang địa chỉ danh tính ở cả subject và email | SRC-1#L468, SRC-1#L469, SRC-1#L470 |
| K-28 | Phiên app sang endpoint SSO qua một ticket dùng một lần, đặt cookie SameSite=Lax với path hẹp; đăng xuất app không kết thúc phiên Google; file mở trong tab mới qua trang chọn tài khoản có điền sẵn địa chỉ danh tính | SRC-1#L472, SRC-1#L473, SRC-1#L474, SRC-1#L475 |
| K-29 | Mọi Google API app gọi đều được bật trong project của service account, và một bước kiểm sẵn sàng tự động tách nguyên nhân (API chưa bật, thiếu quyền, scope chưa ủy quyền, hộp thư thiếu hoặc bị khóa) | SRC-1#L481 |
| K-30 | Có production và một môi trường staging tách hẳn, phát hành tự động có kiểm sau phát hành và rollback một bước; cài đặt khai báo theo môi trường, bí mật nằm trong kho bí mật được quản lý | SRC-1#L94, SRC-1#L95 |
| K-31 | Nội dung mail, lịch và file nằm ở Google, app chỉ giữ ngắn hạn trong bộ nhớ tạm riêng tự dọn; app chỉ lưu đăng nhập, phiên và chỉ mục, cộng chữ ký và logo chữ ký của từng alias | SRC-1#L15, SRC-1#L97, SRC-144#L52 |
| K-32 | Đăng nhập bằng địa chỉ alias và mật khẩu, app là nhà cung cấp danh tính, không dùng Google OAuth; stack không bắt buộc Next.js, frontend, backend và hosting được chọn qua so sánh trong DSN | SRC-2#L27, SRC-3#L22 |
| K-33 | Đây là bản refactoring của app hiện tại; mã nguồn ở /Users/honda/InApps/projects/inapps-alias-mail/ là nguồn tham khảo | SRC-2#L21, SRC-2#L22, SRC-3#L22 |
| K-34 | Tài liệu dự án (BRIEF, SPEC, DSN, PLAN) viết bằng tiếng Việt; SRC giữ nguyên ngôn ngữ gốc | SRC-3#L19 |
| K-35 | Hạn chót cho bản phát hành đầu là 15/11/2026 | SRC-4#L27 |
| K-36 | Môi trường staging đã có Workspace tenant, hub thử nghiệm, Google Cloud project và domain | SRC-4#L29, SRC-4#L30 |
| K-37 | Lúc ra mắt có 5 hub và 60 alias | SRC-4#L18 |

## 7. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |
| ASM-01 | Mã băm mật khẩu của app cũ dùng lại được trong app mới, nên alias không phải đặt lại mật khẩu khi chuyển (C-88) | Dev, trong spike, trước khi viết DSN |
| ASM-02 | "15 Nov" (SRC-4#L27) là ngày 15/11/2026; ngân sách chưa được nêu, ước lượng ở bước estimate sẽ là căn cứ | HoaNguyen, trước khi duyệt BRIEF-1 |
| ASM-03 | Phạm vi là toàn bộ 85 feature của SRC-1 với đúng độ ưu tiên ghi trong SRC-1, cộng C-86 và C-87; owner trả lời "dựa theo yêu cầu cũ là thế" (SRC-3#L18) | HoaNguyen, trước khi duyệt BRIEF-1 |
| ASM-05 | Ngoài NG-01 tới NG-05, không có gì trong SRC-1 nằm ngoài phạm vi | HoaNguyen, trước khi duyệt BRIEF-1 |
| ASM-06 | admin@inapps.net (SRC-4#L33) là tài khoản Admin trong app (A-02), theo seed ở scripts/local/env.js:19 của repo cũ; G-06 nhắm vào vai trò này, còn super admin Workspace và người giữ tài khoản hub thuộc RISK-08 | HoaNguyen, trước khi duyệt BRIEF-1 |

## 8. Risks

| Code | Risk | Impact | Mitigation |
| --- | --- | --- | --- |
| RISK-01 | Tìm kiếm Gmail với địa chỉ alias rỗng trả về toàn bộ hộp thư hub (SRC-1#L392) | Lộ mail của mọi alias cùng hub | Mọi truy vấn hộp thư và kiểm quyền sở hữu thất bại trước khi gọi Google khi địa chỉ alias rỗng, có test tự động canh |
| RISK-02 | Một lần sửa danh sách scope delegation làm rơi một quyền (SRC-1#L388) | Mọi lần đổi token hỏng cho mọi alias trên mọi hub, có thể tới một giờ sau khi sửa | Một danh sách scope chuẩn; lấy token cho từng scope sau mỗi lần sửa |
| RISK-03 | Mail thông báo chia sẻ Drive bị giả được chấp nhận làm bằng chứng (SRC-1#L441, SRC-1#L442) | Một alias thấy file dành cho alias khác | Chỉ nhận bằng chứng từ phần HTML đã escape do Google viết, có DMARC pass; công tắc tắt một bước; test giả mạo ở mỗi bản phát hành |
| RISK-04 | Hành vi của Google với danh tính chỉ-soạn chỉ được xác nhận bằng test thật (SRC-1#L464) | Luồng mở bằng Google có thể ngừng chạy khi Google thay đổi | Smoke test với dịch vụ Google thật ở staging (SRC-1#L103) |
| RISK-05 | Gói Cloud Identity Free không hủy được sau khi thêm và mặc định chỉ có 50 licence miễn phí (SRC-1#L465), ít hơn 60 alias lúc ra mắt (SRC-4#L18) | Tài khoản Google của công ty bị thay đổi vĩnh viễn; alias thứ 51 dùng trình soạn Google sẽ không tạo được danh tính | Chỉ tạo danh tính ở lần dùng đầu, chặn ở trần kèm thông báo rõ, báo trước cho giám đốc; hỏi Google cách tăng số licence miễn phí |
| RISK-06 | 88 capability và 112 ràng buộc nền tảng Google trong phạm vi, với hạn chót 15/11/2026 (SRC-4#L27), còn 19 ngày tính từ 27/10/2026 | Không kịp làm toàn bộ phạm vi trước hạn chót | Owner chọn phần phải chạy vào 15/11/2026; phần còn lại vào các pha sau; viết SPEC outline cho mọi module để ước lượng |
| RISK-07 | Trang trợ giúp Google nói nhiều người không được dùng chung một licence Workspace; mô hình nhiều nhân viên trên một hub chưa được xác nhận là hợp điều khoản | Google có thể khóa hoặc tính phí các hub, mục tiêu G-02 mất ý nghĩa | Xin xác nhận bằng văn bản từ Google hoặc reseller trước khi đầu tư vào các pha sau |
| RISK-08 | Người giữ mật khẩu tài khoản hub và super admin Workspace đọc được mọi mail trong hub trực tiếp trên Gmail, vì Google là nơi lưu (SRC-1#L15) | App không chặn được đường này, G-06 chỉ đạt trong phạm vi app | Không ai dùng đăng nhập tương tác vào hub, chỉ truy cập qua delegation; bật audit log của Workspace; kiểm khả năng khóa đăng nhập hub trong spike |

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-10-27 | Claude | Bản nháp đầu từ SRC-1, SRC-2 và SRC-3, viết bằng tiếng Việt |
| 0.1.0 | 2026-10-27 | HoaNguyen | Approved |
| 1.0.0 | 2026-10-27 | HoaNguyen | Approved revision of 0.1.0 (major): G-06 và C-87: admin truy cập hộp thư alias luôn để lại dấu vết alias thấy được (SRC-8#L80) |
| 1.1.0 | 2026-11-30 | HoaNguyen | Approved revision of 1.0.0 (minor): K-31: cho app lưu chữ ký và logo theo alias (SRC-144#L52, SRC-147); review skipped: SPEC-1, SPEC-4 chỉ repin BRIEF-1; SPEC-2 0.8.0 phần SRC-85 chấp nhận chưa review |
