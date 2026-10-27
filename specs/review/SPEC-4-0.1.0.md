---
review_of: SPEC-4
version: 0.1.0
reviewed_hash: sha256:17e382c877a93f28601fe58b
---

# Review SPEC-4 0.1.0 (Nền tảng và vận hành)

- Reviewer: subagent độc lập, chỉ đọc (không có lịch sử hội thoại, không đọc báo cáo review cũ)
- Ngày: 2026-10-27
- Artifact: specs/spec/SPEC-4-nen-tang-va-van-hanh.md (0.1.0, draft, depth full, risk high)
- Tệp đã đọc: SPEC-4 (toàn bộ); BRIEF-1 (grep C-76..C-85, K-05, K-09, G-05, A-05); SRC-1 (L94–103, 246–247, 313–327, 333, 348–353, 366–372, 486–487); SRC-4, SRC-6, SRC-7 (toàn bộ); SRC-8 (L60–80); SRC-9 (L20–33); skyline-guard 0.4.0 reference/spec-logic.md (mục 6–7)
- Báo cáo này thay báo cáo cũ (review nội dung trước đó của SPEC-4).

Loại: 1 Unsupported · 2 Missing path · 3 Contradiction · 4 Hidden decision · 5 Ambiguity · 6 Weak AC · 7 Layer leak.

## Phát hiện

| # | Mục | path:line | Loại | Phát hiện | Tình huống bác bỏ | Câu hỏi cho chủ dự án | Chặn | Cách giải quyết |
|---|---|---|---|---|---|---|---|---|
| 1 | X-07, F-01 bước 7, T-08 | :37, :81, :180, :298 | 3 | T-08 coi "lên live" gồm cả kiểm live lỗi nên X-07 phải chạy khi vào S-08; F-01 bước 7 chỉ đưa bản trước sang replaced khi kiểm live đạt; AC-91 cần v1 ở replaced khi v2 ở S-08. | v2 kiểm live lỗi: v1 vẫn S-03 (hai bản live), X-06 không áp dụng, rollback AC-91 không làm được. | Khi bản mới vào "live, kiểm lỗi", bản live trước có thành replaced ngay không? | Có | Mở |
| 2 | S-08, R-02 | :94, :105; SRC-9#L32–33 | 2 | SRC-9 Q6a "chỉ xong khi qua kiểm lỗi"; S-08 chỉ có lối ra rollback (X-10), không có "chạy lại kiểm live đạt → S-03". | Kiểm live lỗi do backend ngoài chập chờn, chạy lại đạt: không có chuyển, phải rollback và build lại. | "Qua kiểm lỗi" là rollback hay cho chạy lại kiểm live? | Có | Mở |
| 3 | R-03, X-05, X-06 (is_previous, restored) | :85, :106 | 5 | Không định nghĩa "bản lên live ngay trước"/cờ restored sau chuỗi rollback rồi phát hành mới; không rule khi chưa có bản trước. | v2→v1 (rollback), phát hành v3, rollback v3 về v1? Rollback bản đầu tiên? Không AC. | Cờ restored có xoá khi phát hành mới? Đích rollback tính theo thời điểm? Bản đầu có rollback được? | Có | Mở |
| 4 | R-02 cảnh báo, AC-12 | :105, :219 | 2 | R-02 đòi gửi cảnh báo tới hộp thư vận hành; AC-12 là trường hợp thiếu chính địa chỉ đó. | Thiếu địa chỉ: R-02 không thoả được. | Khi thiếu địa chỉ hộp thư vận hành, cảnh báo đi đâu? | Có | Mở |
| 5 | R-11 vs R-12 | :114, :115, :308 | 3 | R-12: mỗi bước kiểm lỗi cảnh báo trong 15 phút; R-11: gộp, chỉ bắt đầu/nhắc mỗi giờ/kết thúc. | H2 hỏng 2,5 giờ, 10 lượt lỗi: R-12 ra 10 cảnh báo, R-11/AC-101 ra 4. | Health check có dùng cơ chế gộp R-11? Khoá gộp là hub hay hub + bước kiểm? | Có | Mở |
| 6 | R-11, N-12 | :114, :330; SRC-1#L353 | 1 | Nguồn chỉ nêu 5 phút cho alias không có hub; SPEC mở rộng cho mọi sự cố và tính từ request đầu tiên. | Sự cố phát hiện bằng health check: 5 phút tính từ đâu? | N-12 áp cho mọi sự cố? Mốc tính từ đâu? | Không | Mở |
| 7 | R-06 | :109; SRC-1#L314 | 2 | Bỏ ràng buộc "chỉ mạo danh hộp thư trong danh sách hub của môi trường + quản trị directory, request khác bị từ chối và ghi log"; không AC. | Backend staging mạo danh hub production hay hộp thư nhân viên. | Ràng buộc này thuộc SPEC-4/R-06 hay SPEC-2? | Có | Mở |
| 8 | R-06 kiểm scope | :109, :299 | 4 | "Kiểm scope lỗi không đổi trạng thái bản phát hành" không có nguồn. | Scope Gmail mất sau phát hành, bản vẫn live. | Kiểm scope lỗi có đưa bản vào S-08? | Không | Mở |
| 9 | R-07 vs R-18 | :33, :110, :121 | 2 | Bản sao lưu gồm audit (T-04); khôi phục làm mất bản ghi sau sao lưu hoặc đưa lại bản ghi quá 1 năm (inference). | Sao lưu 02:00, đổi vai trò 10:00, khôi phục 14:00: bản ghi 10:00 mất. | Khôi phục giữ hay quay lui audit? Dọn ngay bản ghi quá hạn được khôi phục? | Có | Mở |
| 10 | R-08 giới hạn đính kèm | :47, :111; SRC-1#L486 | 2 | Cấu hình tự do, không trần 25 MB. | Đặt 30 MB: UI nhận, Gmail từ chối. | Có trần cứng 25 MB? | Không | Mở |
| 11 | R-08, AC-93 | :111, :300 | 4 | "Bằng giới hạn được nhận" không có nguồn; base64 làm thư vượt 25 MB (inference). | AC-93 fail trên Google thật. | 25 MB là kích thước tệp hay thư sau mã hoá? | Không | Mở |
| 12 | DF-06 | :50 | 5 | GB không định nghĩa (MB thì có). | 10 GB = 10^10 hay 10 737 418 240 byte? | 1 GB = 1024 MB? | Không | Mở |
| 13 | Quyền phát hành | :73–83, :161–168 | 5 | Event "chạy staging"/"đưa lên production" không có actor; ma trận quyền không có dòng phát hành. | Ai cũng kích hoạt production được? | Ai/trigger nào khởi động production? | Không | Mở |
| 14 | R-14, R-20 | :117, :123 | 2 | Không rule nói bộ kiểm cô lập/UI test lỗi chặn phát hành. | Bộ kiểm cô lập fail, bản vẫn lên production. | Có làm bản failed (X-02)? | Không | Mở |
| 15 | R-18 audit feature switch | :121, :258, :310 | 5 | Thời điểm tạo bản ghi, rollback, nhiều switch/commit, actor không rõ. | Rollback v2→v1 đổi switch mà không có bản ghi. | Bản ghi tạo khi nào? Rollback có ghi? Actor là ai? | Không | Mở |
| 16 | R-17, AC-83 | :120, :290 | 4 | AC đòi xoá log chính xác tới phút; nguồn chỉ "giữ 90 ngày"; audit lại được trễ 24 giờ. | Dọn hằng ngày: AC-83 fail. | Log được trễ 24 giờ như audit? | Không | Mở |
| 17 | R-17 giới hạn body | :120, :255 | 5 | Không có giá trị mặc định; AC-48 tự giả định 1 MB. | — | Mặc định bao nhiêu? | Không | Mở |
| 18 | R-10 cửa sổ bảo trì | :113 | 5 | "Bắt đầu từ 18:00" trái AC-67/AC-100; giờ Việt Nam cố định trái DF-09; lịch nghỉ không có người cập nhật. | Bảo trì 07:00 thứ Bảy. | Bỏ "từ 18:00"? Theo múi giờ nào? | Không | Mở |
| 19 | R-10 thông báo | :113; SRC-7#L41 | 5 | Kênh thông báo của admin nhưng Operator lên lịch (inference). | Operator không phải admin. | Ai gửi thông báo bảo trì? | Không | Mở |
| 20 | T-09 | :38, :297 | 4 | "Mới hơn theo thứ tự build" không có ở SRC-7#L38. | Nếu theo thời điểm lên live, AC-90 sai. | Build hay lên live? | Không | Mở |
| 21 | AC-69 | :276 | 6 | Không mốc cụ thể đúng biên. | Dọn đúng 10:00:00. | Tại đúng 1 năm còn hay mất? | Không | Mở |
| 22 | AC-82 | :289 | 6 | "Không quá 6 tháng" ≤ hay <; không AC 6 tháng + 1 ngày. | Review 01/06, kế tiếp 02/12. | ≤ 6 tháng lịch? | Không | Mở |
| 23 | AC-57 | :264 | 6 | Thử engine (Chromium/WebKit/Firefox) trong khi R-20 đòi Chrome/Edge/Safari; thiếu lịch, Drive. | Safari bản trước lỗi, AC vẫn đạt. | Có cần trình duyệt thật? | Không | Mở |
| 24 | AC-72 | :279 | 6 | Bỏ lịch tuần, Drive; "sự cố Google" không định nghĩa. | — | Xác định sự cố Google bằng gì? | Không | Mở |
| 25 | F-01 bước 2 vs R-05 | :175, :108 | 3 | Quét bí mật ở mỗi thay đổi (R-05) hay ở staging (F-01). | Thay đổi chưa phát hành không được quét. | Chạy ở mỗi push hay staging? | Không | Mở |
| 26 | Dòng lạc sau AC-105 | :313 | 5 | Dòng " R-04 \|" nằm ngoài bảng AC. | Không biết AC nào phủ R-04. | Dòng này thuộc AC nào? | Không | Mở |
| 27 | DF-09 "IANA" | :53 | 7 | Chi tiết hiện thực không có nguồn. | — | Bỏ "IANA"? | Không | Mở |

## Ba điểm hàng đầu

1. #1: X-07 mâu thuẫn F-01 bước 7 / T-08: bản trước không thành replaced khi bản mới vào S-08, rollback ở AC-91/F-02 không thực hiện được.
2. #2, #3: máy trạng thái thiếu đường ra khỏi S-08 (chạy lại kiểm live) và is_previous/restored không định nghĩa sau chuỗi rollback + phát hành mới.
3. #5, #9, #7: R-11 xung đột R-12; khôi phục (R-07) phá audit chỉ-thêm (R-18); R-06 bỏ ràng buộc mạo danh theo môi trường (SRC-1#L314).

## Cách giải quyết

Chưa sửa SPEC (theo yêu cầu: không chỉnh SPEC trong lượt này). Mọi phát hiện ở trạng thái Mở, chờ chủ dự án quyết định.
