# Review SPEC-5 revision 5.0.0, Reviewer Claude và cách giải quyết

- Reviewer: subagent độc lập (Claude, chỉ đọc), theo skyline-guard:review. Báo cáo Codex ở `SPEC-5-5.0.0.md`, hai bảng không gộp.
- Ngày: 2026-12-07
- Artifact: specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md (5.0.0, major, risk high, revises 4.1.0)

## Bảng phát hiện và giải quyết

| # | Mục | Vấn đề | Giải quyết |
| --- | --- | --- | --- |
| 1 | R-17, R-01, AC-140, AC-167 | Khung đọc 168px ở 768 là số suy ra, mockup có min-width 1040 | Owner nâng ngưỡng ba cột lên 1040 (SRC-157 A12). Bỏ 168px. 768 đến 1039 là hai bước, ghi ở ASM-16 là đề xuất Claude chờ owner xác nhận |
| 2 | R-03, AC-131/142/166 | Mockup hai dòng, trái R-03 một dòng | Owner chọn một dòng (A11). Sửa mockup, AC-131 không đòi 20 ký tự, AC-142/166 theo tỷ lệ 40% bề rộng dòng |
| 3 | R-04, AC-133 | Huy hiệu xanh trái SRC-151#L33 | Owner chọn trung tính (A9). Bỏ ok-soft khỏi SRC-158, mockup, SPEC-5/6 |
| 4 | R-04, AC-20/134 | Chip tài khoản khác mockup, ☰ ở w375 | Sửa mockup: avatar primary chữ trắng, bỏ ☰ ở w375 |
| 5 | SRC-158#L39,L40 | Cite hex trỏ SRC-157#L24 không có hex | Còn mở: owner xác nhận bảng hex SRC-158 khi duyệt. SRC-156 đã ghim lại, audit design 0 lỗi |
| 6 | AC-13 với AC-48/65 | Sidebar active mâu thuẫn | Owner chọn accent-soft (A10). Bỏ ngoại lệ thẻ surface ở SPEC-5/6 |
| 7 | R-17, ASM-17 | Cite SRC-158#L42 sai | Đã sửa |
| 8 | R-15 với SPEC-7 AC-20 | 56px so với 52px | SPEC-7 AC-20 sửa 56px |
| 9 | R-04, SPEC-6 ASM-29(f) | 44px so với 56px | Sửa 56px, R-04 nêu SPEC-6 và SPEC-7 |
| 10 | R-22 | FAB cách thanh dưới 12px ở mockup | Sửa mockup 16px |
| 11 | ASM-13 | 11px cite sai | Cite lại, ghi là đề xuất Claude chờ owner xác nhận |
| 12 | AC-170 | Giảm bão hòa không có giá trị đo | `filter: saturate(0.6)`, nêu người gửi lấy tông, thêm hai người gửi cùng địa chỉ |
| 13 | AC-05/06/119 | Thiếu AC cho giá trị Tối | Thêm AC-171 và TK-44. Hình minh họa và bóng popup chưa có AC, còn mở |
| 14 | R-01 | Đường dẫn tệp mã trong SPEC | Đã bỏ |
| 15 | ASM-14 | Nói SRC-150/151/152 còn draft | Đã sửa, cả ba approved |
| 16 | R-15 với SRC-158#L77 | SVG nội tuyến so với lucide-react | R-15 dùng lucide-react |
| 17 | R-03 | Cite bỏ vạch trái 3px | Sửa cite sang SRC-149#L42 |

## Phát hiện Codex về luồng có sẵn, không sửa trong change này

X-11/R-19 làm mới sau Load more, R-15/SPEC-3/R-05 bộ thao tác, R-01/SPEC-3/R-17 thời điểm Undo. Không do đổi giao diện gây ra, cần change riêng.

## Còn mở cho owner

- ASM-16 (768 đến 1039) và nhãn 11px là đề xuất Claude.
- Mockup desktop không còn chip và nút icon mà R-03/R-15 mô tả.
