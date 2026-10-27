---
id: SRC-7
title: Owner answers 2026-10-27 detail SPEC-1 to SPEC-4
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-10-27
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-27
approved_hash: sha256:aac0fb0b8f09df70ea34c96a
---
Owner answers, detail of SPEC-1 to SPEC-4, 2026-10-27 (owner: HoaNguyen)

Q1: Khi bị khóa, người dùng thấy gì? Đề xuất: "Quá nhiều lần thử, thử lại sau 15 phút", mã 429 (SRC-1 dòng 322).
Q2: Cửa sổ 15 phút tính thế nào? Đề xuất: cửa sổ trượt, tính ngược 15 phút từ lần thử hiện tại.
Q3: Giới hạn theo nguồn đặt thế nào? Đề xuất: nguồn là địa chỉ IP client; một IP sai 20 lần trong 15 phút thì bị khóa 15 phút.
Q4: "Ký tự đặc biệt" là gì? Đề xuất: mọi ký tự không phải chữ cái hay chữ số.
Q5: Đăng xuất bằng token đã hết hạn thì sao? Đề xuất: vẫn trả thành công để trình duyệt về trang đăng nhập.
Q6: Tài khoản bị tắt mà nhập đúng mật khẩu thì thấy gì? Đề xuất: thông báo chung như sai mật khẩu, để không lộ trạng thái tài khoản.
Q7: Thêm lịch sử bảo mật (mọi lần đặt lại mật khẩu và đăng nhập, kèm thời điểm và nguồn) mà alias luôn xem được và không ai xóa được không? Đề xuất: có.
Q8: Tắt được alias đang ở setup incomplete không? Đề xuất: không; chỉ xóa hoặc chạy lại cấp phát.
Q9: Bật lại được tài khoản đang ở clean-up pending không? Đề xuất: không; chỉ xóa lại.
Q10: Bật lại được hub đã tắt không? Đề xuất: có, nếu hub đó vẫn mạo danh được.
Q11: Một bước cấp phát thử lại tối đa bao lâu? Đề xuất: 10 phút.
Q12: Thư thử gửi từ alias đi tới đâu để kiểm header From? Đề xuất: một hộp thư kiểm tra riêng, đặt trong cấu hình.
Q13: Admin sửa được sức chứa từng hub không? Đề xuất: có, trong khoảng 1 đến 30.
Q14: Khi chuyển hub, mail, lịch và file cũ xử lý thế nào? Đề xuất: chép sang hub đích.
Q15: Alias chuyển từ app cũ có phải kiểm ready lại không? Đề xuất: có, chạy lại hai thư thử trước khi bật.
Q16: Alias xóa vĩnh viễn được thư trong Trash không? Đề xuất: không; Google tự dọn sau 30 ngày.
Q17: Thời gian tương đối hiển thị thế nào? Đề xuất: "5 phút trước" trong vòng 24 giờ, quá thì hiện ngày; theo múi giờ công ty.
Q18: Nút Undo sau khi xóa hiện bao lâu? Đề xuất: 10 giây.
Q19: 1 MB bằng bao nhiêu byte? Đề xuất: 1 048 576 byte.
Q20: Kết quả tìm kiếm sắp xếp và phân trang thế nào? Đề xuất: mới nhất trước, mỗi trang 20.
Q21: Trong view Imported được làm gì? Đề xuất: đọc, trả lời, chuyển tiếp và chuyển về Inbox; không xóa.
Q22: Một bản đã qua staging nhưng có bản mới hơn lên live trước thì sao? Đề xuất: không được đưa lên production nữa.
Q23: Rollback về bản cũ hơn bản ngay trước được không? Đề xuất: không, chỉ một bước.
Q24: Pipeline có tự rollback không? Đề xuất: không; dừng lại, cảnh báo, rồi vận hành rollback bằng tay.
Q25: Bảo trì báo trước bao lâu, qua kênh nào? Đề xuất: 24 giờ, qua email tới mọi alias.
Q26: Ngày làm việc là những ngày nào? Đề xuất: thứ Hai đến thứ Sáu, trừ ngày lễ Việt Nam.
Q27: Bản ghi audit giữ bao lâu? Đề xuất: xóa đúng khi tròn 1 năm.

A: Đồng ý theo đề xuất của bạn cho cả 27 câu.
