---
reviewer: claude
date: 2026-11-18
review_of: SPEC-8
version: 2.1.0
reviewed_hash: sha256:0b2b8fd5bf3343da7266955e
---

# Review SPEC-8 2.1.0

- Reviewer: subagent Claude mới, chỉ đọc R-28, AC-124..AC-127, DSN-2/RZ-28, SRC-100 và SRC-78.
- Ngày: 2026-11-18
- Reviewer khác model: Codex chạy lỗi (codex exit 1, 0 phát hiện; đầu ra thô ở ~/.skyline-guard/reports/mailalias/2026-11-18-codex-SPEC-8-2.1.0.md). Đây là lỗi lượt review, không phải "không thấy vấn đề".

## Tệp đã đọc

- specs/spec/SPEC-8-lich-calendar-meet.rev.md
- specs/design/DSN-2-kien-truc-lich-calendar-meet.rev.md
- specs/src/SRC-100-owner-yeu-cau-2026-11-18-bo-cuc-popup-chi-tiet-s.md
- specs/src/SRC-78-design-system-mail-alias-1-3-che-do-toi.md

## Phát hiện

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Cách giải quyết |
| --- | --- | --- | --- | --- |
| R-28 | 1 | "Dòng không có dữ liệu thì không hiện" không có nguồn | Owner muốn hiện "—" | Owner: ẩn (SRC-101#L18) |
| R-28, AC-124 | 1, 6 | Công thức đếm khách lấy từ mô tả ảnh, No/Maybe chưa định nghĩa | 3 khách Yes, No, Maybe | Owner: "N khách · a Yes · b No · c Maybe · d đang chờ", bỏ số 0, cập nhật ngay (SRC-101#L18); AC-128 |
| R-28 | 2 | Meet không có số quay số và PIN | Dòng quay số rỗng | AC-129 |
| R-28 | 4 | Người tổ chức có trong danh sách khách | Thấy "Tham gia?" | Owner: người tổ chức không thấy (SRC-101#L18) |
| AC-126 | 6 | Chỉ thử một hộp thoại, "tối hơn" không đo được | Hộp thoại khác dùng nền cũ | Owner: mọi hộp thoại, lớp phủ rgb(0 0 0 / 60%) (SRC-101#L18); AC-126 thử chi tiết và xác nhận hủy |
| AC-127 | 2 | Số đếm sau khi trả lời | Vẫn "1 đang chờ" | AC-128 |
| RZ-28 | 4 | Màu chế độ sáng không có nguồn | Hộp thoại sáng đổi màu | Owner: chế độ sáng giữ màu hiện tại (SRC-101#L18); viền chỉ ở chế độ tối |
| R-27 × R-28 | 3 | R-27 (đã duyệt) nói "mục Đính kèm (N)" với thẻ "Mở", R-28 nói chip | Hai luật trái nhau | Phát hiện khi viết mã; R-27 sửa sang chip theo SRC-100#L22; AC-97, AC-98, AC-102 sửa |

## Ba điểm hàng đầu

1. Công thức đếm khách (đã chốt).
2. Phạm vi hộp thoại ở chế độ tối (đã chốt).
3. Mâu thuẫn R-27 và R-28 (đã sửa).
