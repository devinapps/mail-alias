---
id: SRC-63
title: Owner: chuyển hộp thư nhân viên thành alias (tên cũ, lúc chép, cảnh báo xóa)
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-06
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-06
approved_hash: sha256:05f588fe142e2a39fc1f916e
---
Owner (HoaNguyen), chat ngày 2026-11-06, trả lời câu hỏi cho PLAN-3/TK-45 (chuyển hộp thư nhân viên thành alias).

Claude hỏi: "Chuyển hộp thư nhân viên thành alias (TK-45): tài khoản nhân viên cũ (vd em.vo@inapps.net) phải đổi tên để nhả địa chỉ (SPEC-2/R-18). Đổi thành tên gì?" với hai lựa chọn: <tên>.old-<yyyymmdd> (ví dụ em.vo.old-20261106@inapps.net), hoặc admin nhập tên mới.
Owner chọn:
"<tên>.old-<yyyymmdd> (Recommended)"

Claude hỏi: "Khi nào chép mail, lịch, file từ hộp thư nhân viên sang hub? SRC-1 ACC-035 ghi "chép khi địa chỉ còn nhận thư, chỉ chuyển địa chỉ sau khi chép"." với hai lựa chọn: chép trước khi đổi tên (chép xong và không còn phần lỗi thì mới đổi tên và chuyển địa chỉ; "đã kiểm" = không còn phần chưa chép; thư đến trong lúc chép vẫn vào hộp thư cũ), hoặc chuyển địa chỉ trước, chép sau.
Owner chọn:
"Chép trước khi đổi tên (Recommended)"

Claude hỏi: "Xóa tài khoản nhân viên cũ làm mất quyền sở hữu file Drive của họ (SRC-1 TC-14). Cảnh báo admin thế nào?" với hai lựa chọn: hộp thoại xác nhận ("Xóa tài khoản <tên cũ>? File Drive do tài khoản này sở hữu sẽ chuyển cho admin hoặc bị xóa theo cài đặt Workspace." + nút Xóa; thiếu xác nhận thì API trả 400), hoặc không xóa qua app.
Owner chọn:
"Hộp thoại xác nhận (Recommended)"

Sau review SPEC-2 0.3.0, Claude hỏi tiếp bốn câu.

Claude hỏi: "Thư đến sau lần chép đạt nhưng trước khi hub giữ địa chỉ (lúc đổi tên, chờ Google nhả, có thể vài phút) sẽ nằm ở tài khoản cũ. Xử lý thế nào?" với hai lựa chọn: chép bù trước khi cho xóa (sau khi hub giữ địa chỉ, app chép bù một lần nữa từ tài khoản cũ; chỉ khi lần này không còn phần chưa chép mới cho xóa tài khoản cũ), hoặc chấp nhận mất.
Owner chọn:
"Chép bù trước khi cho xóa (Recommended)"

Claude hỏi: "Chép không xong (lỗi lặp lại hoặc thư đến liên tục) thì dừng khi nào?" với hai lựa chọn: 5 lần hoặc 60 phút (quá 5 lượt chép hoặc 60 phút mà vẫn còn phần chưa chép: dừng, không đổi tên, địa chỉ vẫn ở hộp thư nhân viên; kết quả job liệt kê phần chưa chép, cảnh báo vận hành; admin chạy lại được), hoặc 3 lần hoặc 30 phút.
Owner chọn:
"5 lần hoặc 60 phút (Recommended)"

Claude hỏi: "Tên đổi thành <tên>.old-<yyyymmdd> đã có sẵn (vd chuyển đổi hai lần trong một ngày) thì sao?" với hai lựa chọn: thêm hậu tố -2, -3 (em.vo.old-20261106-2@inapps.net; ngày và tên được chốt lúc bắt đầu đổi tên và giữ nguyên khi thử lại), hoặc từ chối chuyển đổi.
Owner chọn:
"Thêm hậu tố -2, -3 (Recommended)"

Claude hỏi: "Hộp thoại xóa ghi "Xóa tài khoản <tên cũ>?". <tên cũ> là tên nào?" với hai lựa chọn: cả hai ("Xóa tài khoản em.vo.old-20261106@inapps.net (trước đây là em.vo@inapps.net)?"), hoặc chỉ tên đã đổi.
Owner chọn:
"Cả hai (Recommended)"
