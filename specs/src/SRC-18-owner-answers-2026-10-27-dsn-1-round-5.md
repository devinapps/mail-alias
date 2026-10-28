---
id: SRC-18
title: Owner answers 2026-10-27 DSN-1 round 5
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-10-27
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-28
approved_hash: sha256:c46a5711b5c5810a5d55e5fa
---
Owner answers, DSN-1 decisions round 5, 2026-10-27 (owner: HoaNguyen)

Từ phát hiện chặn duyệt trong specs/review/DSN-1-0.1.0.md và specs/review/SPEC-4-0.1.1.md. Mỗi câu kèm đề xuất có nguồn. Trả lời "theo đề xuất" hoặc ghi số câu muốn đổi.

- **Q1 Endpoint không cần phiên (SPEC-1/R-06)**: SPEC-1/R-06 chỉ cho đăng nhập, đăng xuất và endpoint SSO chạy không cần phiên, nhưng dịch vụ uptime bên ngoài (DEC-15) cần gọi một endpoint kiểm sức khỏe, và Gmail push gọi endpoint nhận thông báo bằng token OIDC của Pub/Sub, không có phiên. SRC-1#L316 cho phép ngoại lệ là "endpoint mang xác thực riêng" nằm trong một danh sách được review. (đề xuất: sửa SPEC-1/R-06 bằng revision, thêm hai mục vào danh sách công khai được review: endpoint sức khỏe chỉ trả trạng thái và version, không dữ liệu nào khác; endpoint Gmail push chỉ nhận request có token OIDC hợp lệ của Pub/Sub, sai token trả 401)
- **Q2 Khôi phục từ sao lưu gồm những bảng nào (SPEC-4/R-07)**: SRC-1#L350 nói bản sao lưu không gồm phiên. (đề xuất: khôi phục không chạm bảng phiên, nhật ký audit, lịch sử bảo mật và trạng thái phát hành; phiên cũ mất hiệu lực nên mọi người đăng nhập lại; lịch sử bảo mật và audit giữ nguyên như bản ghi chỉ thêm (SPEC-1/R-15, SPEC-4/R-18); trạng thái phát hành giữ nguyên để rollback đúng bản)
- **Q3 Dọn tệp tạm (DEC-07, SPEC-3/N-05 ≤ 1 giờ)**: Việc dọn mỗi 10 phút xóa bản "quá 1 giờ" để một tệp sống tới 1 giờ 10 phút, vượt SPEC-3/N-05. (đề xuất: việc dọn mỗi 10 phút xóa bản đã sống quá 50 phút, nên không tệp nào sống quá 1 giờ; link tải vẫn hạn 5 phút)
- **Q4 Giữ nội dung thông báo admin bao lâu (SPEC-2/DF-07)**: Thông báo admin (tiêu đề, nội dung) được lưu trong cơ sở dữ liệu, là ngoại lệ duy nhất của nguyên tắc không lưu nội dung (BRIEF-1/K-31). (đề xuất: giữ một năm như nhật ký audit (SPEC-4/R-18, T-10), rồi xóa cùng lượt dọn audit)
- **Q5 Cảnh báo CPU và bộ nhớ (SPEC-4/R-09)**: R-09 chưa nói vượt 70 % trong bao lâu mới cảnh báo và có lặp lại không. (đề xuất: cảnh báo khi vượt 70 % liên tục 5 phút; gửi theo cách gộp của SPEC-4/R-11: một cảnh báo khi bắt đầu, nhắc mỗi giờ khi còn, một cảnh báo khi hết)
- **Q6 Cảnh báo CPU và bộ nhớ chạy ở đâu**: (đề xuất: worker trên EC2 tự đọc số liệu CPU và bộ nhớ rồi gửi qua SES, không thêm Lambda; khớp SRC-15#L37 "EC2 cho dễ"). Lựa chọn khác: CloudWatch alarm, SNS, Lambda, SES.
- **Q7 CODEOWNERS**: những tài khoản GitHub nào bắt buộc duyệt thay đổi cấu hình production và pipeline (không có đề xuất, cần owner cho tên).

A: theo đề xuất (cho Q1 đến Q6; Q7 chưa có trả lời)
