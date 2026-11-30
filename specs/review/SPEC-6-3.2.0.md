---
review_of: SPEC-6
version: 3.2.0
reviewed_hash: sha256:f7be20dd0afb55dee537dcb2
---

# Review SPEC-6 3.2.0

- Reviewer: Claude (subagent mới, không lịch sử hội thoại)
- Ngày: 2026-11-30
- Phạm vi: các mục đã đổi so với 3.1.0: R-27, UI-24, UI-65..UI-67, AC-130, AC-131 ("Xóa hẳn hub", SRC-85) và R-28, AC-132..AC-134 (bề rộng và thẻ, SRC-137, SRC-138)

## Tệp đã đọc

- specs/spec/SPEC-6-giao-dien-quan-tri.rev.md và bản 3.1.0
- specs/spec/SPEC-2-quan-ly-alias-hub-va-cap-phat-tren-google.rev.md (0.8.0, draft)
- specs/src/SRC-85, SRC-137, SRC-138, SRC-78
- reference/spec-logic.md

ChatGPT không chạy cho lượt này; chỉ reviewer Claude.

## Phát hiện

| Mục | Vị trí | Loại | Phát hiện | Cách giải quyết |
| --- | --- | --- | --- | --- |
| R-28 | SPEC-6 rev:213 | 5 | "Nút chính" chỉ nêu bằng ví dụ | Đã sửa: nút chính chỉ là "Tạo alias", "Tạo admin", "Kiểm delegation"; trang khác không đổi chỗ nút |
| R-28 | SPEC-6 rev:213 | 5 | "Popup cùng khung" mơ hồ | Đã sửa: popup giữ bề rộng hiện có, dùng cùng token thẻ |
| R-28 | SPEC-6 rev:213 | 2 | Bề rộng 375 chưa nêu | Đã sửa: ở 375 nút chính xuống dòng dưới tiêu đề, không cuộn ngang (R-06) |
| R-28/AC-132..134 | SPEC-6 rev:490 | 6 | Thiếu Chuyển nhân viên, trạng thái tải/lỗi, 375; AC-134 nêu câu rỗng ở trang không có | Đã sửa R-28 (tải, lỗi trong thẻ, liệt kê mọi trang) và AC-134 (thêm Chuyển nhân viên, Đối soát, 375; câu rỗng chỉ ở trang có) |
| R-28 nguồn | SPEC-6 rev:213 | 1 | 480px và câu rỗng canh giữa chỉ ở mockup SRC-138 | Giữ: owner duyệt mockup SRC-138 với "đồng ý hết các đề xuất" (SRC-137#L34); owner xác nhận khi approve SRC-138 |
| Change log | SPEC-6 rev:635 | 5 | Dòng 3.2.0 chưa nhắc R-28 | Ghi ở revision_reason (dòng 17); dòng change log do lệnh approve viết |
| R-27/UI-67 | SPEC-6 rev:212 | 7 | Mã HUB_NOT_DISABLED, HUB_BUSY không có ở SPEC-2 R-24 | Còn mở: thuộc change SRC-85, chưa sửa ở lượt này |
| R-27/UI-66 | SPEC-6 rev:212 | 3 | UI-66 không hiện số tài khoản còn lại mà SPEC-2 R-24 trả | Còn mở: thuộc change SRC-85 |
| R-27 | SPEC-2 rev:4 | 4 | Dựa trên SPEC-2 0.8.0 còn draft | Còn mở: duyệt SPEC-2 0.8.0 trước hay cùng SPEC-6 |
| P lưới | SPEC-6 rev:257 | 2 | Thiếu hàng "Xóa hẳn hub" (SPEC-2 có P-15) | Còn mở: thuộc change SRC-85 |
| R-27 | SPEC-6 rev:212 | 6/8 | Bấm kép, chữ EN, hộp thoại đóng khi bị từ chối, dòng lỗi mất khi nào | Còn mở: thuộc change SRC-85 |
| R-27/UI-65 | SPEC-6 rev:212 | 1 | Trích SRC-85#L15 thay vì L22 và SPEC-2/R-24 | Còn mở: thuộc change SRC-85 |

## Ba điểm hàng đầu

1. Mã lỗi xóa hẳn hub chỉ có ở SPEC-6, SPEC-2 R-24 chưa đặt tên (còn mở, change SRC-85).
2. UI-66 thiếu số tài khoản còn lại; lưới quyền thiếu "Xóa hẳn hub" (còn mở, change SRC-85).
3. R-28 mơ hồ về nút chính, popup, 375 (đã sửa).
