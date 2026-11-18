---
reviewer: subagent độc lập (Claude, không có lịch sử hội thoại), chỉ đọc
date: 2026-11-09
artifact: DSN-1
version: 0.9.0
scope: dòng RZ-28 đã đổi và các dòng phụ thuộc trực tiếp (RZ-27, RZ-39)
files_read: specs/design/DSN-1-kien-truc-alias-mail-app.rev.md, specs/spec/SPEC-2 (R-06, R-07, X-01, X-10, AC-12, AC-19, AC-64, AC-65, AC-78), SRC-1, SRC-7, SRC-83, SRC-84, apps/api/src/provisioning/steps/probe-inbound.step.ts, probe-outbound.step.ts, convert/convert-to-alias.service.ts
review_of: DSN-1
reviewed_hash: sha256:6aac1bae0b463c1ebd5a1743
---
# Review DSN-1 0.9.0 (revision RZ-28)

Chưa kiểm được điều gì trên Gmail thật; mục "inference" là suy ra, không chỉ ra được trong tệp.

Được nguồn chống đỡ: "Gmail thay Message-ID lúc gửi" (SRC-84#L33), "tìm bằng Message-ID thật trả 0 trên hub" (SRC-84#L34), "To, From, X-Original-Sender còn nguyên và truy vấn Subject thấy cả 3 thư" (SRC-84#L35, L25). Cả ba chỉ đo trên probe_inbound.

| # | Mục | path:line | Loại | Phát hiện | Tình huống bác bỏ | Cách giải quyết |
|---|---|---|---|---|---|---|
| 1 | RZ-28 | specs/design/DSN-1-kien-truc-alias-mail-app.rev.md:226 | 4 Hidden decision, 1 Unsupported | "Mã ngẫu nhiên trong Subject" viết như yêu cầu; SRC-83, SRC-84 không nêu. SRC-84#L35 chỉ chứng minh truy vấn Subject cố định. | Gmail `subject:` khớp theo token; UUID có gạch ngang có thể bị tách và trả 0 thư, lại hết hạn 600 giây (inference). Không nêu ký tự và độ dài mã. | Chờ owner chọn cách khớp và đo thật trước khi duyệt (câu A, B của owner). |
| 2 | RZ-28 phần probe_outbound | rev.md:226 | 1 Unsupported | Điều kiện outbound không có bằng chứng; SRC-84#L21 nêu probe_outbound chưa từng chạy. | Gmail có thể đổi Subject hoặc To của thư gửi từ hub với From = alias; bước vẫn 0 kết quả và lộ lỗi sau khi inbound qua. | Chờ owner: đo trước (spike) hay ghi là giả định (câu C). |
| 3 | RZ-28 | rev.md:226 | 2 Missing path | Thư thử nằm lại INBOX hub (SRC-84#L25) và hộp thư người thật (SRC-84#L32); RZ-39 xóa thư thử, RZ-28 im lặng. | Alias mới đăng nhập thấy thư chưa đọc "Kiem tra thu den" từ người lạ; mỗi lần retry thêm một thư. | Chờ owner: xóa như RZ-39, gắn nhãn hay để nguyên (câu D). |
| 4 | RZ-28, RZ-27 | rev.md:226, :225 | 5 Ambiguity | Không nói mã sinh một lần mỗi lần chạy bước hay mỗi lần gọi write; chạy lại có dùng lại mã không. | Tiến trình chết giữa chừng rồi chạy lại: hai thư tồn tại, vẫn khớp thư mới; khóa địa chỉ chặn chạy chồng. | Nêu trong RZ-28 sau khi owner chọn (câu E). |
| 5 | RZ-28 outbound | rev.md:226 | 3 Contradiction | RZ-28 nói khớp To; mã hiện tại khớp Message-ID và ném lỗi From-mismatch dứt khoát; DSN không nói thư tới nhưng From sai thì báo ngay hay chờ tiếp (SPEC-2/AC-19). | Alias chưa có send-as: To đúng, mã đúng, From = hub; chờ 600 giây thay vì báo ngay. | Nêu trong RZ-28: báo lỗi ngay khi thư tới nhưng From sai (câu F). |
| 6 | RZ-39 | rev.md:237; apps/api/src/provisioning/convert/convert-to-alias.service.ts:558-570 | 3 Contradiction (inference) | Thư thử 3 của chuyển đổi tìm bằng `rfc822msgid`, đúng kiểu bị SRC-84#L34 chứng minh hỏng trên hub qua group; RZ-43 gọi lại RZ-28. | probe3 gửi tới hub qua group; Gmail đổi Message-ID; truy vấn trả 0; job dừng ở probe3 sau 5 phút (SPEC-2/AC-161). | Chờ owner: áp cách khớp mới cho RZ-39 trong cùng revision, hoặc ghi lý do không (câu G). |
| 7 | SPEC-2 AC | specs/spec/SPEC-2-quan-ly-alias-hub-va-cap-phat-tren-google.md:269, :276, :322, :335 | 6 Weak AC | AC-12, AC-19, AC-65, AC-78 không thử cách khớp mới; không có biên: hai alias cùng hub, To sai, thư không có mã, thư tới đúng 10 phút 0 giây. | Hai alias tạo cùng lúc, chỉ mã phân biệt, không AC chứng minh. | Cần AC bổ sung ở SPEC-2 (revision SPEC-2), hoặc test cấp mã; chờ owner (câu H). |
| 8 | RZ-28, SPEC-2/R-07 | rev.md:226; SPEC-2:117 | 5 Ambiguity | Chưa nói khớp Subject "chứa mã" hay "bằng nguyên văn". | Group đặt tiền tố vào Subject; khớp bằng nguyên văn hỏng (inference). | Nêu "chứa mã" trong RZ-28 sau khi owner xác nhận (câu I). |

## Ba điểm hàng đầu
1. #2: phần probe_outbound của cách khớp mới không có bằng chứng; cần đo hoặc ghi rõ là giả định.
2. #6: RZ-39 vẫn khớp bằng `rfc822msgid`, đúng kiểu đã hỏng trên hub; chỉ đổi RZ-28 là chưa đủ.
3. #1 và #3: chọn Subject chứa mã là quyết định chưa có nguồn, và thư thử nằm lại trong INBOX hub và hộp thư người thật.

## Trạng thái giải quyết
Owner chốt không đo Gmail thật (2026-11-09); các câu D, G, H chưa được owner trả lời nên giữ phạm vi hẹp. Cách giải quyết từng điểm:
- #1, #2: giữ lựa chọn, RZ-28 nay ghi rõ mã trong Subject và phía probe_outbound là giả định chưa đo. Rủi ro còn lại, owner chấp nhận khi duyệt: nếu Gmail không khớp mã thì lỗi lặp lại ở bước thư thử.
- #3: ngoài phạm vi, thư thử giữ nguyên như hiện tại; RZ-28 ghi rõ.
- #4, #5, #8: đã nêu trong RZ-28 (mã sinh mỗi lần chạy bước; From sai thì lỗi ngay; khớp "chứa mã").
- #6: ngoài phạm vi, RZ-39 không đổi; còn mở như rủi ro (probe3 của chuyển đổi), nên xử lý bằng một change riêng.
- #7: không thêm AC vào SPEC-2 trong revision này; test của task phải phủ các biên (hai alias cùng hub, To sai, thiếu mã).
