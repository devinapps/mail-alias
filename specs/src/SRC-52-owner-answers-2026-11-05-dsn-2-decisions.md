---
id: SRC-52
title: Owner answers 2026-11-05 DSN-2 decisions
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-05
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-05
approved_hash: sha256:eba08654e47436dccacfc300
---
Owner answers, DSN-2 decisions, 2026-11-05 (owner: HoaNguyen)

Owner reply verbatim: "theo đề xuất"

Q1: Lưu danh sách khách app tự giữ ở đâu?
A1: Bảng PostgreSQL event_guest.
Q2: Lưu bản ghi lời mời đã áp ở đâu?
A2: Bảng PostgreSQL calendar_applied_invitation.
Q3: Lưới lịch ở web?
A3: Dùng thư viện FullCalendar (MIT), chỉnh CSS theo design system.
Q4: Đọc và dựng iCalendar?
A4: Thư viện ical.js (MPL-2.0).
Q5: Scope Calendar cấp cho backend?
A5: Scope https://www.googleapis.com/auth/calendar; Workspace admin nhập lại toàn bộ danh sách scope.
