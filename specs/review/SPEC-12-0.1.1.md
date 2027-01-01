---
review_of: SPEC-12
version: 0.1.1
reviewed_hash: sha256:9dfe53f588f38c329f6cd4ae
---

# Review SPEC-12 0.1.1

- Reviewer: Claude (subagent độc lập, không có lịch sử hội thoại), chỉ đọc
- Ngày: 2026-12-09
- ChatGPT/Codex: **không chạy được** (lỗi lượt review: "usage limit", thử lại từ 2026-12-10 17:25; đầu ra thô ở `~/.skyline-guard/reports/mailalias/2026-12-09-codex-SPEC-12-0.1.1.raw.log`). Không phải "không thấy vấn đề".
- Tệp đã đọc: SPEC-12, BRIEF-1@1.1.0, SRC-1#L247, SRC-157, SRC-158, SRC-162, SRC-163, spec-logic.md, SPEC-1, SPEC-4, SPEC-5, SPEC-7 (các mục SPEC-12 nêu), grep SPEC-3, SPEC-8, SPEC-9, SPEC-11 (không chồng lấn)
- Chưa kiểm: không chạy trên thiết bị thật

## Reviewer Claude

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Cách giải quyết |
| --- | --- | --- | --- | --- |
| R-04, AC-11, ASM-08 | 3 Contradiction | /change-password có thanh trên của shell (SPEC-7/AC-06, SPEC-5/R-17); SPEC-7/AC-01 chỉ nói /login. AC-11 đòi #fbf7f2 ở /change-password | Thanh trạng thái #fbf7f2 trên thanh app #ffffff | **Đã sửa**: chỉ /login dùng màu page; /change-password theo #ffffff / #232019. Đã kiểm SPEC-7:109, :114 |
| R-04, AC-12 | 1 Unsupported | Giá trị Tối #191614 không có trong câu trả lời owner | Máy Tối, /login | **Đã sửa**: trích SRC-158#L81 (page Tối) |
| ASM-08 (chớp màu) | 1 Unsupported | Câu hỏi chớp màu (SRC-163#L18) chưa được trả lời; SRC-163#L25 không trả lời ASM-08 | Mở nguội trên máy Tối | **Đã giải quyết**: owner chấp nhận chớp màu (SRC-163#L28), ghi vào ASM-08 |
| F-01 bước 5 | 1 Unsupported | Trích SPEC-5/AC-44 (bấm logo) cho việc mở "/"; bỏ ca SPEC-1/R-14 | Phiên mật khẩu tạm mở "/" | **Đã sửa**: bỏ trích sai, nêu rõ SPEC này không thêm rule về đích |
| ASM-01, 02, 04, 07 | 5 Ambiguity | Cột Validate by còn "owner xác nhận khi duyệt" dù SRC-163#L25 đã chấp nhận | Không rõ đã chốt hay còn mở | **Đã sửa** cột Validate by của ASM-01, 02, 04 (ASM-07 giữ vì gồm lựa chọn tên tệp, xem dưới) |
| F-01 offline/lỗi mạng | 8 Missing screen state | Không nói mở app từ biểu tượng khi offline | Trang lỗi trình duyệt toàn màn hình | **Đã giải quyết**: owner chấp nhận trang lỗi trình duyệt ở bậc 1 (SRC-163#L31); ASM-10 và Out of scope |
| N-01, F-01 bước 3-4 | 8 / 6 Weak AC | Kết quả nhìn thấy chỉ có "kiểm tay"; số "0 lỗi, 2 trình duyệt" không có nguồn; phạm vi Chrome iPhone không rõ | Chrome Android không hiện nút cài vì lỗi manifest | **Đã giải quyết**: N-01 là cổng kiểm tay sau spike, Chrome iPhone ngoài phạm vi (SRC-163#L34); ASM-11. Bản trình duyệt và checklist tay do SRC spike ghi |
| F-01 bước 4, R-04 | 1 Unsupported (inference) | Standalone và thanh trạng thái iOS chưa được chứng minh | iOS bỏ qua theme-color | Chờ spike ASM-09 (chưa có SRC spike); nếu trái thì sửa SPEC trước khi duyệt |
| R-04 (độ phủ AC) | 2 Missing path | Thiếu AC: /login với lựa chọn lưu Sáng + máy Tối; đăng xuất SPA /inbox về /login; đồng bộ tab; localStorage bị chặn; màn khác /inbox | Thẻ meta chỉ đặt lúc tải trang | **Còn mở** — cần owner quyết thêm AC hay thu hẹp R-04 |
| R-02, T-03, T-04, AC-03, AC-04 | 6 Weak AC | AC chỉ đo kiểu, kích thước; không đo tỉ lệ logo; "cùng ảnh" mơ hồ khi có 3 ảnh | PNG 180×180 trắng vẫn qua | **Còn mở** — cần owner quyết tỉ lệ logo, nguồn ảnh apple-touch-icon |
| AC-01, ASM-08 | 6 Weak AC | Không AC cho "đúng một thẻ theme-color" và giá trị tĩnh | Hai thẻ theme-color, AC đọc thẻ đầu | **Còn mở** |
| R-01..R-03, DF-02, DF-08 | 4 Hidden decision | Đường dẫn, tên tệp, short_name, purpose any, 80% đã ghi ASM-07 nhưng AC khóa cứng | /app.webmanifest hợp lệ mà AC đỏ | **Còn mở** — hợp đồng cố định hay để PLAN/DSN chọn |
| P-01, R-06 | 5 Ambiguity | Danh sách công khai của SPEC-1/R-06, AC-112 không nêu manifest/icon; chưa có ca phiên hết hạn | AC-112 thấy manifest ngoài danh sách | **Còn mở** |
| Frontmatter, §1 | 5 Ambiguity | BRIEF-1@1.1.0 không có capability PWA; SPEC-12 chưa có trong domain nen-tang | Rà soát theo domain không thấy | **Còn mở** — chủ dự án thêm SPEC-12 vào domain (SRC-162#L24); BRIEF có cần revision? |
| AC-01, AC-10 | 7 Layer leak (nhẹ) | Nêu `caches.keys()`, `<head>` trong AC | Cách đo khác bị coi là không tuân | **Còn mở** (nhẹ) |

## Ba điểm hàng đầu

1. R-04 / AC-11 / ASM-08 mâu thuẫn SPEC-5/SPEC-7 về /change-password: **đã sửa**.
2. F-01 bước 4 và R-04 phát biểu như sự thật điều chưa chứng minh (standalone, thanh trạng thái iOS): chờ spike ASM-09; N-01 chưa có quy trình nghiệm thu.
3. F-01 bước 5 trích sai SPEC-5/AC-44 (**đã sửa**) và R-04 thiếu AC cho các ca lựa chọn đã lưu, đăng xuất SPA, đồng bộ tab (**còn mở**).

## Bị loại

Codex: 0 phát hiện (lượt lỗi, không phải kết quả).
