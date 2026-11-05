---
review_of: SPEC-6
version: 1.1.0
reviewed_hash: sha256:6f7db8eae2c9579c8ee6ac34
---

# Review SPEC-6 1.1.0 (revision minor: form tạo alias dạng popup)

- Reviewer: subagent Claude mới, chỉ đọc (không có lịch sử hội thoại)
- Ngày: 2026-11-05
- Tệp đã đọc: specs/spec/SPEC-6-giao-dien-quan-tri.rev.md, specs/spec/SPEC-6-giao-dien-quan-tri.md (diff 1.0.0 → 1.1.0), specs/src/SRC-34, SRC-31, SRC-30, SRC-25; reference/spec-logic.md
- Trọng tâm: T-04, R-04, F-02, AC-12, AC-42

## Phát hiện

| Mục | path:line | Loại | Phát hiện | Tình huống bác bỏ | Cách giải quyết |
|---|---|---|---|---|---|
| T-04, R-04, F-02, AC-42 | specs/src/SRC-34-yeu-cau-form-tao-alias-dang-popup.md:5 | 1 Unsupported | SRC-34 còn draft | Duyệt spec trên nguồn chưa duyệt | Không đổi artifact: SRC-34 được duyệt cùng SPEC-6 bằng `approve --with-sources` |
| R-04 / F-02 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:139 | 4 Hidden decision | "Hủy thì popup đóng" không có trong SRC-34#L17; bấm ra lớp phủ, Esc chưa nêu | Bấm ra lớp phủ: đóng hay không, mất nội dung không | Chờ owner (câu 1) |
| R-04 / AC-13 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:171 | 2 Missing path | Tạo lỗi thì popup còn mở chưa được nêu | Mã đóng popup khi lỗi vẫn qua AC-13 | Chờ owner (câu 2) |
| R-04 / AC-42 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:96, :200 | 8 Missing screen state | Sau khi tạo xong: danh sách tải lại ở trang và bộ lọc nào, có thông báo không | Đang ở trang 2 hay đang lọc thì AC-42 không kiểm được | Chờ owner (câu 3) |
| AC-42 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:200 | 6 Weak AC | Gộp hai hành động; "mật khẩu hợp lệ" không cụ thể; không kiểm chiều cao ở 375 | Popup cao hơn khung nhìn, nút không bấm được mà AC vẫn đạt | Sẽ tách AC và nêu giá trị cụ thể sau khi owner trả lời |
| R-04 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:96 | 2 Missing path | Không khóa nút "Tạo alias" khi đang gửi (Hub R-10 có) | Bấm đúp tạo hai lời gọi | Chờ owner (câu 4) |
| F-02 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:139 | 5 Ambiguity | Mở lại popup thì form trống hay giữ nội dung cũ (mật khẩu) | Mở lại sau Hủy còn mật khẩu cũ | Chờ owner (câu 5) |
| T-04 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:35 | 1 Unsupported | SRC-30#L16 không nói về lớp phủ (có từ 0.1.0) | Không áp dụng | Ngoài phạm vi change này; ghi nhận |
| AC-12 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:170 | 6 Weak AC | AC-12 không thử phần đóng popup của F-02 (AC-42 thử) | Không áp dụng | Chấp nhận |

## Ba điểm hàng đầu

1. SRC-34 còn draft: duyệt cùng bộ.
2. Tạo lỗi khi popup đang mở chưa có rule hay AC.
3. Sau khi tạo xong người dùng thấy gì: trang, bộ lọc, thông báo, khóa gửi hai lần.

## Cách giải quyết lượt 1 (sau khi owner trả lời, SRC-35#L25)

Câu 1–5 được owner đồng ý ("Đồng ý cả 5"): R-04 và F-02 nêu rõ cách đóng, lỗi, sau khi tạo xong, khóa nút, mở lại; AC-42 tách thành AC-42..AC-47 với giá trị cụ thể.

## Lượt 2: reviewer Claude mới kiểm lại các mục đã đổi (T-04, R-04, F-02, AC-12, AC-42..AC-47)

| Mục | path:line | Loại | Phát hiện | Cách giải quyết |
|---|---|---|---|---|
| R-04 | specs/src/SRC-35-owner-tra-loi-2026-11-05-ve-popup-tao-alias.md:5 | 1 Unsupported | SRC-35 còn draft | Duyệt cùng bộ bằng `--with-sources` |
| R-04, AC-47 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:96 | 1 Unsupported | "Cuộn được bên trong" (SRC-35#L22) nằm ngoài "cả 5" | Đã bỏ; R-04 và AC-47 chỉ đòi không vượt khung nhìn và nút bấm được ở 375, theo SRC-25#L19 và R-06 |
| AC-46 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:204 | 5 Ambiguity | "Hub ở lựa chọn mặc định" không định nghĩa; chỉ thử sau Hủy | Đã bỏ câu về Hub; thêm hai trường hợp: sau lỗi rồi Hủy, và sau khi tạo xong; kiểm không còn dòng lỗi |
| AC-45, R-04 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:203 | 6 Weak AC | "Chữ đang gửi" không cụ thể | Đã nêu "Đang tạo…", chữ đã có của nút (R-07) |
| R-04 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:96 | 2 Missing path | Bấm Hủy khi API đang chờ | Mở: chưa có nguồn; giữ hành vi hiện có, hỏi owner ở revision sau nếu cần |
| R-04, AC-44 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:202 | 2 Missing path | Lỗi mạng hay 5xx trong popup chưa có AC | Mở: chữ lỗi chung đã có (R-07); thêm AC ở revision sau nếu owner muốn |
| AC-13/AC-44 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:171 | 6 Weak AC | AC-13 trùng một phần AC-44 | Chấp nhận: AC-44 thử phần popup còn mở |
| AC-42 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:200 | 2 Missing path | Alias mới không khớp bộ lọc thì không thấy, không thông báo | Đúng theo SRC-35#L19 ("không có thông báo thêm"); chấp nhận |
| AC-47 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:205 | 4 Hidden decision (nhẹ) | Chiều cao 640 là giá trị test | Chấp nhận |
| R-04 | specs/spec/SPEC-6-giao-dien-quan-tri.rev.md:96 | 3 Contradiction (inference) | Esc ở hộp thoại xóa và popup chi tiết chưa nêu | Ngoài phạm vi change này |

Số phát hiện làm artifact đổi: lượt 1 là 6 (qua câu trả lời của owner), lượt 2 là 3.
