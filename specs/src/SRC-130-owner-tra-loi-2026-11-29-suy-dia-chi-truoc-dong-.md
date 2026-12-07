---
id: SRC-130
title: Owner trả lời 2026-11-29 suy địa chỉ trước đồng ý và thêm lỗi thiếu
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-29
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-07
approved_hash: sha256:bbf88848cca2e6e20a7ecaf7
---
Owner (HoaNguyen), chat ngày 2026-11-29, sau khi chốt cắt chuyển khóa ký (SRC-129).

Claude hỏi, kèm đề xuất:
(Q-G) Hộp đồng ý và lỗi còn thiếu (review DSN-4, F-18, F-20). RZ-02 kiểm đồng ý trước khi suy địa chỉ danh tính, nên alias không suy ra được địa chỉ vẫn thấy hộp đồng ý trước khi nhận lỗi. IDENTITY_MISSING (502) và lỗi Google chung chưa có trong API-06, bảng hộp thoại lỗi RZ-27, mockup và fixtures, trong khi SPEC-10/AC-48 đòi thông báo lỗi trong app. Đề xuất: (1) suy địa chỉ trước bước đồng ý, để lỗi IDENTITY_NOT_DERIVABLE hiện trước khi hỏi đồng ý; (2) thêm IDENTITY_MISSING và lỗi Google chung vào API-06, RZ-27 và fixtures, dùng hộp thoại lỗi hiện có; (3) lỗi 412 khi tạo danh tính vẫn báo người dùng như hạn mức, nhưng cảnh báo vận hành nêu nguyên nhân là cài đặt auto-licensing của OU.

Owner trả lời:
"Theo đề xuất"
