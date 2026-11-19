---
reviewer: claude
date: 2026-11-19
review_of: DSN-2
version: 0.7.0
reviewed_hash: sha256:5d9ac4919e83a7852d9ecdb0
---

# Review DSN-2 0.7.0

- Reviewer: subagent Claude mới, chỉ đọc thay đổi API-02 (0.6.0 → 0.7.0), SPEC-8 R-27, R-29, AC-137, AC-138 và PLAN-9/TK-42.
- Ngày: 2026-11-19
- Reviewer khác model: không chạy cho thay đổi nhỏ này.

## Phát hiện

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Cách giải quyết |
| --- | --- | --- | --- | --- |
| API-02 | 6 | Không có test chứng minh tệp cũ còn khi chỉ sửa tiêu đề | Sửa tiêu đề làm mất "Agenda.pdf" | Test 'SPEC-8/AC-137 chỉ sửa tiêu đề: tệp cũ còn nguyên' (SRC-106#L18) |
| API-02 | 2, 4 | Tệp có fileId null bị bỏ khi gửi lại danh sách | Tệp không có id mất sau khi sửa | Owner: hiện thành chip, giữ bằng `{url}` (SRC-106#L18); API-04 nhận `{url}` |
| API-02 | 3 | Tệp đã có trên sự kiện nhưng không thuộc Drive của alias làm mọi lần sửa lỗi 404 | Sửa luôn thất bại | Owner: tệp đã có không bị kiểm lại quyền sở hữu (SRC-106#L18); API-04 ghi rõ |
| API-02 | 5 | Khách có nhận fileId không | Lộ id tệp cho khách | Owner: fileId chỉ cho người tổ chức, chỉ tệp qua RZ-27 (SRC-106#L18) |

## Ba điểm hàng đầu

1. Tệp cũ còn khi chỉ sửa tiêu đề (đã thêm test).
2. Tệp không thuộc Drive của alias (đã chốt).
3. Tệp không có fileId (đã chốt).
