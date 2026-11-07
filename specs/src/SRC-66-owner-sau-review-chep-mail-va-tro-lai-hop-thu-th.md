---
id: SRC-66
title: Owner: sau review chép mail và trở lại hộp thư thật
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-07
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-07
approved_hash: sha256:401e5dba37a3b3bf8b5dc311
---
Owner (HoaNguyen), chat ngày 2026-11-07, trả lời câu hỏi sau review SPEC-3 0.3.0 và DSN-1 0.4.0.

Claude hỏi: "Alias trở lại hộp thư thật khi tài khoản cũ .old còn: .old đã có sẵn bản gốc của thư đã nhập (cùng Message-ID). Quy tắc "trùng thì bỏ qua" sẽ bỏ qua chúng, nên thư lan@ đã xóa hay đã đọc trong app vẫn nằm nguyên ở Inbox, chưa đọc. Xử lý thế nào?" với hai lựa chọn: cập nhật bản gốc (thư trùng không chép lại, nhưng nhãn và trạng thái của bản gốc ở .old được sửa theo app: đã đọc, Trash, Spam, nhãn Imported), hoặc bỏ qua.
Owner chọn:
"Cập nhật bản gốc (Recommended)"

Claude hỏi: "Khi tài khoản cũ đã bị xóa (AC-128), không thể chép trước vì chưa có hộp thư, và Google không cho tạo lan@ khi địa chỉ còn trên hub. Thứ tự nào?" với hai lựa chọn: gỡ alias, tạo lan@, rồi chép (gỡ alias, tạo tài khoản mới lan@, rồi chép toàn bộ thư từ hub vào đó; thư gửi tới trong vài phút giữa hai bước có thể bị trả lại), hoặc tạo hộp thư tạm trước (app tạo lan.tmp-<ngày>@, chép vào đó, gỡ alias, rồi đổi tên thành lan@).
Owner chọn:
"Gỡ alias, tạo lan@, rồi chép (Recommended)"

Claude hỏi: "Chuyển địa chỉ: thư thử nào không tới thì dừng, và chờ thư thử bao lâu?" với hai lựa chọn: cả 3 thư, mỗi thư chờ 5 phút (sau chép, sau đổi tên, sau thêm alias; thư nào quá 5 phút chưa tới hộp thư đang giữ địa chỉ thì dừng), hoặc cả 3 thư, mỗi thư chờ 10 phút.
Owner chọn:
"Cả 3 thư, mỗi thư chờ 5 phút (Recommended)"

Claude hỏi: "Trần chờ 10 phút và "dừng, chạy tiếp từ bước dở" có áp cả cho job chuyển hộp thư nhân viên thành alias của SPEC-2 (TK-45, hiện chờ không giới hạn) không?" với hai lựa chọn: áp cả hai (một quy tắc cho mọi lần chuyển địa chỉ; cần thêm bản sửa SPEC-2 và một task), hoặc chỉ SPEC-3.
Owner chọn:
"Áp cả hai (Recommended)"
