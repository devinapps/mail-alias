---
id: SRC-19
title: Owner answers 2026-10-27 R-09 alert details
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-10-27
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-28
approved_hash: sha256:4152e594a37e793d37336956
---
Owner answers, SPEC-4/R-09 CPU and memory alert details, 2026-10-27 (owner: HoaNguyen)

Q1: Độ trễ cảnh báo (AC-140 tự mâu thuẫn với "hoặc sớm hơn"): (đề xuất: cảnh báo gửi trong tối đa 5 phút sau khi đủ điều kiện, theo SPEC-4/N-06 (SRC-1#L352); bỏ cụm "hoặc sớm hơn")
Q2: Thế nào là "liên tục 5 phút": (đề xuất: đo mỗi 1 phút; 5 lần đo liên tiếp đều trên 70 % thì tính là liên tục; một lần đo thiếu hoặc không trên 70 % làm chuỗi đứt)
Q3: Khi nào cảnh báo "hết": (đề xuất: sau 5 lần đo liên tiếp không trên 70 %, đối xứng với lúc bắt đầu, để dao động quanh 70 % không gửi hàng loạt thư, trái ý gộp của SPEC-4/R-11)
Q4: CPU và bộ nhớ cùng vượt: (đề xuất: hai chuỗi cảnh báo độc lập, mỗi chỉ số một chuỗi bắt đầu, nhắc mỗi giờ, hết; tiêu đề thư nêu tên chỉ số và tên môi trường)
Q5: Môi trường nào có cảnh báo: (đề xuất: cả production và staging, vì SPEC-4/T-01 nói mỗi môi trường có hộp thư vận hành riêng)

A: theo đề xuất (cho cả 5 điểm Q1 đến Q5)
