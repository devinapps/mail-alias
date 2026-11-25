---
review_of: SPEC-10
version: 0.1.0
reviewed_hash: sha256:51bbdbfc293712edbe6c9cf7
---

# Review SPEC-10 0.1.0

- Reviewer: Claude subagent (general-purpose), ngữ cảnh mới, chỉ đọc, không có lịch sử hội thoại
- Ngày: 2026-11-25
- Tệp đã đọc: specs/spec/SPEC-10-danh-tinh-google-cua-alias.md (trọn); specs/brief/BRIEF-1-alias-mail-app.md (A-01, A-02, A-05, C-67, C-68); specs/src/SRC-1 L85-93, L235-243, L295-299; SRC-108, SRC-109, SRC-110, SRC-111; reference/spec-logic.md; rule liên quan của SPEC-1, SPEC-2, SPEC-7, SPEC-11
- Codex (ChatGPT) không chạy: tài khoản ChatGPT hết hạn mức tới 2026-11-26 16:25; lượt review lỗi, không phải "không thấy vấn đề". Đầu ra thô: ~/.skyline-guard/reports/mailalias/2026-11-25-codex-SPEC-10-0.1.0.raw.log
- Kết quả: 22 phát hiện; 9 sửa trong SPEC, 12 thành CLARIFY (gom trong 9 marker), 1 là việc quy trình (duyệt SRC-111)

## Reviewer Claude

| # | Mục | path:line | Loại | Phát hiện | Tình huống bác bỏ | Câu hỏi cho chủ dự án | Cách giải quyết |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | R-08, AC-30, X-04/X-13 | SPEC-10:98, :210 | 2 Missing path / 3 Contradiction (R-05) | Gỡ theo địa chỉ suy ra mà không kiểm OU và dấu của app | Địa chỉ suy ra là tài khoản nhân viên khác; xóa alias gỡ luôn tài khoản đó | Chỉ gỡ own_identity? | Sửa: R-08 chỉ gỡ own_identity (suy từ R-05, SRC-1#L296, SRC-110#L19), bảng R-08 thêm điều kiện, AC-30 nêu OU và dấu, thêm AC-42, AC-43 |
| 2 | R-05, own_identity, R-07, T-05 | SPEC-10:95, :83, :97, :34 | 2 Missing path / 5 Ambiguity | Không rõ dấu app cũ có tính là dấu của app | Alias mới trùng địa chỉ danh tính cũ bị bỏ qua thừa hưởng quyền file cũ | Dấu app cũ có tính? Alias trùng địa chỉ xử lý sao? | CLARIFY ở R-05 |
| 3 | R-02, F-01 | SPEC-10:92, :151-153 | 3 Contradiction (SPEC-11/R-18, SPEC-11/F-01) | Không rõ tạo danh tính trước hay sau bước đồng ý | Alias từ chối đồng ý mà hạn mức vẫn bị trừ | Tạo trước hay sau đồng ý? | CLARIFY ở R-02 |
| 4 | AC-01, AC-02, AC-03 | SPEC-10:181-183 | 6 Weak AC / 3 Contradiction (R-01) | AC dùng Company.com trái R-01 @inapps.net; AC-02 lẫn sai dạng và sai tên miền | Bản cài đúng R-01 làm AC-01 đỏ | Viết lại bằng @inapps.net | Sửa: AC-01 kỳ vọng "an.nguyen.doc@inapps.net", AC-02 dùng "an.nguyen@@inapps.net" |
| 5 | R-01, R-03, R-10 | SPEC-10:91, :93, :100 | 1 Unsupported | SRC-111 còn draft | SRC-111 sửa trước duyệt thì ba rule mất nguồn | Duyệt SRC-111 trước SPEC-10? | Quy trình: owner duyệt SRC-111 trước SPEC-10; không đổi SPEC |
| 6 | R-01, AC-04 | SPEC-10:91, :184 | 2 Missing path / 6 Weak AC | AC-04 không có giá trị; alias có phần trước @ kết thúc ".doc" không có danh tính | Alias bao.doc@inapps.net kẹt ở X-06 | Alias như vậy được tạo ở SPEC-2 không, thấy gì? | Sửa AC-04 dùng "an.nguyen.doc@inapps.net"; phần còn lại CLARIFY ở F-02 bước 2 |
| 7 | R-05 | SPEC-10:95 | 1 Unsupported (kém nguồn) | Thiếu "không sửa tài khoản đó" của SRC-1#L296 | Bản cài chuyển OU tài khoản bị chiếm vẫn qua AC-14 | Thêm vào R-05 kèm AC? | Sửa: R-05 thêm không sửa tài khoản hay alias đang giữ địa chỉ; AC-14 kiểm OU, mật khẩu, trạng thái giữ nguyên |
| 8 | R-05, own_identity | SPEC-10:95, :83 | 2 Missing path | Thiếu ca trong OU không dấu, có dấu ngoài OU | Danh tính bị chuyển khỏi OU rồi mở lần đầu | Hai ca ra kết quả gì? | CLARIFY ở R-05 (gộp với #2) |
| 9 | X-10, R-02 | SPEC-10:73, :114 | 2 Missing path | Danh tính đã ghi bị xóa ngoài app | Workspace admin xóa danh tính, mở file hỏng không thông báo | Tạo lại, báo lỗi hay báo vận hành? | CLARIFY ở R-02 (gộp với #3) |
| 10 | R-06 | SPEC-10:96 | 2 Missing path | Hai alias khác nhau tranh hạn mức còn 1 | Alias thua thấy gì chưa định nghĩa | Alias thua thấy thông báo chạm hạn mức? | CLARIFY ở R-04 |
| 11 | R-04, AC-13 | SPEC-10:94, :193 | 2 Missing path / 8 Missing screen state | Không nói yêu cầu thứ hai kết thúc ra sao | Tab thứ hai báo "bị chiếm" vẫn qua AC-13 | Yêu cầu thứ hai mở được file? | CLARIFY ở R-04 (gộp với #10) |
| 12 | R-06, AC-21, N-01 | SPEC-10:96, :201, :227 | 1 Unsupported / 6 Weak AC | AC-21 đòi danh tính nhận lại không giữ licence, rule không nói | Danh tính cũ giữ licence làm AC-21 đỏ | Nhận lại danh tính có licence thì sao? | Sửa AC-21 chỉ kiểm danh tính app tạo qua R-02; phần nhận lại CLARIFY ở R-06 |
| 13 | R-10, AC-26 | SPEC-10:100, :206 | 6 Weak AC / 2 Missing path | Vế hai R-10 không có AC | Báo cáo không nêu gì vẫn xanh | Báo cáo ghi gì? | Sửa: thêm AC-44 với giá trị cụ thể |
| 14 | R-07 | SPEC-10:97, :60 | 5 Ambiguity / 2 Missing path | Trạng thái tài khoản và thứ tự lệnh chép với lần mở đầu chưa định | Alias mở trước khi chạy lệnh chép | Lệnh chép bắt buộc chạy trước? Alias dọn dở hay tắt có nhận lại? | CLARIFY ở R-07 |
| 15 | DF-02 | SPEC-10:43 | 5 Ambiguity | Giờ ghi khi nhận lại hay dùng lại chưa định | Hai bản cài ghi khác nhau đều qua AC | Giờ tạo ở Google hay giờ ghi nhận? | CLARIFY ở R-07 (gộp) |
| 16 | R-09, AC-37 | SPEC-10:99, :219 | 6 Weak AC / 2 Missing path | "Tự tạo file" chưa định nghĩa | Tạo bản sao vẫn dùng dung lượng chung, AC-37 vẫn xanh | Gồm tạo bản sao, tải lên? Danh tính thấy gì? | CLARIFY ở R-09 |
| 17 | R-09 vế 2, AC-38 | SPEC-10:99, :220 | 3 Contradiction (lặp SPEC-11/R-16, SPEC-11/AC-56) | Hai SPEC quy định cùng việc | Sửa một bên quên bên kia | Bỏ khỏi SPEC-10? | Sửa: R-09 chỉ trích SPEC-11/R-16; bỏ AC-38 |
| 18 | R-08, S-03, P-03, AC-35 | SPEC-10:98, :51, :144, :217 | 3 Contradiction (lặp SPEC-2/R-08, R-09, S-04, P-04, SPEC-1/R-16) | S-03 là máy thứ hai cho dọn dở | SPEC-2/S-04 và SPEC-10/S-03 lệch nhau | Gỡ danh tính là bước dọn của SPEC-2/R-09? | CLARIFY ở R-08 |
| 19 | AC-32, AC-40, AC-41 | SPEC-10:212, :214, :215 | 6 Weak AC / 8 Missing screen state | Không có giá trị cụ thể | Kết quả chỉ ghi "1 tài khoản còn sót" vẫn qua | Hiện đúng chuỗi địa chỉ? | Sửa AC-32 nêu đúng "an.nguyen.doc@inapps.net"; AC-40, AC-41 dựa trên AC-32 |
| 20 | AC-34 | SPEC-10:216 | 6 Weak AC | Alias ở S-03 không login được nên AC không thử được | Mọi bản cài đều qua | Viết lại với ticket SPEC-11 còn sót? | Sửa: AC-34 dùng ticket cấp 10:00:00, xóa 10:00:10, đổi 10:00:20 bị từ chối (SPEC-11/R-12) |
| 21 | F-02 bước 2, X-06 | SPEC-10:159, :68 | 8 Missing screen state | Không có thông báo khi không suy ra được địa chỉ | Alias không thấy gì | Thông báo là gì? | CLARIFY ở F-02 bước 2 (gộp với #6) |
| 22 | F-03, T-07; audit | SPEC-10:164-169, :36, :237 | 8 Missing screen state / 2 Missing path (inference) | Báo cáo nhận lại thiếu ca lỗi giữa chừng; nhận lại không có audit | Lỗi đọc dữ liệu cũ giữa chừng, không biết phần nào đã ghi | Báo cáo trình bày sao? Có audit? | CLARIFY ở R-07 (gộp) |

## Ba điểm hàng đầu

1. R-08 có thể gỡ tài khoản Google của người khác: đã sửa, chỉ gỡ own_identity (AC-42, AC-43).
2. Dấu của app cũ có tính là dấu của app không, và thứ tự lệnh chép so với lần mở đầu: còn mở, CLARIFY ở R-05 và R-07.
3. Thứ tự tạo danh tính so với bước đồng ý của SPEC-11/R-18; AC-01/AC-02 trái R-01 (đã sửa); SRC-111 cần duyệt trước SPEC-10.

## Giải quyết sau câu trả lời của owner (SRC-112)

Owner trả lời "Theo đề xuất" (SRC-112#L43) cho các câu 1 tới 8 (SRC-112#L20 tới L27). Mọi CLARIFY của SPEC-10 đã thay bằng rule có trích; SRC-111 đã approved.

| Phát hiện | Giải quyết |
| --- | --- |
| 3 (R-02 trước/sau đồng ý), 9 (danh tính mất ở Google) | R-02 tạo sau khi đồng ý, từ chối thì không tạo, không trừ hạn mức; danh tính đã ghi mà mất ở Google thì báo lỗi, báo vận hành, không tạo lại; thêm guard consented, identity_present, X-18, X-19; AC-46, AC-47, AC-48 (SRC-112#L20) |
| 10, 11 (đồng thời) | R-04 cả hai lần mở mở được; alias thua suất hạn mức cuối thấy thông báo chạm hạn mức; AC-13 sửa, thêm AC-49 (SRC-112#L21) |
| 2, 8 (dấu app cũ, OU) | R-05 dấu app cũ chỉ tính qua R-07; danh tính cũ bị bỏ qua, trong OU không dấu, có dấu ngoài OU đều là bị chiếm; AC-50, AC-51, AC-52 (SRC-112#L22) |
| 12 (licence) | R-06 danh tính có sẵn giữ licence trả phí bị bỏ qua, nêu trong báo cáo, không gỡ licence; bảng R-07 thêm điều kiện; AC-54 (SRC-112#L23) |
| 14, 15, 22 (R-07, DF-02, audit) | R-07 lệnh chép chạy xong trước khi mở đăng nhập; alias clean-up pending hay disabled bị bỏ qua; DF-02 ghi giờ nhận lại; lỗi giữa chừng báo cáo nêu phần đã ghi, chạy lại được; nhận lại có audit; AC-22 sửa, thêm AC-53, AC-55, AC-56 (SRC-112#L24) |
| 18 (S-03 trùng SPEC-2/S-04) | Bỏ S-03 và X-15, X-17; gỡ hỏng giữ trạng thái danh tính, tài khoản ở SPEC-2/S-04; R-08 ghi gỡ là một bước dọn của SPEC-2/R-09; AC-32, AC-33, AC-40 sửa (SRC-112#L25) |
| 16 (tự tạo file) | R-09 chặn tạo file mới, tạo bản sao, tải lên, tạo thư mục; thêm AC-57, AC-58, AC-59 (SRC-112#L26) |
| 6, 21 (không suy ra được, ".doc") | R-01 thêm thông báo "không mở được trong Google" kèm đề nghị trình xem trong app; AC-45; từ chối tạo alias ".doc" ghi ở Out of scope, là revision riêng của SPEC-2 (SRC-112#L27) |

## Re-stamps

| Date | From | To | Note |
| --- | --- | --- | --- |
| 2026-11-25 | sha256:f3d1ed1e268077362e9ae247 | sha256:51bbdbfc293712edbe6c9cf7 | Chỉ đổi trích dẫn: 6 tham chiếu SPEC-11/R-12, R-13, R-16, R-18 thay bằng dòng SRC-1 tương ứng (L243, L245, L303, L309) để bỏ phụ thuộc vòng khi duyệt; không đổi hành vi. Claude kiểm bằng skyline check. |
