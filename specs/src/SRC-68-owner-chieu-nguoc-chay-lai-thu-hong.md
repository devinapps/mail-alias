---
id: SRC-68
title: Owner: chiều ngược, chạy lại, thư hỏng
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-07
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-07
approved_hash: sha256:0f1256ec916df41a89c155a1
---
Owner (HoaNguyen), chat ngày 2026-11-07, trả lời câu hỏi sau lượt review thứ ba của SPEC-2 0.4.0, SPEC-3 0.3.0, DSN-1 0.4.0.

Claude hỏi: "Chiều ngược (alias trở lại hộp thư thật) cũng đang có hai đường: SPEC-2 (API-52, TK-46 chưa làm) chỉ gỡ địa chỉ rồi đổi tên lại, không chép thư; SPEC-3 (API-86) chép thư về rồi mới chuyển. Gộp thế nào?" với hai lựa chọn: một đường, có chép thư (theo SPEC-3/R-32 (API-86); API-52 của SPEC-2 bỏ, SPEC-2/R-18 trỏ sang SPEC-3/R-32), hoặc giữ cả hai (API-52 cho trường hợp không cần giữ thư).
Owner chọn:
"Một đường, có chép thư (Recommended)"

Claude hỏi: "Job dừng vì chờ địa chỉ quá 10 phút. Khi admin chạy lại, bước chờ được thêm bao lâu?" với hai lựa chọn: thêm 10 phút mới (mỗi lần chạy lại kiểm Google trước; còn trỏ thì chờ thêm tối đa 10 phút tính từ lúc chạy lại), hoặc chỉ kiểm một lần (chạy lại chỉ đọc Google một lần; còn trỏ thì dừng ngay).
Owner chọn:
"Thêm 10 phút mới (Recommended)"

Claude hỏi: "Một thư hỏng vĩnh viễn (Gmail luôn từ chối chép) khiến job chuyển đổi không bao giờ qua bước chép. Xử lý thế nào?" với hai lựa chọn: admin xác nhận bỏ qua (kết quả liệt kê thư lỗi; admin chạy lại kèm xác nhận chấp nhận bỏ các thư đó thì job đi tiếp; tài khoản cũ vẫn giữ bản gốc), hoặc không bao giờ bỏ (phải xử lý thủ công thư đó ở Google rồi chạy lại).
Owner chọn:
"Admin xác nhận bỏ qua (Recommended)"
