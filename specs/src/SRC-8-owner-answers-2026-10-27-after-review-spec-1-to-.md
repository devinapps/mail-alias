---
id: SRC-8
title: Owner answers 2026-10-27 after review SPEC-1 to SPEC-4
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-10-27
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-27
approved_hash: sha256:c7eb032c0c24b54b965c2115
---
Owner answers, questions after review of SPEC-1 to SPEC-4, 2026-10-27 (owner: HoaNguyen)

Mỗi câu kèm đề xuất. Trả lời "theo đề xuất" hoặc ghi số câu muốn đổi.

## SPEC-1

- **R-04**: Dấu cách và ký tự điều khiển có được dùng trong mật khẩu không, chữ có dấu như "đ", "Ê" có tính cho luật chữ thường và chữ hoa không, và độ dài tối đa là bao nhiêu? (đề xuất: cho dấu cách, cấm ký tự điều khiển, chữ có dấu tính là chữ cái, tối đa 128 ký tự để băm không bị lạm dụng)
- **R-05**: Các biên thời gian theo đề xuất có đúng không: phiên hết hạn khi tuổi ≥ 24 giờ (đúng 24 giờ là hết); khóa tạm mở khi đã khóa ≥ 15 phút; lần sai cách đúng 15 phút không còn trong cửa sổ của R-12; phiên hết hạn biến khỏi kho trong tối đa 24 giờ; "tròn 1 năm" của R-19 là cùng ngày năm sau theo múi giờ công ty (29/2 thành 28/2); "thời gian tương tự" của R-02 là trung vị của 100 lần đo chênh dưới 50 ms?
- **R-08**: Cảnh báo cho cùng một alias có được gộp, ví dụ tối đa một email mỗi giờ cho mỗi alias (đề xuất), để alias bấm đăng nhập nhiều lần không làm ngập hộp thư vận hành?
- **R-10**: Giao diện người dùng dùng tiếng Việt hay tiếng Anh, vì SRC-1 cho chuỗi tiếng Anh ("Password updated", "Forgot password? Contact your admin", "not set up correctly, contact your admin") còn SPEC có chuỗi tiếng Việt? (đề xuất: tiếng Việt cho mọi chuỗi, dịch các chuỗi tiếng Anh của SRC-1)
- **R-12**: Ngữ nghĩa khóa theo đề xuất có đúng không: chính lần sai thứ 5 (hay thứ 20 theo IP) nhận thất bại chung, từ lần thứ 6 mới nhận 429; lần thử trong lúc khóa không được đếm và không gia hạn khóa; đúng mật khẩu nhưng bị từ chối (tài khoản bị tắt, setup incomplete, clean-up pending) nhận thất bại chung và được đếm như lần sai; địa chỉ hoặc mật khẩu rỗng nhận thất bại chung và chỉ đếm theo IP; đăng nhập thành công không xóa bộ đếm IP; admin đặt mật khẩu tạm gỡ khóa của tài khoản; khóa phát sinh ở bước đổi mật khẩu không kết thúc phiên đang mở nhưng bước đổi mật khẩu trả 429; lần sai thứ 5 tạo hai bản ghi audit (thất bại và khóa), lần thử bị 429 tạo một bản ghi, và target của địa chỉ không tồn tại là chính chuỗi địa chỉ đã chuẩn hóa?
- **R-12**: Nếu cả văn phòng ra Internet qua một IP chung, ngưỡng 20 lần sai theo IP có thể khóa mọi người cùng lúc; có danh sách IP văn phòng dùng ngưỡng riêng không, và IP client lấy từ đâu khi qua proxy? (đề xuất: IP văn phòng khai trong cấu hình dùng ngưỡng 100; IP lấy từ proxy tin cậy đầu tiên của hạ tầng; IPv6 đếm theo dải /64)
- **R-14**: Đặt mật khẩu tạm cho tài khoản bị tắt hay setup incomplete có được phép không, và khi có nhiều lần đặt lại trước lần đăng nhập kế tiếp thì thông báo liệt kê tất cả hay chỉ lần cuối? (đề xuất: được phép; liệt kê mọi lần từ lần đăng nhập trước; hai admin đặt lại cùng lúc thì lần ghi sau thắng và thông báo nêu đúng admin của lần ghi sau)
- **R-15**: BRIEF-1/G-06 đo "0 đường trong app cho phép admin đọc nội dung email", nhưng lựa chọn (a) ở SRC-6#L17 chấp nhận admin đọc được qua mật khẩu tạm miễn là để lại dấu vết; chọn sửa BRIEF-1/G-06 thành "mọi lần admin truy cập hộp thư alias đều để lại dấu vết alias thấy được" (đề xuất, cần revision BRIEF-1, giữ được quy trình khôi phục qua admin), hay đổi cơ chế đặt lại mật khẩu để admin không bao giờ biết mật khẩu dùng được?
- **R-15**: Lịch sử bảo mật có thời hạn lưu không? (đề xuất: giữ suốt đời tài khoản, tách khỏi audit vốn bị xóa khi tròn 1 năm, và xóa cùng tài khoản)
- **R-17**: Các điểm vai trò theo đề xuất có đúng không: "alias đang dùng" là alias có hub; xác nhận được kiểm ở server; cấp cho người đã là admin hoặc thu hồi của người không phải admin là thao tác không đổi gì và trả thành công; thu hồi vai trò của login chỉ admin (không có hub) bị từ chối; đích không tồn tại bị từ chối; admin không xem được lịch sử bảo mật của người khác ngoài nhật ký audit; từ chối do vai trò (R-16) và do phải đổi mật khẩu (R-14) đều trả mã 403?
- **R-20**: Khi chuyển, theo đề xuất có đúng không: giữ nguyên trạng thái tài khoản và cờ phải đổi mật khẩu; bỏ mọi phiên cũ (mọi người đăng nhập lại); chuẩn hóa địa chỉ về chữ thường, và bản ghi trùng sau chuẩn hóa hoặc tên hiển thị rỗng hay dài hơn 100 ký tự được liệt kê để admin xử lý trước khi chuyển; lịch sử bảo mật bắt đầu từ ngày chuyển; mã băm không thỏa R-03 được băm lại bằng thuật toán hiện tại ở lần đăng nhập thành công đầu tiên?

## SPEC-2

- **R-02**: Khi tạo tài khoản, server báo mọi lỗi đầu vào cùng lúc hay chỉ lỗi đầu tiên; tên và địa chỉ có được bỏ khoảng trắng hai đầu trước khi kiểm; 100 ký tự đếm thế nào; và khi nhiều hub cùng ít tải nhất thì ô chọn mặc định hub nào? (đề xuất: báo mọi lỗi cùng lúc; bỏ khoảng trắng hai đầu như lúc đăng nhập ở SRC-1#L107; đếm ký tự Unicode sau chuẩn hóa NFC; khi hòa chọn hub được thêm sớm nhất)
- **R-04**: Khi gửi lại một alias đang setup incomplete, admin chỉ thử lại với hub đã chọn hay được đổi hub; và khi một địa chỉ đang được cấp phát hoặc một hub còn đúng một chỗ, yêu cầu thứ hai (gửi lại, xóa, hay tạo alias khác trên cùng hub) bị từ chối ngay hay chờ? (đề xuất: chỉ thử lại với hub đã chọn, muốn đổi hub thì xóa rồi tạo lại; yêu cầu thứ hai bị từ chối ngay với thông báo "đang xử lý", và chỗ trống tính cả các lần tạo đang chạy)
- **R-10**: Admin có tự tắt login của mình, hay tắt hoặc xóa admin enabled cuối cùng được không? (đề xuất: không, giống quy tắc không hạ vai trò admin cuối cùng ở SRC-1#L110)
- **R-12**: Với alias dạng group, giới hạn 30 alias trên một user của Google không còn trực tiếp áp dụng (SRC-1#L376); sức chứa mặc định của hub vẫn là 30 hay đặt theo giới hạn nào khác? (đề xuất: vẫn mặc định 30 như chính sách của công ty, sửa được 1 đến 30 theo SRC-7#L29)
- **R-13**: Admin tắt (không retire) một hub còn alias, hoặc đặt sức chứa nhỏ hơn tải hiện có, thì bị từ chối hay được phép? (đề xuất: tắt hub còn alias bị từ chối, muốn ngừng hub thì retire; sức chứa nhỏ hơn tải được lưu, hub chỉ ngừng nhận alias mới cho tới khi tải nhỏ hơn sức chứa, không alias nào bị chuyển đi)
- **R-14**: Khi admin xác nhận một chênh lệch, app làm gì cho từng loại (Google có mà app không có; app có mà Google không chuyển về hub; tải lưu lệch), và các việc hằng ngày của SPEC này (đối soát, health check) chạy lúc mấy giờ? (đề xuất: chỉ cập nhật tải lưu và đánh dấu đã xem, không tự tạo hay gỡ gì trên Google, admin dùng chức năng tạo hoặc xóa để sửa; chạy lúc 02:00 giờ công ty)
- **R-15**: SRC-1#L314 chỉ cho mạo danh hub và quản trị viên directory, nhưng các luồng R-07, R-13, R-17, R-18 cần thêm bốn loại hộp thư trên; cho mạo danh có giới hạn bốn loại này không? (đề xuất: có, mỗi loại chỉ trong đúng luồng của nó, danh sách hộp thư kiểm tra và hộp thư liên kết đặt trong cấu hình môi trường)
- **R-17**: Hộp thư liên kết do ai đặt và phải là gì; tiêu đề hay nội dung chỉ có khoảng trắng có tính là rỗng; và bấm xác nhận hai lần hay gửi lại sau lỗi có gửi trùng không? (đề xuất: admin khác đặt khi tạo hoặc sửa login admin, phải là hộp thư nhân viên có licence, không phải hub, alias hay hộp thư kiểm tra, và "gửi được" là app mạo danh được nó; chỉ khoảng trắng tính là rỗng; mỗi lần xác nhận gửi đúng một đợt, nút bị khóa khi đang gửi, và có nút "gửi lại cho các alias lỗi" chỉ gửi tới người lỗi)
- **R-21**: Retire một hub thì hub đích của từng alias do admin chọn hay app tự chọn, và khi tổng chỗ trống không đủ hoặc hub còn alias ở setup incomplete hay clean-up pending thì sao? (đề xuất: app đề xuất hub ít tải nhất cho từng alias trong preview, admin xác nhận; không đủ chỗ thì từ chối toàn bộ trước khi ghi; alias setup incomplete hay clean-up pending phải được xóa hoặc hoàn tất trước)
- **R-22**: Ai chạy chuyển dữ liệu từ app cũ, và alias đang disabled hoặc clean-up pending ở app cũ sang app mới ở trạng thái nào? (đề xuất: vận hành chạy bằng công cụ có preview theo R-21; alias disabled sang disabled sau khi kiểm ready, alias clean-up pending sang clean-up pending với phần còn sót)

## SPEC-3

- **R-05**: Một hội thoại hiện trong mọi view có ít nhất một thư của alias ở view đó, số thư trên dòng chỉ đếm thư của alias ở view đó, và xóa luôn áp dụng cho cả hội thoại chứ không cho từng thư? (đề xuất: có, giống Gmail, và SRC-1#L136 nói alias xóa "a conversation")
- **R-06**: Trạng thái ban đầu của thư mới với mỗi alias là: chưa đọc với alias nhận, đã đọc với alias tự gửi, spam khi Google gắn SPAM lúc thư tới, còn lại active? (đề xuất: có, giống một hộp thư riêng)
- **R-07**: Thứ tự và thời gian dựa trên thời điểm hub nhận hoặc gửi thư (không theo header Date do người gửi viết), thư alias trả lời trong hội thoại có đẩy hội thoại lên đầu Inbox, Load more tiếp ngay sau hội thoại cuối đã hiện không trùng không sót, và ba tên người gửi đếm mỗi người một lần kể cả chính alias (hiện là "tôi")? (đề xuất: có cả bốn, giống Gmail)
- **R-07**: Thời gian tương đối làm tròn xuống: dưới 1 phút hiện "vừa xong", dưới 60 phút hiện "N phút trước", còn lại "N giờ trước", và ngày hiện dạng dd/mm, thêm năm khi khác năm hiện tại? (đề xuất: có)
- **R-08**: "To:" trên dòng Sent chỉ đếm người nhận To, không đếm Cc và Bcc? (đề xuất: có, đúng chữ "To" của SRC-1#L126)
- **R-10**: Tiêu đề rỗng và nội dung rỗng được gửi, và app không đặt giới hạn số người nhận ngoài giới hạn của Google? (đề xuất: có cả hai)
- **R-13**: Tiền tố trả lời "đã có" là "Re:" so không phân biệt hoa thường, có hoặc không có dấu cách, không nhận "Aw:", "TL:"; chuyển tiếp không thêm "Fwd:" khi tiêu đề đã bắt đầu bằng "Fwd:"; Reply all dùng Reply-To thay người gửi như Reply; và khi trả lời chỉ còn người nhận rỗng thì ô To để trống cho alias tự điền? (đề xuất: có cả bốn)
- **R-17**: Với thư nhiều alias cùng hub sở hữu, app tự đếm 30 ngày theo từng alias kể từ lúc thư vào Trash hoặc Spam của alias đó (DF-04), chỉ gắn label TRASH chung của Gmail khi mọi alias sở hữu thư đã xóa, và Not spam của bất kỳ alias nào gỡ label SPAM chung để Gmail không dọn thư khỏi Inbox của alias đó, còn Spam của alias khác lấy từ trạng thái riêng trong app? (đề xuất: có, vì R-06 giữ trạng thái theo alias và SRC-1#L391 nói label là của cả hộp thư)
- **R-17**: Undo còn dùng được ở đúng giây thứ 10, mất khi tải lại trang hay rời màn hình, và thư mới tới một hội thoại alias đã xóa thì vào Inbox của alias? (đề xuất: có cả ba, giống Gmail)
- **R-19**: Đính kèm gốc khi chuyển tiếp không tính vào 50 MB tệp chưa gửi, gỡ tệp hay đóng bản soạn trả lại hạn mức ngay và xóa bản tạm, phần tệp server đã nhận khi từ chối giữa chừng bị xóa ngay, và alias được mở nhiều bản soạn cùng lúc? (đề xuất: có cả bốn)
- **R-20**: Link tải sống đúng 5 phút (còn dùng được tới 4 phút 59 giây, hết hạn ở 5 phút 0 giây), và 1 giờ của bản tạm tính từ lần dùng cuối, vì vậy Retry trong vòng 1 giờ sau lần gửi lỗi không phải tải lại? (đề xuất: có cả hai)
- **R-21**: Phần văn bản thuần rỗng hoặc chỉ có khoảng trắng tính là "không có", vì vậy app hiện bản HTML? (đề xuất: có)
- **R-25**: Tìm kiếm chỉ trong Inbox, Sent và Imported, không trong Spam và Trash? (đề xuất: có, giống Gmail mặc định)
- **R-26**: Kết quả chạy thử cho admin chỉ hiện số thư theo view đích, không hiện tiêu đề, người gửi hay nội dung từng thư? (đề xuất: có, để không trái BRIEF-1/G-06 và R-29)
- **R-26**: Thư hộp thư cũ nhận qua địa chỉ khác được gắn với alias bằng bản ghi sở hữu của ImportRun (ngoại lệ của R-01 chỉ cho alias đích, không cho alias cùng hub)? (đề xuất: có)
- **R-26**: Draft của hộp thư cũ không được chép mà được đếm riêng và báo trong ImportRun, thư đã lưu trữ (không ở Inbox) vào Imported, và label riêng bị bỏ qua? (đề xuất: có cả ba)
- **R-27**: Kiểm trùng Message-ID chỉ trong thư đã thuộc alias đích (R-01 hoặc ImportRun của nó), không trong toàn hub, và thư không có Message-ID được chép rồi ghi vào ImportRun để lần chạy lại không chép nữa? (đề xuất: có cả hai, để không mất thư khi alias cùng hub có thư cùng Message-ID)
- **R-29**: Tiêu đề, nội dung và tên tệp không bao giờ được ghi vào log, còn địa chỉ người gửi, người nhận chỉ được ghi dạng che (ví dụ l***@company-domain)? (đề xuất: có)
- **R-30**: Thời gian đo từ lúc người dùng bấm tới khi danh sách hoặc thư hiện trên trình duyệt, với dữ liệu staging 200 hội thoại mỗi alias và thư cỡ tới 100 KB không kể đính kèm? (đề xuất: có)

## SPEC-4

- **R-02**: Hai lần phát hành có được chạy cùng lúc không? (đề xuất: không; lần thứ hai bị từ chối tới khi lần đầu kết thúc, để chỉ một bản đi lên production tại một thời điểm)
- **R-02**: Một bản failed vì lỗi tạm ở bước production, hoặc một bản đã rolled back, có được đưa lên lại bằng chính artifact đó không? (đề xuất: không; luôn build bản mới và chạy lại staging, vì vậy mọi bản lên production đều vừa qua staging)
- **R-03**: Sau một lần rollback (v2 về v1), có được rollback tiếp từ v1 về v0 không? (đề xuất: không; chỉ một bước tính từ lần phát hành gần nhất)
- **R-10**: Thời gian bảo trì có kế hoạch có được trừ khi tính độ sẵn sàng 99,5 % không? (đề xuất: không trừ, để con số phản ánh đúng thời gian người dùng không dùng được app)
- **R-10**: "Ngày lễ Việt Nam" có gồm ngày nghỉ bù và các ngày nghỉ Tết theo thông báo hằng năm của nhà nước không? (đề xuất: có, dùng lịch nghỉ chính thức công bố hằng năm)
- **R-11**: Một sự cố kéo dài gửi một cảnh báo hay một cảnh báo cho mỗi request hoặc mỗi lượt health check? (đề xuất: một cảnh báo khi sự cố bắt đầu, nhắc lại mỗi giờ khi còn, và một cảnh báo khi hết)
- **R-11**: Người dùng của một hub đang sự cố thấy câu thông báo nào? (đề xuất: "Hộp thư tạm thời không truy cập được, đội vận hành đã được báo. Mã tham chiếu: <ID>")
- **R-18**: Bản ghi audit của một thay đổi feature switch ghi actor là người commit thay đổi cấu hình hay danh tính của pipeline phát hành? (đề xuất: người commit, vì cần trả lời "ai đã làm")
- **R-18**: Bản ghi audit được phép còn tối đa bao lâu sau lúc tròn một năm trước khi bị xóa? (đề xuất: tối đa 24 giờ, vì lượt dọn chạy mỗi ngày)

A: Đồng ý theo đề xuất cho cả 49 câu trong docs/cau-hoi-sau-review-2026-10-27.md, kể cả sửa BRIEF-1/G-06 thành "mọi lần admin truy cập hộp thư alias đều để lại dấu vết alias thấy được".
