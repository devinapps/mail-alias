---
id: SRC-135
title: Owner yêu cầu 2026-11-30 chữ ký theo alias, mail lịch mở chậm, GUI admin
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-30
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-30
approved_hash: sha256:71d3287c79c8b3492151e504
---
Owner (HoaNguyen), chat ngày 2026-11-30.

Yêu cầu ban đầu:
"làm phần chữ kí cá nhân ( footer ) của mỗi account 
cải thiện phần performance của loading ( nhất là load schedule ) 
cải thiện luôn GUI của admin."

Claude hỏi: ai đặt chữ ký, văn bản thuần hay HTML, chèn khi nào, mỗi account hay mỗi alias; chậm ở đâu; màn admin nào và điều gì khó dùng.

Owner trả lời:
"1. chữ kí nghĩa là dấu ấn cá nhân : tên, phone, công ty , slogan.... thường tự add ở footer của mỗi email. ( có HTML + logo ). mỗi alias một chữ kí.
2. chậm khi mở các mail liên quan calendar.
3. width của màn hình admin, style,..."

Claude hỏi, kèm đề xuất: chưa có NFR cho việc mở thư lời mời lịch (SPEC-8 N-01 chỉ phủ xem lịch tuần); mở mail lịch nên nhanh tới mức nào (p95), đề xuất ≤ 2 giây hoặc ≤ 1 giây.

Owner trả lời:
"≤ 2 giây"
