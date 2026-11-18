---
id: SRC-97
title: Owner answers 2026-11-18: phát hiện review change SRC-94
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-18
from: owner
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-18
approved_hash: sha256:8b513bb443b48d272bfbac7f
---
Trả lời phát hiện review của SPEC-8 1.0.0, SPEC-5 2.0.0, DSN-2 0.3.0 (change SRC-94).

Q1. Sự kiện chưa đồng bộ vào lịch thì chưa biết alias là khách hay người tổ chức. Thẻ có hiện Yes/Maybe/No không?
A1. Xét theo lời mời: đọc ORGANIZER trong lời mời: alias là người tổ chức thì ẩn nút, còn lại hiện; bấm thì đồng bộ rồi trả lời.

Q2. Sự kiện đã bị người tổ chức hủy: thẻ lời mời hiện thế nào?
A2. Nhãn "Đã hủy", ẩn nút: thẻ giữ thông tin, thêm nhãn "Sự kiện đã bị hủy"; không có Yes/Maybe/No, Meet hay chip.

Q3. (1) ngưỡng chuyển thẻ sang một cột; (2) khu "Đính kèm" khi thư không có đính kèm thật; (3) bấm lại đúng câu trả lời đang chọn; (4) thứ tự nút.
A3. Theo đề xuất: (1) dưới 640px một cột; (2) ẩn khu Đính kèm khi rỗng như R-14 vốn làm; (3) bấm lại câu đang chọn không gọi gì, nút khóa trong lúc gửi nên bấm hai lần chỉ gửi một thư; (4) Yes, No, Maybe như Gmail. Sau khi trả lời có đồng bộ thì thẻ tải lại để hiện chip ngay.
