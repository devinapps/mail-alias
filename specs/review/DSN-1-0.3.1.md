---
review_of: DSN-1
version: 0.3.1
reviewed_hash: sha256:90156cf43a5c6b0ae9fb3a05
---

# Review DSN-1 0.3.1 (patch DM-48: bỏ unique index một phần, dựa vào khóa địa chỉ RZ-25/RZ-39)

- Reviewer: subagent Claude mới, chỉ đọc, không có lịch sử hội thoại
- Ngày: 2026-11-07
- Tệp đã đọc: DSN-1 revision 0.3.1 (diff với 0.3.0), SPEC-2 (R-04, R-18, AC-157, AC-158), SRC-63, migration 0045_conversion.sql, convert-to-alias.service.ts, address-lock.ts, db/transaction.ts, test/provisioning/convert-to-alias.test.ts

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Giải quyết |
|---|---|---|---|---|
| DM-48 | 1 Unsupported | Bản nháp đầu trích AC-157 cho "lần sau khi job trước kết thúc vẫn được"; AC-157 chỉ kiểm hậu tố -2 | Chuyển đổi lần hai khi alias còn: 409 ACCOUNT_ADDRESS_EXISTS | Đã sửa: bỏ câu và trích AC-157 |
| API-50 | 3 Contradiction | RZ-39 nói lần hai 409 nhưng cột lỗi API-50 không có | Hai POST cùng địa chỉ | Đã sửa: thêm 409 SPEC-2/R-04 (cùng địa chỉ đang chuyển đổi); test `DSN-1/RZ-39 ...` thử |
| DM-48 / RZ-25 | 2 Missing path (inference) | Toàn vẹn chỉ dựa khóa tư vấn; đường ghi mới (TK-46) phải qua AddressLock; pgbouncer chế độ transaction làm khóa phiên mất hiệu lực | Hai job không qua khóa | Mở: ghi cho TK-46; staging nối thẳng PostgreSQL |
| DM-48 | 2 Missing path (inference) | Job chết giữa chừng để lại admin_job `running` mồ côi | Kill process sau đổi tên | Mở: thuộc PLAN-5 vận hành |
| DM-48 | 4 Hidden decision (inference) | Index `lower(employee_address)` chưa có truy vấn dùng | — | Giữ: migration đã checksum, không sửa |
| 0045 | 3 (nhẹ) | Chú thích migration nhắc DM-48 cũ | — | Giữ: tệp migration đã checksum, không sửa |

## Ba điểm hàng đầu
1. Trích AC-157 sai chỗ: đã bỏ.
2. Thiếu 409 ở API-50: đã thêm.
3. Toàn vẹn chỉ dựa khóa tư vấn và job mồ côi: mở, ghi cho TK-46 và PLAN-5.
