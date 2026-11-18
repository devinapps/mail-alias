---
id: SRC-92
title: Owner answers 2026-11-18: khóa gộp invite.ics
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-18
from: owner
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-18
approved_hash: sha256:f949ecde6ab41c610b974545
---
Q. Gộp invite.ics trùng: hai phần lịch được coi là "trùng" khi nào (để không nuốt mất một lời mời khác cùng tên)?
A. Cùng tên + cùng nội dung: chỉ gộp khi hai phần .ics cùng tên và nội dung giống hệt từng byte (đúng như Google gửi một bản 2 lần); hai lời mời khác nhau dù cùng tên, cùng size vẫn là 2 thẻ. Áp cho mọi thư; phần lịch nhận theo loại text/calendar, application/ics hoặc tên đuôi .ics; tải về bản text/calendar nếu có.
