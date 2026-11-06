---
id: SRC-59
title: Owner: thông báo đặt lại mật khẩu chỉ hiện 1 lần mỗi lần đặt lại
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-06
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-06
approved_hash: sha256:fa170eabc657c3a30895544c
---
Owner (HoaNguyen), chat ngày 2026-11-06, về khối thông báo đặt lại mật khẩu dưới thanh phiên (SPEC-7/R-05, SPEC-1/R-15).

Owner chọn vùng thông báo đặt lại mật khẩu trên trang và viết:
"phần này ko càn hiển thị."

Claude hỏi: "Muốn xử lý khối thông báo đặt lại mật khẩu thế nào?" với hai hướng: chuyển vào Lịch sử bảo mật, hoặc bỏ hẳn.
Owner trả lời:
"chỉ hiện 1 lần"

Claude hỏi: ""Chỉ hiện 1 lần" nghĩa là gì?" với hai lựa chọn: 1 lần cho mỗi lần đặt lại (hiện ở lần đăng nhập đầu tiên sau khi admin đặt lại, sau đó không hiện nữa; dấu vết vẫn còn trong Lịch sử bảo mật), hoặc 1 lần cho mỗi phiên.
Owner trả lời:
"1 lần mỗi lần đặt lại"

Claude hỏi: "Bạn xác nhận đăng nhập bằng mật khẩu tạm không tính là "đã báo"?" (lần đăng nhập bằng mật khẩu tạm vẫn hiện thông báo nhưng không tính; thông báo chỉ thành "đã báo" ở lần đầu alias đăng nhập bằng mật khẩu do chính họ đặt), với hai lựa chọn: Xác nhận, hoặc tính cả mật khẩu tạm.
Owner trả lời:
"Xác nhận"
