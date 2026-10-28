---
id: SRC-21
title: Owner answers 2026-10-27 DSN-1 round 6
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-10-27
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-28
approved_hash: sha256:3d4e4afa4ebb6307a57d75af
---
Owner answers, DSN-1 decisions round 6, 2026-10-27 (owner: HoaNguyen)

Từ review lần hai của DSN-1 (specs/review/DSN-1-0.1.0.md). Mỗi câu kèm đề xuất có nguồn. Trả lời "theo đề xuất" hoặc ghi số câu muốn đổi.

- **Q1 Retry gửi mail sau khi lỗi và dọn tệp tạm (SPEC-3/R-20, N-05)**: SPEC-3/R-20 hứa "Retry trong vòng 1 giờ sau lần gửi lỗi không phải tải lại" và N-05 đặt trần "≤ 1 giờ" (SRC-1#L268). Việc dọn mỗi 10 phút xóa bản quá 50 phút (SRC-18#L21) làm lời hứa Retry còn 50 phút, và nếu dọn đúng 60 phút thì bản tạm có thể sống quá 1 giờ. (đề xuất: việc dọn chạy mỗi 1 phút và xóa bản không dùng quá 59 phút; sửa SPEC-3/R-20 bằng revision thành "Retry trong vòng 59 phút không phải tải lại"; trần N-05 giữ nguyên, không bản tạm nào sống quá 1 giờ; thay câu trả lời SRC-18#L21)
- **Q2 Khôi phục từ sao lưu và phiên đăng nhập (SPEC-4/R-07)**: SRC-1#L350 loại phiên khỏi bản sao lưu. Câu hỏi Q2 vòng 5 của mình tự mâu thuẫn: vừa "không chạm bảng phiên" vừa "phiên cũ mất hiệu lực". Sau khi khôi phục mật khẩu, vai trò và trạng thái quay về bản cũ, nên giữ phiên cũ là giữ quyền đã bị thu hồi. (đề xuất: khôi phục xóa toàn bộ phiên, mọi người đăng nhập lại; không chạm nhật ký audit, lịch sử bảo mật và trạng thái phát hành; thay câu trả lời SRC-18#L20)
- **Q3 Thời điểm xóa bản ghi tròn một năm (SPEC-1/R-19, SPEC-4/T-10)**: SPEC-1/R-19 viết "cùng ngày năm sau", SPEC-4/T-10 viết "cùng ngày giờ năm sau". (đề xuất: một nghĩa duy nhất theo SPEC-4/T-10 (SRC-8#L22 đã chốt 29/2 thành 28/2): xóa khi tới đúng ngày giờ đó theo múi giờ công ty; sửa chữ SPEC-1/R-19 trong bản sửa 0.2.2 đang chờ duyệt để trỏ tới T-10)
- **Q4 Giám sát từng chức năng từ bên ngoài (SPEC-4/R-10, AC-29, AC-30, SRC-1#L352)**: endpoint sức khỏe chỉ kiểm api và cơ sở dữ liệu, không đo được riêng đăng nhập hay mail. (đề xuất: dịch vụ giám sát bên ngoài chạy hai kiểm tra nhiều bước mỗi phút ở mỗi môi trường: đăng nhập bằng một alias thử nghiệm mang dấu test (SPEC-4/T-05), và mở danh sách Inbox của alias đó; báo cáo tháng theo từng chức năng; chọn nhà cung cấp (UptimeRobot hay Better Stack) sau một spike ngắn trong PLAN, điều kiện là hỗ trợ kiểm nhiều bước có đăng nhập)

A: theo đề xuất (cho cả 4 câu Q1 đến Q4)
