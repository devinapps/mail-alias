---
id: SRC-51
title: Owner answers 2026-11-05 SPEC-8 review round
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-05
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-05
approved_hash: sha256:ffeb34fbfaa7cd5e67fb2fec
---
Owner answers, clarify SPEC-8, 2026-11-05 (owner: HoaNguyen)

Owner reply verbatim: "theo đề xuất"

Q1: Thư có dữ liệu lịch không đọc được (SRC-1#L339 và SRC-1#L414 mâu thuẫn)?
A1: Báo một lần trong dòng tóm tắt, sau đó để riêng và không báo lại.
Q2: Alias chưa có send-as tạo sự kiện có khách: sự kiện có được lưu không?
A2: Không lưu, báo lỗi "Alias chưa sẵn sàng gửi thư, liên hệ admin".
Q3: Bấm Gửi lại khi thư lỗi?
A3: Nút khóa trong lúc đang gửi nên khách chỉ nhận một thư; gửi lại vẫn lỗi thì giữ thông báo kết quả một phần và vẫn có nút Gửi lại.
Q4: Bấm link trên thẻ lời mời trong mail khi lời mời chưa có trên lịch?
A4: App đồng bộ trước rồi mở đúng sự kiện; nếu vẫn không thấy thì mở lịch đúng ngày đó kèm câu "Lời mời chưa có trên lịch".
