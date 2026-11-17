---
review_of: SPEC-5
version: 1.5.0
reviewed_hash: sha256:6ac559b430c10ac2c8b8146e
---

# Review SPEC-5 1.5.0 (nút làm mới danh sách thư, SRC-86)

- Reviewer: subagent Claude mới (không có lịch sử hội thoại), chỉ đọc
- Ngày: 2026-11-17
- Tệp đã đọc: specs/spec/SPEC-5-giao-dien-hop-thu-mail.rev.md (kèm `skyline diff SPEC-5`), specs/src/SRC-86-owner-yeu-cau-2026-11-17-nut-lam-moi-danh-sach-t.md, specs/spec/SPEC-3-mail.md (R-17)
- Phát hiện: 16; số phát hiện làm artifact đổi: 15

| Mục | Loại | Phát hiện | Tình huống bác bỏ | Cách giải quyết |
| --- | --- | --- | --- | --- |
| R-19 / AC-83 | 3 Contradiction | Thay trang đầu nhưng giữ con trỏ Load more cũ thì mất hội thoại ở chỗ nối (inference về phân trang con trỏ) | 25 dòng, 1 thư mới: hội thoại 20 cũ biến mất, ra 25 chứ không 26 | R-19 đổi: khi đã Load more, làm mới tải lại đủ số dòng đang hiện; AC-83 thêm khẳng định hội thoại 20 và 21 cũ còn; ghi vào ASM-04 |
| R-02 / AC-05 | 3 Contradiction | Màn rỗng "không có nút" nhưng R-19 đặt nút "Làm mới" ở S-03 | AC-05 fail | R-02 và AC-05 cho phép nút "Làm mới" |
| R-02 / S-06 / AC-91 | 3 Contradiction | Bảng quyết định R-02 không có tổ hợp dữ liệu cũ kèm lỗi làm mới | Rỗng và lỗi cùng lúc | Bảng R-02 thêm điều kiện "lần làm mới bấm tay gần nhất lỗi" và hai dòng |
| X-24 / AC-94 | 3 / 4 | Bấm làm mới ở S-05 mà lỗi thì không có thông báo | Người dùng tưởng đã cập nhật | Tách X-24 (timer, giữ S-05) và X-25 (button, sang S-06); AC-94 thêm ca lỗi khi bấm |
| S-06 | 5 / 8 | Không rõ Load more còn hay ẩn ở S-06 | 20 dòng, làm mới lỗi | R-19: Load more và banner tải thêm ẩn ở S-06 cho tới khi làm mới xong |
| R-19 hủy khi tìm | 1 Unsupported | Hủy kết quả đến muộn khi tìm không có nguồn và không có AC | Kết quả Inbox đè kết quả tìm | Đưa vào ASM-04; thêm AC-98 |
| R-19 đồng thời | 2 Missing path | Tự làm mới và bấm tay chồng nhau, tab hiện lại lúc đang chờ | Hai lần gọi, lỗi hiện hay im | R-19: mỗi lúc một lần, khóa nút cả khi tự làm mới, tab hiện lại không gọi thêm; ASM-04; AC-97 |
| R-19 "lần tải gần nhất" | 5 Ambiguity | Load more có đếm lại 5 phút không | Load more phút 4 | Load more không đếm lại; AC-96 |
| R-19 "trang đang mở" | 5 Ambiguity | Đồng hồ chạy khi đang mở hội thoại không | Mở hội thoại 10 phút rồi quay về | Đồng hồ chỉ chạy khi danh sách đang hiện; ASM-04 |
| ASM-04 đếm lại | 6 Weak AC | Không AC nào thử đếm lại sau khi bấm | Bản cài không đếm lại vẫn qua | AC-95 |
| Nhãn Thử lại | 5 Ambiguity | AC mới ghi "Thử lại", AC cũ ghi "Try again" | Test dò chữ fail | AC mới dùng "Try again" như banner hiện có |
| ASM-04 / 375 / English | 8 Missing screen state | Không AC cho "Refresh" và vị trí ở 375 | Nút bị đẩy khuất | AC-99 |
| Kết quả tìm | 4 Hidden decision | Không có nút ở kết quả tìm là đề xuất của Claude | Không làm mới được kết quả tìm | Giữ; R-19 ghi rõ là theo ASM-04 để owner xác nhận khi duyệt |
| Undo trong lúc làm mới | 2 Missing path (inference) | Undo đúng lúc kết quả về | Trùng hay mất dòng | Không đổi: R-19 lọc dòng đang chờ Undo khi hiển thị; test của TK-26 kiểm |
| source / con trỏ | 7 Layer leak | `source`, "con trỏ cũ" là chi tiết cài đặt | — | Guard đổi thành trigger = button/timer, bỏ "con trỏ" khỏi R-19 |
| F-01 bước 7 | 6 Weak AC | Không AC nào gắn F-01 cho bước 7 | Truy vết không thấy | AC-80, AC-85, AC-86 gắn F-01 |

## Ba điểm hàng đầu

1. Làm mới khi đã Load more mất hội thoại ở chỗ nối: đã đổi thành tải lại đủ số dòng đang hiện (ASM-04, owner xác nhận).
2. Nút "Làm mới" ở màn rỗng và dữ liệu cũ kèm banner trái R-02: đã sửa R-02, bảng quyết định và AC-05 trong cùng change.
3. Đường lỗi và đồng thời: đã thêm X-25, quy tắc một lần làm mới, AC-95 đến AC-99.
