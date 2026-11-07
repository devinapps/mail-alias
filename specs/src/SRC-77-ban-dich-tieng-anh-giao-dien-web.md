---
id: SRC-77
title: Bản dịch tiếng Anh giao diện web
version: 1.0.0
status: approved
owner: HoaNguyen
kind: standing-decisions
received: 2026-11-07
from: Claude
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-07
approved_hash: sha256:dbe1e5245575de87c145eb66
---
Bản dịch do Claude soạn theo SRC-76#L22 và SRC-76#L24 ("Claude dịch, bạn duyệt"), chờ owner duyệt. Ngày soạn 2026-11-07.

Phạm vi: mọi chuỗi giao diện web hiển thị cho người dùng, gom từ `apps/web/src/i18n/vi.ts`, các hằng `*Strings` trong `apps/web/src/mail`, `calendar`, `drive`, và chữ viết trực tiếp trong component (`CalendarScreen.tsx`, `AppNav.tsx`, `ConversationScreen.tsx`, `AccountsPage.tsx`, `mail/time-format.ts`, `limits/validate-file-size.ts`). Thông báo lỗi nội bộ dành cho lập trình viên (ví dụ "Phản hồi ... sai hình dạng", "Mail API trả ${status}") không dịch vì không hiện như chữ giao diện.

Quy ước:
- Chữ trong cột English là bản hiện khi người dùng chọn English. Cột Tiếng Việt là chữ hiện có, giữ nguyên.
- Biến giữ nguyên dạng `${...}` hay `{...}`.
- Số ít, số nhiều: chuỗi có số đếm dùng dạng số ít khi số là 1 và số nhiều khi khác 1 (ví dụ "1 item", "2 items"; "1 guest", "3 guests"; "1 account", "5 accounts"). Bảng dưới ghi dạng số nhiều.
- Ngày: tiếng Anh giữ dạng dd/mm hay dd/mm/yyyy như tiếng Việt (SRC-76#L38); tên thứ và tên tháng bằng tiếng Anh. `${MonthName}` là tên tháng đầy đủ tiếng Anh (January … December) lấy từ `Intl.DateTimeFormat('en-US', { month: 'long' })`.
- "Retry" có trong bản Việt ở màn soạn thư và giữ nguyên; chữ tiếng Việt "Thử lại" ở chỗ khác dịch là "Retry" (bảng Chung).
- Tên riêng giữ nguyên: InApps, Google, Google Meet, Meet, Workspace, Drive, Mail Alias.
- Chữ đã là tiếng Anh trong bản Việt (Inbox, Sent, Spam, Trash, Imported, Reply, Reply all, Forward, To, Cc, Bcc, Send, Retry, Message sent, Undo, Restore, Not spam, Move to Inbox, Mark unread, Try again, Load more, This message is not available., Attachments are still uploading., Join, PIN, New, New folder, File upload, Untitled folder, Download, Share, Share "${name}", My Drive, Recent, Starred, Name, Location, Owner, Last modified, Size, Shared, Move to, Move here, Move to trash, Delete forever, Rename, Storage usage unavailable, Email, Alias, Admin, Hub) giữ nguyên ở cả hai ngôn ngữ, không liệt kê lại bên dưới.

## Chung và thanh trên

| Tiếng Việt | English |
| --- | --- |
| Đang tải… | Loading… |
| Thử lại | Retry |
| Đóng | Close |
| Hủy | Cancel |
| Lưu | Save |
| Xong | Done |
| Xem thêm | Show more |
| Lọc | Filter |
| Chi tiết | Details |
| Chưa kiểm tra được phiên đăng nhập. | We couldn't check your sign-in session. |
| Hộp thư | Mail |
| Lịch | Calendar |
| Ứng dụng | Apps |
| Quay lại | Back |
| vừa xong | just now |
| ${n} phút trước | ${n} min ago |
| ${n} giờ trước | ${n}h ago |
| Tệp vượt giới hạn ${limit}. | File exceeds the ${limit} limit. |
| Tiếng Việt | Tiếng Việt |
| English | English |
| Ngôn ngữ | Language |
| Giao diện | Theme |
| Sáng | Light |
| Tối | Dark |
| Theo hệ thống | System |

## Đăng nhập và tài khoản

| Tiếng Việt | English |
| --- | --- |
| Đăng nhập | Sign in |
| Mật khẩu đã được cập nhật. Hãy đăng nhập lại bằng mật khẩu mới. | Your password has been updated. Sign in again with your new password. |
| Địa chỉ email | Email address |
| Mật khẩu | Password |
| Đang đăng nhập… | Signing in… |
| Quên mật khẩu? | Forgot password? |
| Liên hệ admin | Contact your admin |
| Địa chỉ hoặc mật khẩu không đúng. | Incorrect address or password. |
| Quá nhiều lần thử, thử lại sau ${minutes} phút | Too many attempts, try again in ${minutes} minutes |
| Tài khoản chưa thiết lập đúng, liên hệ admin. | Your account isn't set up correctly. Contact your admin. |
| Hộp thư tạm thời không truy cập được, đội vận hành đã được báo. Mã tham chiếu: ${referenceId} | Your mailbox is temporarily unavailable and the operations team has been notified. Reference: ${referenceId} |
| Không đăng nhập được. Hãy thử lại. | Couldn't sign in. Please try again. |
| Mã tham chiếu: ${referenceId} | Reference: ${referenceId} |
| Đổi mật khẩu | Change password |
| Mật khẩu hiện tại | Current password |
| Mật khẩu mới | New password |
| Nhập lại mật khẩu mới | Confirm new password |
| Đang đổi… | Changing… |
| Yêu cầu của mật khẩu mới | New password requirements |
| Có ít nhất 8 ký tự | At least 8 characters |
| Có nhiều nhất 128 ký tự | At most 128 characters |
| Có chữ thường | A lowercase letter |
| Có chữ hoa | An uppercase letter |
| Có chữ số | A number |
| Có ký tự đặc biệt | A special character |
| Không chứa ký tự điều khiển | No control characters |
| Mật khẩu nhập lại không khớp với mật khẩu mới. | The confirmation doesn't match the new password. |
| Mật khẩu hiện tại không đúng. | Your current password is incorrect. |
| Mật khẩu mới phải khác mật khẩu hiện tại. | The new password must be different from the current one. |
| Mật khẩu mới chưa đạt các yêu cầu sau: | The new password doesn't meet these requirements: |
| Không đổi được mật khẩu. Hãy thử lại. | Couldn't change the password. Please try again. |
| Thông báo đặt lại mật khẩu | Password reset notices |
| Lịch sử bảo mật | Security history |
| Chưa có hoạt động nào. | No activity yet. |
| Không tải được lịch sử bảo mật. Hãy thử lại. | Couldn't load security history. Please try again. |
| Hoạt động khác | Other activity |
| Loại | Type |
| Người thực hiện | Performed by |
| Thời điểm | Time |
| Địa chỉ nguồn | Source address |
| Đặt lại mật khẩu | Reset password |
| Đăng xuất | Sign out |
| Không đăng xuất được. Hãy thử lại. | Couldn't sign out. Please try again. |
| Đăng xuất thất bại (${status}) | Sign-out failed (${status}) |

## Hộp thư

| Tiếng Việt | English |
| --- | --- |
| Các danh sách thư | Mail folders |
| Soạn thư | Compose |
| Tìm thư | Search mail |
| Kết quả cho "${q}" | Results for "${q}" |
| Từ khóa tìm | Search terms |
| Tìm | Search |
| Từ khóa tìm dài tối đa 200 ký tự. | Search terms can be at most 200 characters. |
| Đang tìm… | Searching… |
| Không tìm thấy thư nào. | No messages found. |
| Không tìm được với từ khóa này. Hãy đổi từ khóa rồi thử lại. | Couldn't search with these terms. Change them and try again. |
| Chưa tìm được. Google đang tạm thời gặp lỗi. | Couldn't search. Google is having a temporary problem. |
| Không tìm được. Hãy thử lại. | Couldn't search. Please try again. |
| Thư trong Spam sẽ tự động bị xóa sau 30 ngày. | Messages in Spam are deleted automatically after 30 days. |
| Chưa tải được danh sách thư. Google đang tạm thời gặp lỗi. | Couldn't load your messages. Google is having a temporary problem. |
| Hộp thư đến trống. Thư mới gửi tới alias của bạn sẽ hiện ở đây. | Your inbox is empty. New mail sent to your alias will appear here. |
| Bạn chưa gửi thư nào. | You haven't sent any messages. |
| Không có thư rác. | No spam. |
| Thùng rác trống. Thư đã xóa được giữ 30 ngày. | Trash is empty. Deleted messages are kept for 30 days. |
| Chưa có thư nào được nhập vào. | No imported messages yet. |
| Chưa đọc | Unread |
| Tài khoản admin không có hộp thư. | Admin accounts don't have a mailbox. |
| Yêu cầu bị từ chối, chưa tải được hộp thư. | The request was denied and your mailbox couldn't be loaded. |
| Chưa tải được hội thoại. Google đang tạm thời gặp lỗi. | Couldn't load the conversation. Google is having a temporary problem. |
| Chưa tải được nội dung thư này. | Couldn't load this message's content. |
| Chưa đánh dấu chưa đọc được. Hãy thử lại. | Couldn't mark as unread. Please try again. |
| (Không có tiêu đề) | (No subject) |
| Từ: | From: |
| Tới: | To: |
| Ngày: | Date: |
| Tiêu đề: | Subject: |
| Đính kèm | Attachments |
| Đính kèm (${count}) | Attachments (${count}) |
| Tải về | Download |
| Không tải được tệp. Hãy thử lại. | Couldn't download the file. Please try again. |
| Chuyển vào Trash | Move to Trash |
| Đã chuyển hội thoại vào Trash. | Conversation moved to Trash. |
| Không tìm thấy hội thoại này. | This conversation wasn't found. |
| Không thực hiện được: hội thoại không còn ở danh sách này. | Couldn't do that: the conversation is no longer in this folder. |
| Chưa thực hiện được. Google đang tạm thời gặp lỗi. | Couldn't do that yet. Google is having a temporary problem. |
| Không thực hiện được. Hãy thử lại. | Couldn't do that. Please try again. |
| Tiêu đề | Subject |
| Nội dung (ô nội dung thư khi soạn) | Body |
| ẢNH, TÀI LIỆU, TỆP (nhãn loại tệp đính kèm; PDF giữ nguyên) | IMAGE, DOCUMENT, FILE |
| Về Hộp thư | Back to Mail |
| Chưa tải được thư gốc. Hãy thử lại. | Couldn't load the original message. Please try again. |
| Đính kèm gốc | Original attachments |
| Địa chỉ người nhận chưa đúng định dạng. | A recipient address isn't valid. |
| Cần ít nhất một người nhận ở ô To. | Add at least one recipient in To. |
| Nhiều người nhận ngăn cách bằng dấu phẩy. | Separate multiple recipients with commas. |
| Vào {date}, {from} đã viết: | On {date}, {from} wrote: |
| ---------- Thư được chuyển tiếp ---------- | ---------- Forwarded message ---------- |
| Tệp đính kèm | Attachments |
| Chọn tệp đính kèm | Choose attachments |
| Gỡ {name} | Remove {name} |
| Tiếp tục tải {name} | Resume uploading {name} |
| Đang tải lên {percent}% | Uploading {percent}% |
| Đã tải xong | Uploaded |
| Chưa tải lên được tệp. Hãy thử lại. | Couldn't upload the file. Please try again. |
| Mỗi tệp tối đa 25 MB. | Each file can be at most 25 MB. |
| Tổng dung lượng thư vượt quá 25 MB. | The message is larger than 25 MB in total. |
| Tổng dung lượng tệp chưa gửi vượt quá 50 MB. | Unsent attachments exceed 50 MB in total. |
| Thư quá lớn để gửi. | The message is too large to send. |
| Thư chưa hợp lệ: kiểm tra người nhận và nội dung. | The message isn't valid: check the recipients and content. |
| Địa chỉ của bạn chưa được phép gửi thư từ hộp thư này. | Your address isn't allowed to send from this mailbox yet. |
| Chưa gửi được. Google đang tạm thời gặp lỗi. | Couldn't send. Google is having a temporary problem. |
| Chưa gửi được. Hãy thử lại. | Couldn't send. Please try again. |
| Đây là lời mời họp | This is a meeting invitation |
| Mở trên lịch | Open in Calendar |
| Đang đồng bộ lịch… | Syncing calendar… |
| Không mở được lịch, thử lại sau | Couldn't open the calendar. Try again later. |

## Lịch

| Tiếng Việt | English |
| --- | --- |
| Lời mời chưa có trên lịch | The invitation isn't on your calendar yet |
| Hôm nay | Today |
| Trước | Previous |
| Sau | Next |
| Ngày | Day |
| Tuần | Week |
| Tháng | Month |
| Tháng ${m}/${y} | ${MonthName} ${y} |
| Chủ nhật, Thứ Hai, Thứ Ba, Thứ Tư, Thứ Năm, Thứ Sáu, Thứ Bảy | Sunday, Monday, Tuesday, Wednesday, Thursday, Friday, Saturday |
| Cả ngày | All day |
| Đang tải lịch… | Loading calendar… |
| Không tải được lịch. Hãy thử lại. | Couldn't load the calendar. Please try again. |
| Tạo sự kiện | Create event |
| Chi tiết sự kiện | Event details |
| Sự kiện mới | New event |
| Sửa sự kiện | Edit event |
| Lặp lại | Repeat |
| Không lặp | Doesn't repeat |
| Hằng ngày | Daily |
| Hằng tuần | Weekly |
| Hằng tháng | Monthly |
| Kết thúc lặp | Ends |
| Vào ngày | On |
| Sau số lần | After |
| Ngày kết thúc lặp | End date |
| Số lần | Occurrences |
| Thiếu ngày hoặc số lần kết thúc lặp | Add an end date or number of occurrences |
| Bắt đầu | Start |
| Kết thúc | End |
| Khách (cách nhau bằng dấu phẩy) | Guests (separated by commas) |
| Địa điểm | Location |
| Mô tả | Description |
| Thêm Google Meet | Add Google Meet |
| Họp truy cập mở chưa được bật. Để bật, admin Workspace vào Admin console > Apps > Google Workspace > Google Meet > Meet safety settings và cho phép người không có tài khoản Google tham gia không cần chờ cho vào. | Open-access meetings aren't turned on. To turn them on, a Workspace admin goes to Admin console > Apps > Google Workspace > Google Meet > Meet safety settings and lets people without a Google account join without waiting to be admitted. |
| Lời mời sẽ được gửi từ ${address} | Invitations will be sent from ${address} |
| Thiếu tiêu đề | Add a title |
| Thiếu giờ bắt đầu | Add a start time |
| Thiếu giờ kết thúc | Add an end time |
| Giờ kết thúc trước giờ bắt đầu | The end time is before the start time |
| Không lưu được sự kiện. Hãy thử lại. | Couldn't save the event. Please try again. |
| Sửa | Edit |
| Hủy sự kiện | Cancel event |
| Hủy sự kiện? | Cancel event? |
| Thư hủy sẽ được gửi tới ${count} khách từ ${address}. | A cancellation will be sent to ${count} guests from ${address}. |
| Xác nhận hủy | Confirm cancellation |
| Không hủy | Keep event |
| Áp dụng cho | Apply to |
| Lần này | This event |
| Mọi lần | All events |
| Trả lời | RSVP |
| Đã lưu, nhưng gửi lời mời lỗi | Saved, but sending the invitations failed |
| Gửi lại | Resend |
| Gỡ Meet | Remove Meet |
| Gỡ Meet? | Remove Meet? |
| Người có link sẽ không vào được cuộc họp nữa. | People with the link will no longer be able to join. |
| Xác nhận gỡ | Confirm removal |
| Không gỡ | Keep Meet |
| Đã gỡ Meet. Hãy gửi cập nhật cho khách. | Meet removed. Send an update to your guests. |
| Gửi cập nhật | Send update |
| Mã cuộc họp | Meeting code |
| Số quay số | Dial-in number |
| Không có cuộc họp video | No video meeting |
| Thêm Meet | Add Meet |
| Khách không có tài khoản Google có thể phải được cho vào | Guests without a Google account may need to be admitted |
| Link lấy từ nội dung lời mời | Link taken from the invitation text |
| Có cuộc họp video | Has a video meeting |
| Người tổ chức | Organizer |
| Khách | Guests |
| Không tải được sự kiện. Hãy thử lại. | Couldn't load the event. Please try again. |
| Làm mới | Refresh |
| Có lời mời bị xếp vào Spam, hãy xem thư mục Spam. | An invitation went to Spam. Check your Spam folder. |
| Lời mời vừa tới có thể vài phút sau mới hiện. | A new invitation may take a few minutes to appear. |
| Chưa đồng bộ được lời mời. Hãy bấm Làm mới. | Couldn't sync invitations. Click Refresh. |

## Drive

| Tiếng Việt | English |
| --- | --- |
| Đường dẫn thư mục | Folder path |
| Tìm trong Drive | Search in Drive |
| Gắn sao | Star |
| Đã gắn sao | Starred |
| tôi | me |
| Thư mục | Folder |
| Tệp | File |
| Chưa tải được danh sách Drive. Google đang tạm thời gặp lỗi. | Couldn't load your Drive. Google is having a temporary problem. |
| Thư mục này không còn. Đã quay về My Drive. | This folder no longer exists. You're back in My Drive. |
| Thư mục này chưa có mục nào. | This folder is empty. |
| Chưa có tệp nào được sửa gần đây. | No recently edited files. |
| Bạn chưa gắn sao mục nào. | You haven't starred anything. |
| Thùng rác trống. | Trash is empty. |
| Không tìm thấy mục nào khớp. | No matching items. |
| Mục đang chọn | Selected items |
| Đã chọn ${n} | ${n} selected |
| Chuyển ${n} mục vào Trash? Có thể khôi phục từ Trash. | Move ${n} items to Trash? You can restore them from Trash. |
| Xóa vĩnh viễn ${n} mục? Việc này không hoàn tác được. | Delete ${n} items forever? This can't be undone. |
| Tên mới | New name |
| ${n} trong ${m} không chuyển được | ${n} of ${m} couldn't be moved to Trash |
| ${n} trong ${m} không khôi phục được | ${n} of ${m} couldn't be restored |
| ${n} trong ${m} không gắn sao được | ${n} of ${m} couldn't be starred |
| ${n} trong ${m} không xóa được | ${n} of ${m} couldn't be deleted |
| ${n} trong ${m} không di chuyển được | ${n} of ${m} couldn't be moved |
| ${n} mục đã về My Drive vì thư mục cũ không còn. | ${n} items were restored to My Drive because their folder no longer exists. |
| Không đưa vào tệp nén được: ${names} | Couldn't add to the archive: ${names} |
| Không có thư mục con. | No subfolders. |
| Chưa tải được danh sách thư mục. | Couldn't load folders. |
| Tải lên (tiêu đề bảng tiến độ tải lên) | Uploads |
| Không đủ dung lượng: cần ${needed}, còn ${left} trong hạn mức ${cap} (mục trong Trash vẫn tính). | Not enough storage: ${needed} needed, ${left} left of your ${cap} quota (items in Trash still count). |
| Thả tệp vào đây để tải lên | Drop files here to upload |
| ${failed} trong ${total} lượt tải lỗi | ${failed} of ${total} uploads failed |
| Tệp lớn hơn cỡ tối đa ${max}. | The file is larger than the ${max} limit. |
| Không kiểm được dung lượng nên chưa tải lên. | Couldn't check storage, so the upload didn't start. |
| Cỡ tệp đã lưu không khớp, tệp đã bị gỡ. | The saved file size didn't match, so the file was removed. |
| Kho lưu trữ chung của công ty đã đầy. | Your organization's storage is full. |
| Tải lên không thành công. | Upload failed. |
| Đang tải bản xem trước… | Loading preview… |
| Không xem trước được loại tệp này. Hãy tải về để mở. | This file type can't be previewed. Download it to open. |
| Chưa mở được bản xem trước. | Couldn't open the preview. |
| Vai trò | Role |
| Lời nhắn (ô lời nhắn kèm khi chia sẻ) | Message |
| Người có quyền | People with access |
| Chủ lưu trữ | Storage owner |
| Gỡ quyền | Remove access |
| Đang tải danh sách quyền… | Loading access list… |
| Đã chia sẻ. | Shared. |
| Đã cấp quyền, nhưng thư báo chưa gửi được. | Access granted, but the notification email wasn't sent. |
| Chưa chia sẻ được. Google đang tạm thời gặp lỗi. | Couldn't share. Google is having a temporary problem. |

## Quản trị

| Tiếng Việt | English |
| --- | --- |
| Quản trị | Admin |
| Nhật ký audit | Audit log |
| Tài khoản | Accounts |
| Chưa có hub nào. | No hubs yet. |
| Không tải được danh sách hub. | Couldn't load hubs. |
| Địa chỉ | Address |
| Trạng thái | Status |
| Tải | Load |
| Đang bật | Enabled |
| Đã tắt | Disabled |
| Địa chỉ hub | Hub address |
| Thêm hub | Add hub |
| Địa chỉ này đã là hub. | This address is already a hub. |
| Địa chỉ này là quản trị viên directory, không thể làm hub. | This address is the directory admin and can't be a hub. |
| Địa chỉ này không phải người dùng Workspace có licence. | This address isn't a licensed Workspace user. |
| Không thêm được hub. Hãy kiểm tra địa chỉ rồi thử lại. | Couldn't add the hub. Check the address and try again. |
| Không thêm được hub. Hãy thử lại. | Couldn't add the hub. Please try again. |
| Lọc theo địa chỉ hoặc tên hiển thị | Filter by address or display name |
| Không có tài khoản nào. | No accounts. |
| Không tải được danh sách tài khoản. Hãy thử lại. | Couldn't load accounts. Please try again. |
| Trang trước | Previous page |
| Trang sau | Next page |
| Trang ${page} (${total} tài khoản) | Page ${page} (${total} accounts) |
| Tên hiển thị | Display name |
| Thao tác | Actions |
| Thiết lập chưa xong | Setup incomplete |
| Đang chờ dọn | Cleanup pending |
| Trạng thái khác | Other status |
| Xóa | Delete |
| Tắt login | Disable sign-in |
| Bật login | Enable sign-in |
| Tạo alias | Create alias |
| Mật khẩu tạm | Temporary password |
| Đang đặt lại… | Resetting… |
| Đã đặt mật khẩu tạm cho ${address}. Người dùng phải đổi mật khẩu ở lần đăng nhập sau. | Temporary password set for ${address}. The user must change it at next sign-in. |
| Không đặt lại được mật khẩu. Hãy thử lại. | Couldn't reset the password. Please try again. |
| Không tắt được: tài khoản không ở trạng thái đang bật. | Couldn't disable: the account isn't enabled. |
| Không bật được: tài khoản không ở trạng thái đã tắt. | Couldn't enable: the account isn't disabled. |
| Không tự tắt login của chính mình. | You can't disable your own sign-in. |
| Không thực hiện được: đây là admin đang bật cuối cùng. | Couldn't do that: this is the last enabled admin. |
| Không tìm thấy tài khoản. | Account not found. |
| Chi tiết tài khoản | Account details |
| Xóa tài khoản | Delete account |
| Xóa ${address}? Việc này gỡ alias khỏi Google và không hoàn tác được. | Delete ${address}? This removes the alias from Google and can't be undone. |
| Xác nhận xóa | Confirm delete |
| Đang xóa… | Deleting… |
| Chưa gỡ hết. Tài khoản chuyển sang chờ dọn; bấm Xóa lần nữa để thử lại các phần còn sót: | Not everything was removed. The account is now pending cleanup; click Delete again to retry what's left: |
| Địa chỉ xác nhận không khớp tài khoản. | The confirmation address doesn't match the account. |
| Không xóa được chính mình. | You can't delete yourself. |
| Alias này đang được xử lý, hãy thử lại sau. | This alias is being processed. Try again later. |
| Không xóa được admin đang bật cuối cùng. | You can't delete the last enabled admin. |
| Chức năng xóa chưa sẵn sàng. | Deleting isn't available yet. |
| Không xóa được. Hãy thử lại. | Couldn't delete. Please try again. |
| Địa chỉ alias | Alias address |
| Không có hub nào còn chỗ. | No hub has room. |
| Đang tạo… | Creating… |
| Đã tạo alias. Trạng thái: ${state}. | Alias created. Status: ${state}. |
| Địa chỉ không đúng định dạng. | The address isn't valid. |
| Tên miền của địa chỉ không được phép. | The address domain isn't allowed. |
| Tên hiển thị không được để trống. | Display name can't be empty. |
| Tên hiển thị quá dài. | Display name is too long. |
| Hãy chọn hub. | Choose a hub. |
| Hub không tồn tại. | The hub doesn't exist. |
| Mật khẩu chưa đạt yêu cầu (${rule}). | The password doesn't meet a requirement (${rule}). |
| Thông tin chưa hợp lệ. | Some details aren't valid. |
| Địa chỉ này đã có tài khoản. | This address already has an account. |
| Địa chỉ đang được Google dùng (${holder}). | This address is already used in Google (${holder}). |
| Địa chỉ này đang được xử lý, hãy thử lại sau. | This address is being processed. Try again later. |
| Hub đã chọn đã đầy. | The selected hub is full. |
| Hub đã chọn không dùng được. | The selected hub can't be used. |
| Không còn hub nào có chỗ. | No hub has room left. |
| Chức năng tạo alias chưa sẵn sàng. | Creating aliases isn't available yet. |
| Không tạo được alias. Hãy thử lại. | Couldn't create the alias. Please try again. |
| Đặt mật khẩu tạm | Set temporary password |
| Đang đặt… | Setting… |
| Đã đặt mật khẩu tạm. Mọi phiên của tài khoản đã kết thúc và người dùng phải đổi mật khẩu ở lần đăng nhập tới. | Temporary password set. All of the account's sessions were ended and the user must change the password at next sign-in. |
| Mật khẩu tạm chưa đạt các yêu cầu sau (mật khẩu cũ của tài khoản vẫn dùng được): | The temporary password doesn't meet these requirements (the account's old password still works): |
| Không thực hiện được: không đặt mật khẩu tạm cho chính mình (hãy dùng màn hình đổi mật khẩu), và chỉ admin mới đặt được. | Couldn't do that: you can't set a temporary password for yourself (use Change password), and only admins can set one. |
| Mật khẩu tạm chưa đạt chính sách mật khẩu. | The temporary password doesn't meet the password policy. |
| Tài khoản không còn tồn tại. | The account no longer exists. |
| Không đặt được mật khẩu tạm. Hãy thử lại. | Couldn't set the temporary password. Please try again. |
| Cấp vai trò admin | Grant admin role |
| Thu hồi vai trò admin | Revoke admin role |
| Đây là alias đang dùng. Khi là admin, tài khoản không còn quyền hộp thư nhưng vẫn giữ địa chỉ và vị trí trên hub. Mọi phiên đang mở của tài khoản sẽ kết thúc. | This alias is in use. As an admin, the account loses mailbox access but keeps its address and its place on the hub. All of the account's open sessions will end. |
| Xác nhận cấp | Confirm grant |
| Đang gửi… | Sending… |
| Đã đổi vai trò. Mọi phiên của tài khoản đã kết thúc. | Role changed. All of the account's sessions were ended. |
| Vai trò không thay đổi. | The role didn't change. |
| Không thực hiện được: không đổi vai trò của chính mình, và chỉ admin mới đổi được. | Couldn't do that: you can't change your own role, and only admins can change roles. |
| Không thu hồi được: đây là admin cuối cùng. | Couldn't revoke: this is the last admin. |
| Không thu hồi được: đây là login chỉ có vai trò admin, không có hộp thư. | Couldn't revoke: this is an admin-only sign-in without a mailbox. |
| Không đổi được vai trò. Hãy thử lại. | Couldn't change the role. Please try again. |
| Từ ngày | From |
| Đến ngày | To |
| Không có bản ghi nào. | No records. |
| Không tải được nhật ký audit. Hãy thử lại. | Couldn't load the audit log. Please try again. |
| Khoảng ngày không hợp lệ: ngày bắt đầu phải trước hoặc bằng ngày kết thúc. | Invalid date range: the start date must be on or before the end date. |
| Sự kiện khác | Other event |
| Khác | Other |
| Sự kiện | Event |
| Kết quả | Result |
| Khóa đăng nhập | Sign-in locked |
| Đổi vai trò | Role change |
| Đổi công tắc tính năng | Feature switch changed |
| Đổi công tắc bằng chứng mời | Invite proof switch changed |
| Khôi phục sao lưu | Backup restored |
| Thành công | Success |
| Thất bại | Failure |
| Bị chặn do đang khóa | Blocked while locked |
| Đã khóa | Locked |
| Đã cấp | Granted |
| Đã thu hồi | Revoked |
