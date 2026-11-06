---
id: SRC-63
title: Owner: chuyển hộp thư nhân viên thành alias (tên cũ, lúc chép, cảnh báo xóa)
version: 1.0.0
status: draft
owner: HoaNguyen
kind: owner-answers
received: 2026-11-06
from: HoaNguyen
supersedes:
approved_by:
approved_at:
approved_hash:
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
