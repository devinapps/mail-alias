---
id: SRC-155
title: Owner answers 2026-12-02 change SPEC-6 AC-161 AC-163 AC-169 AC-170
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-12-02
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-02
approved_hash: sha256:b76d743c433d29b322be17ce
---
Owner answers, change SPEC-6 (AC-161, AC-163, AC-169, AC-170), 2026-12-02 (owner: HoaNguyen)

Q1 (SPEC-6/AC-169, R-28, ASM-35): SPEC-6/AC-169 (R-28, ASM-35) nói danh sách bước của Chuyển nhân viên thành alias hiện như bảng hai cột Bước và Kết quả, nhưng UI hiện là danh sách `<ol>` toàn chữ. Xử lý thế nào?
A1: Sửa spec cho khớp UI. Sửa R-28, ASM-35 và AC-169: danh sách bước là danh sách dọc cuộn ngang trong thẻ, không có cột. Cần một change SPEC-6.

Q2 (SPEC-6/AC-161, AC-170): SPEC-6/AC-161 và AC-170 đòi một tài khoản có đủ năm nút (Xem bước, Đặt lại mật khẩu, Tắt login, Xóa, Cấp vai trò admin), nhưng UI chỉ hiện tối đa bốn nút một dòng vì "Tắt login" và "Xem bước" loại trừ nhau theo trạng thái. Xử lý thế nào?
A2: Sửa Given thành hai dòng (Recommended). Sửa AC-161 và AC-170: một dòng setup incomplete (4 nút) và một dòng enabled (4 nút), kiểm cả hai; min-width 880px giữ nguyên. Cần một change SPEC-6 (cùng bộ với AC-163).

Q3 (SPEC-6/AC-163): SPEC-6/AC-163 nói lời giải thích dài ở trang Audit, nhưng bảng audit không có cột giải thích (R-05). Test đang dùng actor và target 80 ký tự. Xử lý thế nào?
A3: Sửa AC thành actor/target dài (Recommended). Sửa Given của AC-163 cho khớp bảng thật; cùng một change SPEC-6 với AC-161/170. Sau đó AC-163 được tick.
