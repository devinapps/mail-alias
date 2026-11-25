---
id: SRC-109
title: Owner trả lời 2026-11-25 phạm vi SPEC Google SSO và danh tính doc có sẵn
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-25
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-25
approved_hash: sha256:be04c8ec2f7e1dd201d6d671
---
<!-- Paste the source verbatim below this comment. Do not summarize, translate or fix it. Cite it as SRC-109#L<line>. Once approved it never changes; add a new SRC with supersedes: to replace it. -->
Owner (HoaNguyen), chat ngày 2026-11-25, tiếp theo SRC-108.

Claude đề xuất:
Q1: Tách module Google SSO & Identity (BRIEF-1/C-67 đến C-75) thành hai SPEC cùng domain tai-khoan: SPEC "Danh tính Google của alias" (C-67, C-68: tạo, xóa, giới hạn) và SPEC "Đăng nhập Google qua app và mở file trong Google" (C-69 đến C-75), SPEC sau trích SPEC trước cho danh tính, SPEC-9 cho quyền file, SPEC-1/R-06 và SPEC-1/R-07 cho endpoint công khai và tách phiên.
Q2: Các tài khoản .doc@ app cũ đã tạo (SRC-1 SSO-004 bắt từ chối nhận danh tính có sẵn mà app không tự tạo): (a) lệnh migrate chép danh sách .doc@ từ DynamoDB cũ sang và coi là "app đã tạo", hay (b) xóa hết và tạo lại (mất quyền trên file đã chia sẻ cho các danh tính đó). Claude đề xuất (a).

Owner trả lời:
"a theo đề xuất"
