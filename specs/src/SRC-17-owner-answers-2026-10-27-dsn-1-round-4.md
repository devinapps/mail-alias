---
id: SRC-17
title: Owner answers 2026-10-27 DSN-1 round 4
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-10-27
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-28
approved_hash: sha256:3d70da15dc0054edc6d58ab3
---
Owner answers, DSN-1 decisions round 4, 2026-10-27 (owner: HoaNguyen)

Phát sinh khi điền data mapping, interface và rule realization cho SPEC-1 đến SPEC-4. Mỗi câu kèm lựa chọn và đề xuất có nguồn. Trả lời "theo đề xuất" hoặc ghi số câu muốn đổi.

- **Q1 Kênh gửi cảnh báo tới hộp thư vận hành (DEC-13)**: SPEC-4/T-07 yêu cầu kênh không phụ thuộc hộp thư hub hay tài khoản cá nhân. (a) Amazon SES, gửi bằng role IAM của EC2, không thêm bí mật hay nhà cung cấp mới (đề xuất; cùng AWS theo SRC-14#L47). (b) SMTP của nhà cung cấp khác, cần lưu mật khẩu SMTP.
- **Q2 Nơi lưu log và giữ 90 ngày (SPEC-4/R-17)**: (a) CloudWatch Logs, thời hạn giữ cấu hình được, log ở trong tài khoản AWS của từng môi trường (đề xuất; R-17 đòi cấu hình được, R-16 giữ log trong môi trường). (b) Tệp trên đĩa EC2 với logrotate, mất khi máy dựng lại (RSK-01).
- **Q3 Đo độ sẵn sàng 99,5 % (SPEC-4/R-10)**: SRC-1#L352 đòi giám sát từ bên ngoài, báo cáo hằng tháng theo chức năng. (a) Dịch vụ uptime bên ngoài như UptimeRobot hay Better Stack (đề xuất; đúng "bên ngoài" của SRC-1#L352, có báo cáo tháng sẵn). (b) Route 53 health check và CloudWatch alarm, cùng AWS nhưng tự làm báo cáo.
- **Q4 Xác thực nhiều lớp cho lệnh vận hành (SPEC-4/R-23, SRC-13#L21, SRC-1#L325)**: (a) IAM Identity Center bắt buộc MFA, phiên ngắn hạn, không key dài hạn (đề xuất; SRC-1#L325 cấm key dài hạn cá nhân). (b) IAM user có điều kiện MFA, vẫn có access key dài hạn. (c) Chạy qua GitHub workflow, đi qua pipeline, trái SRC-13#L21 "không đi qua pipeline".
- **Q5 Tự co giãn (SPEC-4/R-09) so với một EC2 (DEC-01, SRC-15#L37)**: SPEC-4/R-09 yêu cầu tự co giãn không cần chỉnh tay, mâu thuẫn với một EC2 mỗi môi trường. (a) Sửa SPEC-4/R-09 bằng revision: một EC2 đủ cho tải hiện tại, có load test chứng minh với 5 hub, 60 alias (BRIEF-1/K-37) cộng dư 3 lần, và cảnh báo khi CPU hay bộ nhớ vượt 70 % (đề xuất; owner nói ít người dùng ở SRC-15#L37). (b) Giữ R-09, dùng Auto Scaling Group và load balancer, trái với "EC2 cho dễ".
- **Q6 Phạm vi test giao diện (SPEC-4/R-20 so với DEC-12)**: SPEC-4/R-20 đòi Chromium, WebKit, Firefox và kiểm 375 px; DEC-12 chỉ ghi Chromium 1280 px. (a) Khi làm task chạy e2e một cấu hình Chromium 1280 px; CI của pull request chạy đủ ba trình duyệt và 375 px (đề xuất; đúng hai tầng test của phương pháp, vẫn thỏa R-20). (b) Mọi lần chạy e2e đều đủ ba trình duyệt.
- **Q7 Lấy dữ liệu app cũ khi chuyển (SPEC-2/R-22)**: App cũ lưu ở DynamoDB trên AWS (code:/Users/honda/InApps/projects/inapps-alias-mail/lambda/package.json). (a) Lệnh vận hành đọc trực tiếp các bảng DynamoDB của app cũ, chỉ đọc, có xem trước theo SPEC-2/R-21 rồi mới ghi (đề xuất; cùng AWS, không cần app cũ làm thêm gì). (b) App cũ xuất JSON rồi lệnh vận hành nhập, cần sửa app cũ để xuất.
- **Q8 Chỉ mục mail có lưu tiêu đề và đoạn trích không (DEC-05, BRIEF-1/K-31)**: SRC-1#L97 nói nội dung mail ở lại Google, app chỉ giữ ngắn hạn. (a) Chỉ mục chỉ lưu id, thời gian, địa chỉ, nhãn và trạng thái; tiêu đề và đoạn trích lấy từ Gmail theo từng trang 20 dòng bằng một lệnh batch metadata, rồi đo N-01 (≤ 1,5 s) sớm ở staging; nếu không đạt thì quay lại hỏi (đề xuất; giữ đúng SRC-1#L97). (b) Lưu cả tiêu đề và đoạn trích trong chỉ mục: nhanh nhất nhưng là một phần nội dung mail nằm trong cơ sở dữ liệu, cần sửa BRIEF-1/K-31.

A: đồng ý theo đề xuất (cho cả 8 câu Q1 đến Q8 trong docs/cau-hoi-dsn-1-vong-4-2026-10-27.md)
