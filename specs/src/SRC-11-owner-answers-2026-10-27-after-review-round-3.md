---
id: SRC-11
title: Owner answers 2026-10-27 after review round 3
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-10-27
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-27
approved_hash: sha256:8a0b188b444c9de500930773
---
Owner answers, questions after review round 3 of SPEC-1 to SPEC-4, 2026-10-27 (owner: HoaNguyen)

Từ các phát hiện chặn duyệt trong specs/review/SPEC-1-0.2.1.md, SPEC-3-0.2.0.md, SPEC-4-0.1.0.md và marker mở của SPEC-2 0.2.0. Mỗi câu kèm đề xuất. Trả lời "theo đề xuất" hoặc ghi số câu muốn đổi.

## SPEC-1

- **Q1 T-07 / R-08**: "Health check đánh dấu hub không truy cập được" chạy khi nào, và dấu được gỡ khi nào? (đề xuất: health check tự động của SPEC-4/R-12 kiểm mọi hub ít nhất mỗi 15 phút và lưu dấu khi lỗi; lượt kiểm kế tiếp đạt thì gỡ dấu; health check admin chạy tay ở SPEC-2/R-16 cũng đặt và gỡ dấu theo cùng cách)
- **Q2 R-14 / AC-82**: Hai admin đặt lại mật khẩu cùng lúc thì thông báo nêu ai? (đề xuất: mọi lần đặt lại được ghi đều tính và đều có trong thông báo 30 ngày; mật khẩu có hiệu lực là của lần ghi sau; bỏ cụm "nêu đúng admin của lần ghi sau")

## SPEC-2

- **Q3 R-06 / AC-77**: Với thứ tự thêm hub đích trước rồi gỡ hub cũ, lúc thêm thì hub cũ luôn còn giữ địa chỉ. Xử lý lỗi xung đột thế nào? (đề xuất: trong luồng chuyển hub, xung đột do hub cũ còn giữ địa chỉ không tính là lỗi; luật thử lại của R-06 và AC-77 chỉ áp cho tạo alias mới)
- **Q4 R-19**: Khi thêm vào hub đích lỗi và alias vẫn ở hub cũ, alias có gửi và nhận thư bình thường không? (đề xuất: có, alias hoạt động bình thường trên hub cũ, không bị khóa gửi)
- **Q5 R-14**: Xác nhận ngoại lệ đối soát được tự gỡ trên Google phần địa chỉ còn sót ở hub cũ sau khi chuyển hub lỗi, ngược với SRC-8#L40? (đề xuất: xác nhận, chỉ cho phần còn sót đã ghi lúc chuyển hub lỗi)

## SPEC-3

- **Q6 R-06 / R-17**: Gmail tự xóa thư có nhãn SPAM sau 30 ngày, nên nếu app bỏ qua nhãn SPAM Google gắn sau thì thư có thể biến khỏi Inbox. Làm gì? (đề xuất: app gỡ nhãn SPAM mà Google gắn sau khi thư đã tới, để Gmail không tự xóa; thư giữ nguyên ở view hiện tại của từng alias)
- **Q7 R-32**: Alias quay lại hộp thư thật theo thứ tự nào để không mất thư? (đề xuất: chép thư; gỡ alias khỏi hub; đổi tên tài khoản cũ về địa chỉ, hoặc tạo tài khoản mới nếu tài khoản cũ đã xóa; chép bù thư hub nhận trong lúc chuyển; thư gửi tới trong vài phút giữa lúc gỡ alias và lúc tài khoản thật nhận địa chỉ có thể bị trả lại cho người gửi, vì vậy vận hành làm việc này ngoài giờ làm việc)
- **Q8 R-05**: Xóa một hội thoại ở Inbox có xóa luôn thư alias đã gửi trong hội thoại đó không? (đề xuất: không; xóa ở Inbox chỉ xóa thư alias nhận, thư alias đã gửi giữ ở Sent; xóa ở Sent thì ngược lại)

## SPEC-4

- **Q9 R-02 / X-08 / X-11**: Một lần phát hành kết thúc ở trạng thái nào, và có giữ X-08, X-11, AC-62, AC-89, AC-90 không, khi chỉ một lần phát hành chạy tại một thời điểm? (đề xuất: lần phát hành kết thúc khi bản lên live và qua kiểm live, hoặc failed, hoặc rolled back; bỏ X-08, X-11, AC-62, AC-89, AC-90 vì không còn xảy ra)
- **Q10 R-06 / AC-92**: Kiểm scope Gmail sau phát hành lỗi thì bản phát hành ở trạng thái nào? (đề xuất: tính như kiểm live lỗi, bản vào "live, kiểm lỗi", cảnh báo vận hành, Operator chạy lại kiểm hoặc rollback)
- **Q11 R-04 / BRIEF-1/C-53**: Công tắc tắt bằng chứng mời mail "trong một bước" có được miễn đi qua pipeline (R-04) và khóa phát hành (R-02) không? (đề xuất: có; Operator tắt trực tiếp trong một bước, kể cả khi đang có lần phát hành chạy, và mỗi lần tắt hay bật ghi một bản ghi audit)

A: theo đẽ xuất (cho cả 11 câu Q1 đến Q11 trong docs/cau-hoi-sau-review-vong-3-2026-10-27.md)
