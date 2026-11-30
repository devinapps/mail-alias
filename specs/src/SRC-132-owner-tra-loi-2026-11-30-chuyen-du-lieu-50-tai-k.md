---
id: SRC-132
title: Owner trả lời 2026-11-30 chuyển dữ liệu 50 tài khoản trước, hoãn SSO
version: 1.0.0
status: draft
owner: HoaNguyen
kind: owner-answers
received: 2026-11-30
from: HoaNguyen
supersedes:
approved_by:
approved_at:
approved_hash:
---
Owner (HoaNguyen), chat ngày 2026-11-30, sau khi Claude nêu hệ quả của việc không có SSO.

Claude hỏi, kèm đề xuất:
Phần SSO của DSN-4 (OIDC provider và danh tính .doc@) chưa có mã, nên không ảnh hưởng production mới hiện tại. Khi chuyển alias-mail.inapps.net sang app mới mà chưa có SSO thì Google không đăng nhập được các danh tính .doc@ (hệ cũ đang là nhà cung cấp OIDC), và alias bị xóa ở app mới để sót tài khoản .doc@ trong Google. Hướng (a): chuyển dữ liệu 50 tài khoản trước, giữ alias-mail.inapps.net ở hệ cũ làm nhà cung cấp OIDC, hoãn SSO; DSN-4 giữ draft. Hướng (b): xây SSO để chuyển cả domain. Đề xuất (a).

Owner trả lời:
"Chuyển dữ liệu trước, hoãn SSO"
