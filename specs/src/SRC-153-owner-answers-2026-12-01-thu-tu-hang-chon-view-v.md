---
id: SRC-153
title: Owner answers 2026-12-01 thứ tự hàng chọn view và khối thông báo ở 375
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-12-01
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-01
approved_hash: sha256:8c7fd9415706784eed9797ed
---
Owner answers, change SPEC-7 (R-05, AC-17), 2026-12-01 (owner: HoaNguyen)

Q1 (SPEC-7/R-05, AC-17; SPEC-5/R-22): Ở 375, khối thông báo đặt lại mật khẩu và hàng chọn view (Inbox, Sent...) cùng đòi nằm "ngay dưới thanh trên". Cái nào đứng trên?
A1: Hàng chọn view trên, thông báo dưới (Recommended). Theo SPEC-5/R-22, khớp mã hiện tại. Cần một change sửa SPEC-7/R-05 và AC-17 ("ở 375 nằm dưới hàng chọn view") rồi sửa e2e. Khi đọc thư, thông báo nằm dưới thanh thao tác 52px, nhất quán với thanh thao tác thay chỗ hàng chọn view.
