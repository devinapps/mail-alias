---
id: SRC-69
title: Owner: xóa tài khoản cũ có thư bỏ qua, file và lịch chiều ngược, thư đã xóa hẳn
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-07
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-07
approved_hash: sha256:df7cec0d3faaa891f702edf1
---
Owner (HoaNguyen), chat ngày 2026-11-07, trả lời câu hỏi sau lượt review thứ tư của SPEC-2 0.4.0, SPEC-3 0.3.0, DSN-1 0.4.0.

Claude hỏi: "Thư hỏng đã được admin xác nhận bỏ qua chỉ còn bản gốc ở tài khoản cũ. Khi admin xóa tài khoản cũ thì sao?" với hai lựa chọn: cho xóa, hộp thoại nêu số thư sẽ mất (hộp thoại xóa thêm dòng "N thư không chép được sẽ mất cùng tài khoản này"; chỉ các thư đã xác nhận mới được tính là đã xử lý), hoặc không cho xóa (còn thư bỏ qua thì tài khoản cũ không xóa được qua app).
Owner chọn:
"Cho xóa, hộp thoại nêu số thư sẽ mất (Recommended)"

Claude hỏi: "Alias trở lại hộp thư thật: file Drive và lịch tạo trên hub từ lúc chuyển đổi có chép về không? (SRC-1 nói chiều nào cũng chép mail, file, lịch; hiện chỉ chép mail.)" với hai lựa chọn: chép cả, sau MVP (ghi yêu cầu chép file và lịch chiều ngược, làm cùng bộ chép lịch/file (chưa có); MVP chỉ chép mail), hoặc chỉ mail (chiều ngược không chép file, lịch; admin tự xử lý).
Owner chọn:
"Chép cả, sau MVP (Recommended)"

Claude hỏi: "Thư alias đã xóa hẳn (quá 30 ngày trong Trash) vẫn còn bản gốc chưa đọc ở Inbox của tài khoản cũ .old. Khi trở lại hộp thư thật thì sao?" với hai lựa chọn: chuyển vào Trash (bản gốc ở .old của thư đã xóa hẳn được chuyển vào Trash để không sống lại), hoặc để nguyên (không động tới thư alias không còn sở hữu).
Owner chọn:
"Chuyển vào Trash (Recommended)"
