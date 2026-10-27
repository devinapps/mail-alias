---
id: SRC-12
title: Owner answers 2026-10-27 after review round 4
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-10-27
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-27
approved_hash: sha256:835df1ac938fa35a7ea0d8d9
---
Owner answers, questions after review round 4 of SPEC-1 to SPEC-4, 2026-10-27 (owner: HoaNguyen)

Từ các phát hiện chặn duyệt trong specs/review/SPEC-1-0.2.1.md, SPEC-2-0.2.0.md, SPEC-3-0.2.0.md, SPEC-4-0.1.0.md. Mỗi câu kèm đề xuất. Trả lời "theo đề xuất" hoặc ghi số câu muốn đổi.

Lưu ý: hai đề xuất trước đó trái với SRC-1 và được sửa ở Q1 và Q6 dưới đây.

## SPEC-2

- **Q1 R-19 / R-06 / AC-77**: Đề xuất "thêm vào hub đích trước rồi gỡ hub cũ" (SRC-10#L27) và câu tiếp theo về xung đột (SRC-11#L26) trái với SRC-1#L378: Google chỉ cho một địa chỉ thuộc một user, alias hay group tại một thời điểm, phải xóa ở hub cũ rồi thêm ở hub mới, không bao giờ tạo trước alias trên hub đích. Thay bằng gì? (đề xuất: theo đúng SRC-1#L378: xóa ở hub cũ rồi thêm ở hub đích, mỗi lần một alias; nếu thêm ở hub đích lỗi thì app thêm lại địa chỉ vào hub cũ và báo lỗi cho admin, alias tiếp tục dùng hub cũ; nếu thêm lại vào hub cũ cũng lỗi thì alias sang setup incomplete và cảnh báo vận hành; bỏ ngoại lệ đối soát tự gỡ phần còn sót của SRC-10#L28 và SRC-11#L28 vì không còn phần còn sót; luật thử lại khi xung đột của R-06 giữ cho cả tạo mới và bước thêm ở hub đích, vì địa chỉ vừa xóa có thể mất vài giây mới được Google nhả ra)
- **Q2 R-17 / DF-09**: Hộp thư liên kết đặt trong cấu hình môi trường có còn phải là hộp thư nhân viên có licence, không phải hub, alias hay hộp thư kiểm tra không? (đề xuất: có; app kiểm khi khởi động và khi gửi, hộp thư không đạt thì coi như admin không có hộp thư liên kết dùng được, đúng như SRC-1#L260)
- **Q3 R-04 / R-11 / R-12**: Gửi lại một alias setup incomplete có tính group dở dang của chính nó vào tải của hub không? (đề xuất: không; group dở dang của chính alias được dùng lại hoặc xóa khi gửi lại, không tính là một chỗ thêm)
- **Q4 R-04**: Giữ chỗ trên hub có áp cho mọi thao tác đưa alias vào hub (tạo, chuyển hub, retire, chuyển đổi, chuyển dữ liệu) không? (đề xuất: có; mọi thao tác đưa alias vào một hub giữ chỗ trong cùng giao dịch có khóa, hub đủ 30 thì thao tác bị từ chối)

## SPEC-1

- **Q5 R-08 / SPEC-4 R-11**: Hub bị đánh dấu không truy cập được thì người dùng thấy câu nào, và cảnh báo gửi theo alias hay theo hub? (đề xuất: người dùng thấy câu của SPEC-4/R-11 "Hộp thư tạm thời không truy cập được, đội vận hành đã được báo. Mã tham chiếu: <ID>"; câu "chưa thiết lập đúng, liên hệ admin" chỉ dùng cho alias không có hub; cảnh báo cho hub bị đánh dấu gửi theo sự cố của hub như SPEC-4/R-11, không gửi theo từng alias)
- **Q6 R-08 / SPEC-4 R-12**: Lỗi health check nào thì đặt dấu không truy cập được? (đề xuất: chỉ lỗi làm hub không đọc hoặc gửi được mail: mạo danh hub thất bại, hub không tồn tại, hay lỗi Gmail API lặp lại ở 2 lượt kiểm liên tiếp; lỗi Calendar hay Drive và lỗi tạm một lượt không đặt dấu)

## SPEC-3

- **Q7 R-31**: SRC-1#L394 nói thư cũ nhập vào không bao giờ được đặt vào Spam hay Trash, trái với câu trả lời SRC-10#L35. Thư cũ đang có nhãn trash hay spam ở hộp thư cũ thì sao? (đề xuất: theo SRC-1#L394: thư cũ luôn vào Imported, app gỡ nhãn SPAM và TRASH khi nhập, không có cửa sổ 30 ngày cho thư nhập vào; bỏ phần Restore và 30 ngày của SRC-10#L35)
- **Q8 R-17 / X-05**: Alias xóa một thư từ Spam (Spam sang Trash) thì nhãn SPAM trên Gmail xử lý thế nào để cửa sổ Restore 30 ngày không bị Gmail cắt ngắn? (đề xuất: app gỡ nhãn SPAM khi thư sang Trash, và áp quy tắc nhãn TRASH dùng chung của R-17 như mọi thư khác)

## SPEC-4

- **Q9 R-03 / X-10**: Sau một lần rollback (v2 về v1), bản v3 phát hành tiếp rồi vào "live, kiểm lỗi" thì có rollback v3 về v1 được không? (đề xuất: có; bản ở "live, kiểm lỗi" luôn được rollback về bản trước (T-11), luật một bước của R-03 chỉ áp cho bản đã qua kiểm live, để production không bị kẹt ở bản lỗi)
- **Q10 R-23 / P-08**: Operator bật tắt công tắc bằng chứng mời mail ở đâu và được nhận diện thế nào cho bản ghi audit? (đề xuất: trên một màn hình vận hành trong app, chỉ tài khoản có vai trò Operator thấy; Operator đăng nhập như mọi người dùng; AC-38 được sửa để cho phép đúng màn hình này)

A: theo đề xuất (cho cả 10 câu Q1 đến Q10 trong docs/cau-hoi-sau-review-vong-4-2026-10-27.md; Q10 theo đề xuất là màn hình vận hành trong app cho vai trò Operator)
