---
review_of: SPEC-5
version: 1.2.0
reviewed_hash: sha256:e623fe2d35b6f728990dab2f
---

# Review SPEC-5 1.2.0 (bố cục ba cột: T-02, T-06, R-01, R-09, R-12, R-17, F-01, AC-01..03, AC-19, AC-20, AC-48..58; SRC-72)

- Reviewer: subagent Claude mới, chỉ đọc (2026-11-07)
- Tệp đã đọc: SPEC-5 revision 1.2.0, SRC-72, SRC-62, SRC-60, SRC-61, SPEC-7, SPEC-8, SPEC-9, apps/web/src/calendar

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Giải quyết |
|---|---|---|---|---|
| R-09 / R-17 / R-12 | 3 Contradiction | Thanh phiên và thanh trên là hai thứ; ô tìm ở 375 chưa rõ | Tên 80 ký tự ở 375 cuộn ngang | Gộp một thanh trên; ô tìm 375 ở hàng thứ hai; AC-56 |
| R-17 phạm vi | 2 Missing path | Soạn thư, hội thoại, trang tài khoản, đổi mật khẩu bắt buộc | Phiên mật khẩu tạm thấy ba icon app | Owner chọn (SRC-72#L41); AC-57, AC-58 |
| SRC-62 nav | 3 Contradiction | Hai dòng nav của SRC-62 trái với ba cột | ui-review nêu lệch | Owner chọn kiểu (SRC-72#L45); R-17 ghi thay SRC-62 L58, L65 |
| R-17 Lịch, Drive | 1 Unsupported | "các mục sẵn có của Lịch" không có; thanh dung lượng Drive | Cột 2 Lịch trống | Lịch chỉ "Tạo sự kiện"; dung lượng cuối cột 2 |
| AC ngăn kéo | 8 Missing screen state | Thiếu Escape, lớp phủ, focus, aria-expanded, giữ thu gọn | — | AC-54, AC-55 |
| AC-03, F-01 | 6 Weak AC | Còn chữ sidebar, thanh dưới | — | Đã sửa |

## Ba điểm hàng đầu
1. Một thanh trên: đã sửa.
2. Phạm vi và kiểu dáng: owner đã chọn (SRC-72).
3. Trạng thái ngăn kéo và thu gọn: đã thêm AC.
