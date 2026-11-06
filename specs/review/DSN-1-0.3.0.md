---
review_of: DSN-1
version: 0.3.0
reviewed_hash: sha256:303a12dccd2e29de06c096c3
---

# Review DSN-1 0.3.0 (RZ-39, API-49..51, DM-48 theo SPEC-2/R-18 mới, SRC-63)

- Reviewer: subagent Claude mới, chỉ đọc, không có lịch sử hội thoại
- Ngày: 2026-11-06
- Tệp đã đọc: DSN-1 revision 0.3.0 (diff với 0.2.0), SPEC-2 revision 0.3.0, SRC-63

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Giải quyết |
|---|---|---|---|---|
| RZ-39 / DM-48 | 3 Contradiction | Không bước nào ghi `hub_holds` | API-51 luôn 409 | Đã sửa: ghi `hub_holds = true` sau probe RZ-28 |
| RZ-39 | 7 Layer leak / 4 Hidden decision | CopyPort và cách đo "không còn phần chưa chép" chưa định nghĩa | Không test được | Mở: cổng chép thật thuộc PLAN-4; TK-45 dùng cổng `COPY_PORT` có sẵn (TK-39) với trường `uncopied` |
| RZ-39 | 2 Missing path | Không chép bù sau khi hub giữ địa chỉ | Thư trong khoảng chờ mất | Đã sửa theo SRC-63#L33 |
| RZ-39 | 2 Missing path | Vòng chép không giới hạn; trùng tên; không có trạng thái lỗi | Job lặp vô hạn | Đã sửa: 5 lượt hoặc 60 phút, `admin_job_item.state = error`, hậu tố -2 |
| RZ-39 / RZ-25 | 2 Missing path | Không khóa địa chỉ, không unique | Hai API-50 cùng lúc | Đã sửa: giữ khóa suốt job, unique index một phần trên `employee_address` |
| API-51 | 2 Missing path | Thiếu 404, xóa lần hai, ghi deleted_at và audit | Gọi hai lần | Đã sửa: 404, lần hai 200 không gọi Google, ghi deleted_at và audit |
| API-49/50 | 2 Missing path (inference) | Không có endpoint chuyển ngược | AC-86 không có điểm vào | Mở: chiều ngược thuộc TK-46 |
| DM-48 | 5 Ambiguity | Thiếu khóa chính và ON DELETE | Xóa alias để lại dòng mồ côi | Đã sửa: `job_id` PRIMARY KEY, `account_id` ON DELETE SET NULL |
| RZ-39 | 5 Ambiguity | Thử lại sau nửa đêm đổi ngày | Tên khác tên đã ghi | Đã sửa: tên chốt một lần, thử lại dùng tên đã ghi |

## Ba điểm hàng đầu
1. `hub_holds` không được ghi: đã sửa.
2. Cổng chép chưa định nghĩa: mở, PLAN-4.
3. Khóa và unique cho chuyển đổi đồng thời: đã sửa.
