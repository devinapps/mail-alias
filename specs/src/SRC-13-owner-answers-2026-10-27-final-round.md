---
id: SRC-13
title: Owner answers 2026-10-27 final round
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-10-27
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-27
approved_hash: sha256:e38f0126982a00496e6630df
---
Owner answers, final question round for SPEC-1 to SPEC-4, 2026-10-27 (owner: HoaNguyen)

Chỉ gồm mâu thuẫn thật và marker [CLARIFY] còn mở sau review vòng 4. Mọi đề xuất đã đối chiếu với SRC-1. Các phát hiện còn lại (đường lỗi, đồng thời, biên) chuyển sang DSN hoặc bản sửa sau, theo lựa chọn A của owner. Trả lời "theo đề xuất" hoặc ghi số câu muốn đổi.

## Chung SPEC-1 và SPEC-4

- **Q1 Operator và công tắc bằng chứng mời mail**: Đề xuất ở SRC-12#L41 (màn hình vận hành trong app cho vai trò Operator) không khớp SRC-1#L362 ("one operator setting") và SRC-1#L325 (operator dùng tài khoản cá nhân có xác thực nhiều lớp), và sinh ra marker ở SPEC-1 về Operator là ai và ai cấp vai trò. Thay bằng gì? (đề xuất: công tắc là một setting trong cấu hình; operator bật tắt bằng một lệnh vận hành chạy một bước bằng tài khoản cá nhân có xác thực nhiều lớp; lệnh không đi qua pipeline và không bị khóa phát hành chặn; bản ghi audit ghi danh tính cá nhân của operator; app không có vai trò Operator và không có màn hình vận hành; thay câu trả lời SRC-12#L41)
- **Q2 Gỡ dấu "không truy cập được"**: Một lượt health check thế nào thì tính là đạt để gỡ dấu, và health check chạy tay của SPEC-2/R-16 có theo cùng điều kiện không? (đề xuất: đạt khi mạo danh hub và Gmail API cùng đạt, lỗi Calendar hay Drive không ảnh hưởng dấu; health check chạy tay theo đúng điều kiện đặt và gỡ dấu của SRC-12#L31; lượt chạy tay và lượt tự động cùng tính vào "2 lượt liên tiếp")

## SPEC-1

- **Q3 Cảnh báo toàn vẹn cho phiên alias không có hub**: SRC-1#L319 yêu cầu phiên alias không gắn hub trả 401 và gửi cảnh báo toàn vẹn dữ liệu, nhưng lần sửa theo SRC-12#L30 đã bỏ cảnh báo này. Giữ không? (đề xuất: giữ: phiên alias không có hub trả 401 kèm cảnh báo toàn vẹn nêu tên alias, gộp tối đa một email mỗi giờ cho mỗi alias; hub mang dấu thì cảnh báo theo sự cố hub như SRC-12#L30)

## SPEC-2

- **Q4 R-06 thử lại khi xung đột**: SRC-12#L23 cho thử lại cả khi tạo mới, trái với SRC-1#L380 ("Retry during hub moves; in all other cases fail and name the holder"). Theo cái nào? (đề xuất: theo SRC-1#L380: chỉ thử lại ở bước thêm vào hub đích khi chuyển hub; tạo mới gặp xung đột thì thất bại ngay và nêu nơi giữ địa chỉ; thay phần đó của SRC-12#L23)
- **Q5 R-19 khi thêm vào hub đích và thêm lại vào hub cũ đều lỗi**: tài khoản trỏ về hub nào, chỗ trên các hub tính ra sao, gửi lại dùng hub nào? (đề xuất: chỗ của alias ở hub cũ được giữ suốt lần chuyển để không lần tạo nào khác chiếm; khi cả hai bước lỗi, tài khoản trỏ về hub cũ, chỗ giữ ở hub đích được nhả, alias sang setup incomplete; gửi lại dùng hub cũ; alias disabled trước khi chuyển vẫn disabled sau khi gửi lại thành công)
- **Q6 R-19 chép dữ liệu lỗi sau khi địa chỉ đã ở hub đích**: (đề xuất: alias ở lại hub đích, không chuyển ngược; app tự thử lại phần chép lỗi; vẫn lỗi thì báo admin và cảnh báo vận hành, liệt kê phần chưa chép)
- **Q7 R-21 retire khi một alias lỗi giữa chừng**: (đề xuất: hub giữ enabled nhưng không nhận alias mới; các alias đã chuyển giữ nguyên ở hub mới; admin thấy danh sách alias lỗi và chạy lại retire; hub chỉ sang retired khi không còn alias)

## SPEC-3

- **Q8 R-32 chép khi alias quay lại hộp thư thật**: Chép theo nhãn Gmail hay theo trạng thái từng alias mà app lưu, và thư Imported vào đâu? (đề xuất: theo trạng thái của alias mà app lưu (R-06), không theo nhãn Gmail; thư Imported vào hộp thư thật với nhãn "Imported")

## SPEC-4

- **Q9 T-10 bản ghi tạo ngày 29/2**: T-10 cho tròn một năm là 1/3, trái với SRC-8#L22 và SPEC-1/R-19 (28/2). (đề xuất: 28/2, theo SRC-8#L22)
- **Q10 live_check_ok "ở mọi hub"**: Một hub lỗi có chặn mọi lần phát hành không? (đề xuất: kiểm scope Gmail sau phát hành chỉ tính các hub enabled không mang dấu "không truy cập được"; hub mang dấu không chặn phát hành nhưng vẫn được cảnh báo theo R-11)
- **Q11 guard "restored"**: Rollback từ "live, kiểm lỗi" có tính là "restored" không? (đề xuất: không; chỉ rollback từ bản live đã qua kiểm live mới tính, để một bản live lỗi sau đó vẫn rollback được)
- **Q12 Công tắc bằng chứng mời mail khi phát hành, rollback hay khôi phục**: (đề xuất: phát hành, rollback và khôi phục từ sao lưu không ghi đè giá trị công tắc; chỉ lệnh của Q1 đổi được nó)

A: theo đề xuất (cho cả 12 câu Q1 đến Q12 trong docs/cau-hoi-vong-cuoi-2026-10-27.md)
