---
review_of: SPEC-5
version: 1.4.0
reviewed_hash: sha256:fcd5c0907d9b74efcf32a504
---

# Review SPEC-5 1.4.0 (R-18 Anh/Việt và chế độ tối, R-04, R-09, AC-61..79; SRC-76, SRC-77, SRC-78)

- Reviewer: subagent Claude mới, chỉ đọc (2026-11-07)
- Tệp đã đọc: SPEC-5 revision 1.4.0, SRC-76, SRC-77, SRC-78, SRC-62, apps/web/src (grep chuỗi tiếng Việt)

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Giải quyết |
|---|---|---|---|---|
| R-18 | 1 Unsupported | Nhiều mệnh đề là đề xuất của Claude, trích nhầm SRC-76 | — | Owner đồng ý cả gói (SRC-76#L34); trích đúng dòng |
| R-09, AC-45, AC-47 | 3 Contradiction | "Ba mục" trái với hai nhóm mới | — | Đã sửa |
| R-10, R-16, R-17, AC sáng | 3 Contradiction | Mặc định theo hệ thống làm AC hardcode màu sáng sai trên máy tối | Máy tối mở /inbox | Ghi rõ chế độ Sáng |
| AC | 8 Missing screen state | Thiếu storage bị chặn, hộp thoại mở, admin, đăng nhập tối, tab khác, máy đổi chế độ, lang | — | AC-68..79 |
| SRC-77 | 6 | Thiếu số nhiều, 4 chuỗi sót, vài bản dịch gượng | "1 items" | Đã sửa |
| SRC-78 | 3 | Accent sáng trên #f0f0f0 4.38; nút chính tối 2.4 với nền | — | Accent #b8380f; nút tối #ef5023 theo owner (SRC-76#L42) |

Còn mở: chữ trắng trên nút #ef5023 đạt 3.6 (dưới 4.5 cho chữ thường); SRC-78 ghi chữ nút đậm cỡ 14 trở lên. Chờ owner xác nhận.

## Ba điểm hàng đầu
1. Hành vi có nguồn owner: đã sửa.
2. AC trạng thái: đã thêm.
3. Tương phản nút chính tối: còn mở, owner quyết.

## Re-stamps

| Date | From | To | Note |
| --- | --- | --- | --- |
| 2026-11-07 | sha256:1627c87290dd5286bc1ab3b1 | sha256:fcd5c0907d9b74efcf32a504 | Chỉ đổi màu nút chính tối #ef5023→#cf4416 theo SRC-76#L46; tương phản do Claude tính lại (4.68) |
