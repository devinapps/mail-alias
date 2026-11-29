---
id: SRC-122
title: Owner trả lời 2026-11-29 ba câu biên hạn và thu hồi access token
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-29
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-29
approved_hash: sha256:696ebb2e48ce23369711926b
---
Owner (HoaNguyen), chat ngày 2026-11-29, sau review lượt hai của revision SPEC-11 1.0.0.

Claude hỏi, kèm đề xuất:
1. (Q-J1) Dùng lại mã. Mã sống 60 giây, access token sống 300 giây; thư viện chỉ thu hồi token khi mã còn hạn và client, verifier đúng; bên thua trong cuộc đua hai request đồng thời không bị tính là dùng lại. Đề xuất sửa R-03 thành: thu hồi chỉ khi dùng lại trong 60 giây đầu với client và verifier đúng.
2. (Q-J2) Biên 300 giây. Thư viện hết hạn token tại đúng giây 300 (exp <= now, giây nguyên). Đề xuất ghi vào R-05 rằng token hết hạn tại đúng 300 giây, và AC-92 đo thêm biên T+300.
3. (Q-J3) AC-91. Issuer hoặc audience sai chỉ dựng được bằng cách sửa bản ghi lưu. Đề xuất giữ như phòng thủ chiều sâu.

Owner trả lời:
"Đúng, theo đề xuất"
