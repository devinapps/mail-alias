---
review_of: SPEC-11
version: 0.1.0
reviewed_hash: sha256:54b469554ebc3a4174280e2d
---

# Review SPEC-11 0.1.0 (draft, full, risk high)

Reviewer: subagent độc lập (Claude, ngữ cảnh mới, không có lịch sử hội thoại, chỉ đọc), ngày 2026-11-25. Cột "Cách giải quyết" do tác giả ghi sau khi sửa bản nháp.

Reviewer khác model (Codex) không chạy được: ChatGPT báo hết hạn mức tới 2026-11-26 16:25; đây là lỗi lượt review, không phải "không thấy vấn đề". Đầu ra thô: `~/.skyline-guard/reports/mailalias/2026-11-25-codex-SPEC-11-0.1.0.raw.log`.

## Các tệp đã đọc

- Artifact: `specs/spec/SPEC-11-dang-nhap-google-qua-app-va-mo-file-trong-google.md`.
- Cha: `specs/brief/BRIEF-1-alias-mail-app.md` (C-69 tới C-75, A-01 tới A-05).
- Nguồn: SRC-1 (L85-93, L235-245, L295-313, L365), SRC-3, SRC-78 (L55-66), SRC-108, SRC-109, SRC-110, SRC-111.
- SPEC liên quan: SPEC-1, SPEC-7, SPEC-9, SPEC-10. Sổ tay: `reference/spec-logic.md`.

## Reviewer Claude

| # | Mục | Loại | Phát hiện (tóm tắt) | Cách giải quyết trong bản nháp |
| --- | --- | --- | --- | --- |
| 1 | R-16, AC-56 | 3 Contradiction | "Vẫn còn cho alias sau khi danh tính bị gỡ" không dựng được vì SPEC-10 chỉ gỡ danh tính khi xóa alias | **Đã sửa**: bỏ vế đó khỏi R-16 và AC-56; AC-56 thử Doc và Sheet mới |
| 2 | R-06, AC-26 | 3 Contradiction | Phiên admin nhận "không đủ điều kiện" trái SPEC-1/R-16 (thông báo login admin không có hộp thư) | **Đã sửa**: R-06 nêu phiên app của admin dùng thông báo SPEC-1/R-16; thêm AC-73 |
| 3 | R-06, T-03, R-09 | 5 Ambiguity | "Phiên" ở authorize không rõ là phiên app hay phiên SSO | **Đã sửa**: R-06 và bảng R-06 nói rõ phiên SSO; AC-26 viết lại theo ca dựng được |
| 4 | R-11 | 3 Contradiction | Hẹp hơn SPEC-1/R-07 (chỉ mail, Drive, lịch) | **Đã sửa**: "401 trên mọi route (SPEC-1/R-07)"; AC-42 thêm đổi mật khẩu và route admin |
| 5 | R-16, P-02, F-04 | 3 Contradiction (lặp) | Tạo Doc mới viết ở cả SPEC-10/R-09 và SPEC-11/R-16 | **Đã sửa ở SPEC-11**: R-16 ghi là nơi duy nhất; SPEC-10 cần trích sang (ngoài phạm vi lượt sửa này) |
| 6 | R-12, X-03, X-08, X-11 | 2 Missing path | Không hủy khi tắt tài khoản, đổi vai trò hay hub, mật khẩu tạm | **CLARIFY** ở R-12 |
| 7 | R-13 | 1 Unsupported, 2 Missing path | Thiếu công tắc bằng chứng mail (SRC-1#L362) và từ chối file hub sở hữu trước khi xét bằng chứng (SRC-1#L285) | **Đã sửa**: R-13 thêm cả hai, trích SRC-1#L285, SRC-1#L362, SPEC-4/R-23; bảng R-13 năm điều kiện; thêm AC-74, AC-75, F-05 bước 6 |
| 8 | R-13, Glossary | 5 Ambiguity | "Bằng chứng được chia sẻ" chưa SPEC nào định nghĩa | **CLARIFY** ở R-13 |
| 9 | R-13 | 2 Missing path | Dán link: ở đâu, dạng nào, sai dạng thấy gì | **CLARIFY** ở R-13 |
| 10 | R-14 | 5 Ambiguity | Vai trò của alias trên file của chính mình, "không xác định được" | **CLARIFY** ở R-14 |
| 11 | R-14, R-17 | 2 Missing path | Cấp quyền thất bại vì lý do khác tắt chia sẻ lại | **CLARIFY** ở R-14 |
| 12 | R-14 | 2 Missing path | Quyền của danh tính không bao giờ thu hồi | **CLARIFY** ở R-14 |
| 13 | R-14, R-15 | 2 Missing path | Mở thư mục cấp quyền cả thư mục, lộ mục con | **CLARIFY** ở R-14 |
| 14 | DF-05, DF-06, R-22 | 2 Missing path | Audit authorize cần file nhưng phiên SSO không có file | **Đã sửa**: thêm DF-13 SsoSession.file lấy từ ticket (SRC-1#L305, SRC-1#L312) |
| 15 | F-01 bước 2, 4 | 2, 8 | Nút khóa mãi khi từ chối đồng ý | **CLARIFY** ở F-01 bước 2. SRC-111 đã approved |
| 16 | R-15, F-01 bước 7 | 2 Missing path | Trình duyệt chặn tab mới | **CLARIFY** ở R-15 |
| 17 | F-01 bước 5, F-05 | 2, 8 | Lỗi tạo danh tính của SPEC-10 không nối vào luồng | **Đã sửa**: F-01 bước 5 nêu SPEC-10/R-01, R-05, R-06 dừng, không cấp ticket; dạng hiển thị gộp vào CLARIFY ở R-17 |
| 18 | F-05.3, AC-59 | 1, 8 | SRC-78#L61 là lỗi của danh sách thư, không áp cho hành động mở | **Đã sửa**: bỏ trích SRC-78 khỏi F-05 bước 3 và AC-59; dạng hiển thị thành CLARIFY ở R-17 |
| 19 | R-06, F-05.4, F-05.5 | 8, 5 | Nội dung trang lỗi SSO không nêu | **CLARIFY** ở R-17 |
| 20 | X-05, X-07, bảng R-03 | 3 Contradiction | Client sai với mã quá 60 giây: bảng nói giữ nguyên, X-07 nói hết hạn; thiếu X cho grant khác | **Đã sửa**: guard theo thứ tự bảng R-03 (client, grant, mã, tuổi, verifier); thêm `grant_ok` và X-12; AC-13, AC-14 phủ |
| 21 | R-03, AC-16 | 5 Ambiguity | Mã lỗi khi verifier sai, giới hạn số lần thử | **CLARIFY** ở R-03 |
| 22 | X-01/X-02, X-04/X-07, X-09/X-10 | 5 Ambiguity | age_seconds làm tròn thế nào | **CLARIFY** dưới bảng chuyển trạng thái |
| 23 | R-08 | 2 Missing path (inference) | Ticket không ràng với trình duyệt | **CLARIFY** ở R-08 |
| 24 | R-21, F-02, AC-68, AC-69 | 2, 6 | Cache JWKS khi xoay khóa; ai rút khóa; AC-69 thiếu 10:04:59 | **Đã sửa** AC-69 thêm 10:04:59; cache và người rút khóa thành **CLARIFY** ở R-21 |
| 25 | R-23, AC-72 | 2 Missing path | Cache JWKS lúc cắt chuyển; client secret ở đâu; issuer và path cũ | **Đã sửa**: R-19 thêm client secret SSO vào kho bí mật (SRC-1#L313); phần còn lại **CLARIFY** ở R-23 |
| 26 | R-15, AC-55 | 6 Weak AC | "Đúng một" so với "tối đa một"; id có "/" | **Đã sửa** AC-55 thành "tối đa một". Id có "/" giữ "từ chối" vì R-15 nêu "không thêm được đoạn path" và AC-54 kiểm chính điều đó |
| 27 | R-16, AC-56 | 4 Hidden decision | Tên, thư mục, lỗi khi tạo Doc mới | **Đã sửa** AC-56 bỏ tên tự đặt; phần còn lại **CLARIFY** ở R-16 |
| 28 | R-01, AC-02 | 6 Weak AC | AC chỉ thử thiếu client secret | **Đã sửa**: AC-02 thử thiếu issuer, client id, client secret |
| 29 | R-22, AC-70 | 6 Weak AC | AC-70 không thử tạo và gỡ danh tính; thời hạn giữ | **Đã sửa** AC-70 thêm tạo và gỡ danh tính. Thời hạn giữ: không sửa, nguồn SRC-1#L312 không nêu; đề nghị owner xét cùng SPEC-1/R-19 khi làm DSN |
| 30 | AC-29 | 6 Weak AC | AC chứng minh chức năng không tồn tại | **Đã sửa**: viết lại AC-29 kiểm danh sách route và gọi thử, từ chối 404 (cần cho ô N của P-04, H04) |
| 31 | ASM-01 | 1, 7 | SRC-3#L22 không phải đồng ý rõ; chọn thư viện là việc DSN | **Đã sửa**: bỏ ASM-01, ghi ở Out of scope là việc của DSN |

Tổng: 19 đã sửa (kể cả sửa một phần), 12 thành CLARIFY (gộp trong 13 marker), 0 bỏ.

## Ba điểm hàng đầu (của reviewer)

1. R-13 thiếu hai chốt bảo mật nguồn bắt buộc (công tắc bằng chứng mail SRC-1#L362, từ chối file hub sở hữu SRC-1#L285), và "bằng chứng" chưa SPEC nào định nghĩa. Đã sửa hai chốt; định nghĩa bằng chứng còn mở.
2. Vòng đời quyền và phiên của danh tính bị hở: hủy ticket, phiên SSO, mã chỉ khi đổi mật khẩu hay xóa alias; quyền của danh tính không thu hồi; mở thư mục có thể lộ mục con. Còn mở (CLARIFY ở R-12, R-14).
3. Mâu thuẫn với SPEC khác và AC không dựng được (R-16/AC-56, R-06/SPEC-1/R-16, "phiên" ở authorize). Đã sửa.

## Giải quyết sau câu trả lời của owner (SRC-112)

Owner trả lời "Theo đề xuất" (SRC-112#L43) cho các câu 9 tới 20 (SRC-112#L29 tới L40). Câu 15 owner chưa chốt thời điểm thu hồi; phần dán link của phát hiện 9 không có trong đề xuất nào nên vẫn mở.

| Phát hiện | Giải quyết |
| --- | --- |
| 22 (làm tròn tuổi) | Tuổi tính tới mili giây, không làm tròn; AC-77 (SRC-112#L29) |
| 21 (verifier sai) | R-03 verifier sai nhận invalid_grant, không giới hạn số lần thử; AC-16 sửa, thêm AC-76 (SRC-112#L30) |
| 23 (ràng ticket) | R-08 ticket không gắn trình duyệt, rủi ro giới hạn bằng 60 giây và dùng một lần; AC-78 (SRC-112#L31) |
| 6 (sự kiện hủy) | R-12 hủy theo mọi sự kiện của SPEC-1/R-10; X-03, X-08, X-11 đổi event; AC-79 (SRC-112#L32) |
| 8 (bằng chứng) | R-13 chỉ nhận quyền Drive ghi trực tiếp cho alias cho tới khi có SPEC Shared with me; bảng R-13 bỏ cột mail; AC-48, AC-75 sửa (SRC-112#L33) |
| 9 (dán link) | **Còn mở**: CLARIFY ở R-13 (dán ở màn nào, dạng link nào, sai dạng thấy gì) |
| 10 (vai trò file của mình) | R-14 file mang thẻ của alias cho danh tính writer; AC-80 (SRC-112#L34) |
| 12 (thu hồi quyền) | R-14 quyền bị thu hồi khi alias mất quyền; **còn mở** thời điểm (CLARIFY ở R-14, SRC-112#L35) |
| 13 (thư mục) | R-14 mở thư mục không cấp quyền trên thư mục; AC-81 (SRC-112#L36) |
| 11 (lỗi cấp quyền khác) | R-14 dùng chung thông báo R-17; AC-82 (SRC-112#L37) |
| 16 (chặn tab mới) | R-15 hiện link để người dùng tự bấm; F-05 bước 7; AC-83 (SRC-112#L38) |
| 27 (Doc mới) | R-16 tên mặc định, thư mục gốc của alias, hạn mức dùng thông báo SPEC-9/R-08; AC-56 sửa, thêm AC-84 (SRC-112#L39) |
| 19 (trang lỗi SSO), 18 (dạng hiển thị) | R-17 hộp thoại tại nút đã bấm, tên dài cắt theo SRC-78, trang lỗi SSO có nút "Về app"; AC-59 sửa, thêm AC-85, AC-86 (SRC-112#L40) |
| 15 (nút khóa khi từ chối) | F-01 bước 2 nút mở lại khi từ chối đồng ý; AC-62 sửa (SRC-112#L40) |
| 24 (cache JWKS khi xoay) | R-21 công bố khóa mới trước, ký bằng nó sau khi hết cache JWKS của Google; F-02 Operator rút khóa cũ; AC-68 sửa (SRC-112#L40) |
| 25 (cắt chuyển) | R-23 issuer https://alias-mail.inapps.net, đường dẫn /.well-known/openid-configuration và /oidc/, khóa mới theo R-21, chạy thử F-01 trên staging trước; AC-87, AC-88 (SRC-112#L40) |
