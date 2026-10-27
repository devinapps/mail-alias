---
id: SRC-10
title: Owner answers 2026-10-27 after review round 2
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-10-27
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-27
approved_hash: sha256:cc5e7c5be1b740b819d76757
---
Owner answers, questions after review round 2 of SPEC-1 to SPEC-4, 2026-10-27 (owner: HoaNguyen)

Từ các phát hiện chặn duyệt trong specs/review/SPEC-1-0.2.0.md, SPEC-2-0.2.0.md, SPEC-3-0.2.0.md, SPEC-4-0.1.0.md. Mỗi câu kèm đề xuất. Trả lời "theo đề xuất" hoặc ghi số câu muốn đổi.

## SPEC-1

- **Q1 R-08 / AC-12, AC-14**: Hub không được tắt khi còn alias (SRC-8#L39), vậy alias đang có phiên mà "không còn hub dùng được" xảy ra khi nào? (đề xuất: khi health check đánh dấu hub không truy cập được, ví dụ quyền delegation hỏng hay hub bị xóa trực tiếp trên Google; AC-12 và AC-14 dùng tình huống này)
- **Q2 R-14 / R-15**: Admin đăng nhập bằng mật khẩu tạm cũng là đăng nhập vào chính tài khoản alias, nên "mọi lần đặt lại từ lần đăng nhập trước" có thể làm mất dấu vết. Thông báo nên hiện thế nào? (đề xuất: thông báo liệt kê mọi lần đặt lại trong 30 ngày gần nhất, hiện ở mọi lần đăng nhập trong 30 ngày đó và không tắt được; lịch sử bảo mật giữ mọi lần đặt lại)

## SPEC-2

- **Q3 R-15 / R-17 / P-15**: SRC-8#L41 nói hộp thư liên kết đặt trong cấu hình môi trường, SRC-8#L42 nói admin khác đặt trên giao diện, và khi ra mắt chỉ có một admin nên không ai đặt được cho admin đó. Chọn cách nào? (đề xuất: hộp thư liên kết của từng admin đặt trong cấu hình môi trường, bỏ thao tác đặt trên giao diện; câu trả lời này thay SRC-8#L42 và SRC-9 Q2)
- **Q4 R-19 / F-06**: Chuyển alias sang hub khác mà lỗi giữa chừng thì sao? (đề xuất: thêm địa chỉ vào hub đích trước rồi mới gỡ khỏi hub cũ; lỗi ở bước thêm thì giữ nguyên hub cũ và báo lỗi cho admin; lỗi ở bước gỡ thì alias đã ở hub đích, cảnh báo vận hành và đối soát gỡ phần còn sót)
- **Q5 R-22 / X-17**: Alias clean-up pending từ app cũ vào S-04 bằng đường nào, và alias disabled từ app cũ có bị bật khi admin gửi lại không? (đề xuất: thêm chuyển trạng thái "nhập từ app cũ" vào S-04; cờ disabled từ app cũ giữ qua mọi lần gửi lại, alias chỉ enabled khi admin bật tay)
- **Q6 R-08 / R-10**: Hai admin tắt hoặc xóa nhau cùng lúc có thể không còn admin nào. Xử lý thế nào? (đề xuất: kiểm "còn ít nhất một admin enabled khác" trong cùng giao dịch có khóa, thao tác đến sau bị từ chối; thêm dòng "admin enabled cuối cùng" và "đang xử lý" vào bảng quyết định R-08)

## SPEC-3

- **Q7 R-12 / R-01**: Thư gửi Bcc tới một alias khác cùng hub thì alias đó có thấy trong Inbox không? (đề xuất: có; lúc gửi app ghi bản ghi sở hữu cho mọi alias cùng hub trong To, Cc và Bcc)
- **Q8 R-05 / R-26**: Xóa hay Not spam trên một hội thoại có thư ở nhiều trạng thái khác nhau (imported, active, spam) thì áp vào thư nào? (đề xuất: chỉ áp vào các thư của hội thoại đang hiện ở view hiện tại, thư ở view khác giữ nguyên)
- **Q9 R-31**: Thư chuyển từ hộp thư cũ đang có nhãn trash hoặc spam thì khi Restore về view nào, và 30 ngày tính từ đâu? (đề xuất: Restore về Inbox với thư nhận và Sent với thư gửi; 30 ngày tính từ ngày chuyển)
- **Q10 R-10 / AC-70**: Thử gửi lại sau lỗi mạng, khi Google có thể đã nhận thư, có cam kết chỉ gửi đúng một lần không? (đề xuất: có; trước khi thử lại app tìm Message-ID của thư trong Sent của hub, đã có thì không gửi lại)
- **Q11 R-17**: Khi nào gỡ nhãn TRASH dùng chung trên Gmail? (đề xuất: gỡ ngay khi ít nhất một alias sở hữu Restore hay Undo; chỉ gắn lại khi mọi alias sở hữu đều đã xóa)
- **Q12 X-03 / R-06**: Google đánh dấu spam một thư sau khi thư đã vào Inbox thì app làm gì? (đề xuất: app bỏ qua; trạng thái spam chỉ xác định lúc thư đến theo R-06)
- **Q13 R-27**: Đổi tên alias có giữ bước "chờ tới khi địa chỉ không còn trỏ về tài khoản cũ" của SRC-1#L124 không? (đề xuất: có; chép thư, chờ địa chỉ hết trỏ về tài khoản cũ, rồi chép bù thư đến trong lúc chờ)
- **Q14 R-32**: Alias quay lại hộp thư thật thì chép những gì? (đề xuất: chép mọi thư alias sở hữu gồm Inbox, Sent, Imported, Spam và Trash, giữ nhãn; tài khoản cũ đã xóa thì tạo tài khoản mới trước; thư trùng Message-ID thì bỏ qua)
- **Q15 C-87**: SPEC-3 nhận phần mail của C-87 nhưng không có rule nào hiện thực nó. Giữ hay bỏ? (đề xuất: bỏ C-87 khỏi phạm vi SPEC-3, vì đường duy nhất để admin vào hộp thư alias là mật khẩu tạm, đã được SPEC-1 R-14 và R-15 phủ)

## SPEC-4

- **Q16 X-07 / F-01**: Bản live cũ thành "replaced" lúc nào? (đề xuất: chỉ khi bản mới qua kiểm live; trong lúc bản mới ở "live, kiểm lỗi" bản cũ vẫn là đích rollback)
- **Q17 S-08 / R-02**: Bản ở "live, kiểm lỗi" có cách nào khác rollback để thoát không? (đề xuất: Operator được chạy lại kiểm live; đạt thì bản đó sang live)
- **Q18 R-03**: "Bản trước" để rollback được xác định thế nào sau một lần rollback rồi phát hành mới, và bản phát hành đầu tiên có rollback được không? (đề xuất: bản trước là bản live gần nhất trước bản hiện tại, không tính bản đã rolled back; bản phát hành đầu tiên không rollback được)
- **Q19 R-02 / AC-12**: Thiếu địa chỉ hộp thư vận hành thì cảnh báo lỗi gửi đi đâu? (đề xuất: pipeline từ chối chạy ngay ở bước kiểm cấu hình khi thiếu địa chỉ này, lỗi hiện trên pipeline)
- **Q20 R-11 / R-12**: R-12 cảnh báo cho mỗi lượt kiểm lỗi, R-11 gộp thành bắt đầu, nhắc mỗi giờ và kết thúc. Theo cái nào? (đề xuất: theo R-11; R-12 chỉ quy định sự cố phải được phát hiện trong 15 phút)
- **Q21 R-06**: Có giữ ràng buộc mạo danh của SRC-1#L314 không? (đề xuất: có; mỗi môi trường chỉ mạo danh hub trong danh sách của chính môi trường đó, quản trị viên directory và bốn loại hộp thư của SPEC-2/R-15; yêu cầu khác bị từ chối và ghi log)
- **Q22 R-07 / R-18**: Khôi phục từ bản sao lưu có khôi phục cả audit log không? (đề xuất: không; khôi phục dữ liệu app giữ nguyên audit log hiện có và ghi một bản ghi audit cho lần khôi phục)

A: theo đề xuất (cho cả 22 câu Q1 đến Q22 trong docs/cau-hoi-sau-review-vong-2-2026-10-27.md)
