---
reviewer: claude
date: 2026-11-20
review_of: SPEC-8
version: 2.3.0
reviewed_hash: sha256:96b0f439fe4e10627082533c
---

# Review SPEC-8 2.3.0

- Reviewer: subagent Claude mới, chỉ đọc thay đổi RZ-29, SPEC-8 R-29, AC-146..151 và PLAN-9/TK-43 (cùng lượt review với DSN-2 0.8.0).
- Ngày: 2026-11-20
- Reviewer khác model: không chạy cho thay đổi nhỏ này.

## Phát hiện

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Cách giải quyết |
| --- | --- | --- | --- | --- |
| R-29 | 1 | Nhãn "Tệp đính kèm:", dạng `<tên>: <link>`, thứ tự sau Meet không có trong nguồn; R-29 chưa trích dòng đồng ý | Owner không đồng ý định dạng | R-29 trích SRC-107#L19, SRC-107#L20; định dạng là lựa chọn thiết kế, owner xác nhận khi duyệt |
| R-29 | 2 | Thư hủy và thư gửi lại đi qua `outgoingEvent`, không rõ có khối hay không | Thư hủy có khối; gửi lại mất khối | R-29 nêu rõ: CANCEL không có khối, thư gửi lại có; AC-149 |
| R-29 | 2 | Mô tả rỗng, Meet cùng lúc không rõ thứ tự | Khối đứng một mình; Meet hai lần | R-29 nêu dòng trống và thứ tự; AC-150 |
| R-29 | 4 | Tên tệp có xuống dòng giả được dòng thứ hai; tên rỗng ra "undefined" | Tên "a\nb: https://x" | Gộp xuống dòng, tên rỗng chỉ ghi link; AC-151 |
| R-29 | 2 | Dấu phẩy, chấm phẩy, tên dài qua escape và gập dòng của iCalendar | Tên dài hơn 75 byte | AC-151 đọc lại DESCRIPTION |
| R-29 | 2 | Tệp cũ có link ngoài Drive bị liệt kê | Sự kiện nhập từ nơi khác có link http | Lọc host như R-27; AC-151 |
| AC-147 | 6 | Gộp hai thư và ca không tệp vào một dòng | Chỉ kiểm thư của khách cũ | Tách: AC-147 hai thư, AC-148 không tệp |
| AC-146 | 6 | Không kiểm sửa mô tả không làm khối lọt vào Google | Mô tả lưu chứa khối | AC-151 kiểm mô tả sự kiện sau khi sửa |

## Ba điểm hàng đầu

1. Thư hủy và thư gửi lại (AC-149).
2. Mô tả rỗng và thứ tự với Meet (AC-150).
3. Tên tệp xuống dòng, rỗng, link ngoài Drive (AC-151).
