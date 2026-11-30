---
id: SRC-133
title: Owner trả lời 2026-11-30 thêm cờ skip-existing cho migrate-accounts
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
Owner (HoaNguyen), chat ngày 2026-11-30, khi chuyển dữ liệu 50 tài khoản (SRC-132).

Claude hỏi, kèm đề xuất:
ops-cli migrate-accounts đọc cả 50 tài khoản (alias lẫn admin) còn migrate đã tạo 46 alias, nên chạy cả hai thì migrate-accounts báo already_exists cho alias và không chuyển được 4 admin; chạy migrate-accounts trước thì hub_missing vì hub chỉ do migrate tạo. Phương án (a): migrate-accounts chỉ xử lý admin, nhưng làm sai ít nhất 5 test hiện có (alias chạy qua migrate-accounts) và đổi hành vi đã test. Phương án (b): thêm cờ migrate-accounts --apply --skip-existing, bỏ qua tài khoản đã có trong cơ sở dữ liệu thay vì báo already_exists; hành vi mặc định giữ nguyên; thứ tự chạy là migrate --apply rồi migrate-accounts --apply --skip-existing. Đề xuất (b), không đổi DSN-1.

Owner trả lời:
"Thêm cờ skip-existing"
