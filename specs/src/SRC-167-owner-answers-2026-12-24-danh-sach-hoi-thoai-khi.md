---
id: SRC-167
title: Owner answers 2026-12-24 danh sach hoi thoai khi Gmail gioi han tan suat
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-12-24
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-24
approved_hash: sha256:eb6ae29e4f18508890a723d9
---
Owner answers 2026-12-24: danh sách hội thoại khi Gmail giới hạn tần suất (owner: HoaNguyen; câu hỏi và câu trả lời do phiên Claude "Tình trạng subdomain email.inapps.net" chuyển lại từ chat với owner)

Q1: Cho danh sách thư chia lô tối đa 25 thư và tự thử lại phần bị Gmail từ chối?
Phương án 1 (chia lô và thử lại): mỗi lô tối đa 25 thư; chỉ thử lại phần lỗi, tối đa 2 lần, chờ tổng cộng không quá 3 giây; vẫn lỗi thì trả 503 kèm "Try again"; trang gặp 429 chậm thêm 1 đến 3 giây, vượt mốc 1,5 giây của N-01.
Phương án 2 (chỉ chia lô): chia lô, không thử lại.
A1: Chia lô và thử lại

Ghi chú của người ghi (không phải lời owner): bảng phương án không nêu cách chia thời gian chờ giữa hai lần thử lại, không nêu Retry-After, và không nêu lỗi 5xx.
