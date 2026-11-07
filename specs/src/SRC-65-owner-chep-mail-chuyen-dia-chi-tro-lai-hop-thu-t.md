---
id: SRC-65
title: Owner: chép mail, chuyển địa chỉ, trở lại hộp thư thật
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-07
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-07
approved_hash: sha256:272804d9612877c81467d762
---
Owner (HoaNguyen), chat ngày 2026-11-07, trả lời câu hỏi cho PLAN-4/TK-50, TK-52, TK-53, TK-55.

Claude hỏi: "Alias trở lại hộp thư thật (TK-55): chép thư của alias về đâu? Lúc chép, địa chỉ lan@ vẫn trỏ về hub, nên hộp thư thật duy nhất còn là tài khoản cũ đã đổi tên (lan.old-<ngày>@)." với hai lựa chọn: tài khoản cũ .old (chép vào lan.old-<ngày>@, app được mạo danh nó suốt lượt chạy; tài khoản cũ đã bị xóa thì từ chối 409 và admin phải tạo hộp thư trước), hoặc hộp thư mới admin tạo.
Owner chọn:
"Tài khoản cũ .old (Recommended)"

Claude hỏi: "Giữ sao khi alias trở lại hộp thư thật: trạng thái riêng của alias không lưu sao. Lấy sao từ đâu?" với hai lựa chọn: label STARRED trên hub (lấy từ thư trên hub; sao do alias khác cùng hub gắn cũng đi theo), hoặc không giữ sao.
Owner chọn:
"Label STARRED trên hub (Recommended)"

Claude hỏi: "Chuyển địa chỉ sau khi chép (TK-53): chờ địa chỉ hết trỏ về tài khoản cũ bao lâu, và thư thử không tới thì sao?" với hai lựa chọn: chờ tối đa 10 phút, thư thử lỗi thì dừng (chạy nền như job, không trong request; quá hạn hoặc thư thử không tới: dừng, báo lỗi, cảnh báo vận hành, admin chạy tiếp từ bước dở), hoặc chờ 60 phút, thư thử lỗi vẫn chạy tiếp.
Owner chọn:
"Chờ tối đa 10 phút; thư thử lỗi thì dừng (Recommended)"

Claude hỏi: "Số thư trong kết quả chép/chạy thử (TK-50, TK-52): tách thành ba số đã chép + bỏ qua vì đã có + lỗi (tổng bằng số thư nguồn) có đúng ý bạn?" với hai lựa chọn: đúng, ba số tách ("bỏ qua" là thư đã chép ở lượt trước tới cùng alias; thư lỗi tính riêng), hoặc gộp lỗi vào bỏ qua.
Owner chọn:
"Đúng, ba số tách (Recommended)"

Claude hỏi tiếp: "Tôi hỏi sai một chi tiết ở câu trước. SPEC-3 (R-32, AC-128) đã duyệt quy định: tài khoản cũ đã bị xóa thì app tạo tài khoản mới lan@ và chép thư vào đó. Còn câu hỏi của tôi lại ghi "từ chối 409". Khi tài khoản cũ đã bị xóa, giữ cách nào?" với hai lựa chọn: giữ theo SPEC-3 (tạo tài khoản mới lan@ rồi chép vào đó như AC-128; chỉ khi tài khoản cũ còn thì chép vào lan.old-<ngày>@), hoặc từ chối 409.
Owner chọn:
"Giữ theo SPEC-3 (Recommended)"
