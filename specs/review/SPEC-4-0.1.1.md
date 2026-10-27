---
review_of: SPEC-4
version: 0.1.1
reviewed_hash: sha256:19f5861d7c6a2c2e603d1de1
---

# Review SPEC-4 0.1.1 (revision của 0.1.0)

- Reviewer: Claude (subagent, chỉ đọc tệp; không sửa artifact)
- Ngày: 2026-10-27
- Phạm vi: chỉ các mục đổi theo `skyline diff SPEC-4`: R-09 (dòng 113), AC-140 (dòng 347), AC-141 (dòng 348), dòng change log (dòng 391). Các mục khác đã review ở 0.1.0.
- Tệp đã đọc: specs/spec/SPEC-4-nen-tang-va-van-hanh.rev.md, specs/brief (G-05), specs/src/SRC-17-owner-answers-2026-10-27-dsn-1-round-4.md (L23, L28), SRC-15 (L37), SRC-1 (L333)

## Kiểm nguồn

- SRC-17#L23 (Q5 a): "Sửa SPEC-4/R-09 bằng revision: một EC2 đủ cho tải hiện tại, có load test chứng minh ... cộng dư 3 lần, và cảnh báo khi CPU hay bộ nhớ vượt 70 %"; SRC-17#L28: "đồng ý theo đề xuất". Chống đỡ đúng R-09 mới: một máy chủ mỗi môi trường, không tự co giãn, cảnh báo > 70 %.
- SRC-15#L37: "ít người xài nên host trên EC2 cho dễ" chống đỡ bối cảnh.
- SRC-1#L333 vẫn được trích nhưng nói "capacity scaling automatically"; phần đó nay bị SRC-17 thay. Nguồn trích R-09 dùng SRC-1#L333 cho mục tiêu 2 s, 3 lần, 7 ngày và token, vẫn đúng.
- SPEC giữ trung lập công nghệ ("máy chủ" thay vì "EC2"): không có layer leak.

## Phát hiện

| # | Mục | Vị trí | Loại | Phát hiện | Tình huống bác bỏ | Cách giải quyết | Chặn duyệt |
|---|-----|--------|------|-----------|-------------------|-----------------|-----------|
| 1 | R-09 | rev.md:113 | 5 Ambiguity / 4 Hidden decision | Không nói "vượt 70 %" đo thế nào (tức thời hay kéo dài bao lâu) và khi còn vượt thì cảnh báo một lần, nhắc lại, hay mỗi lần đo; không có cảnh báo hết sự cố. R-11 có mẫu bắt đầu / nhắc mỗi giờ / kết thúc nhưng R-09 không dẫn tới. | CPU dao động 69 % ↔ 71 % mỗi phút trong một giờ: hiện thực A gửi 30 thư, hiện thực B gửi 1 thư; cả hai đều "đúng" R-09, nhưng AC-140 "một cảnh báo" chỉ đúng với B. | Hỏi owner: ngưỡng phải giữ bao lâu (ví dụ 5 phút) và cảnh báo theo mẫu R-11 (bắt đầu, nhắc mỗi giờ, kết thúc) không? | Có |
| 2 | AC-140 | rev.md:347 | 6 Weak AC | Biên đúng 70 % không được thử; "vượt" nghĩa là > 70, nên 70 % không cảnh báo, nhưng AC chỉ thử 69 % và 71 %. | Hiện thực dùng `>=` 70 vẫn qua AC-140. | Thêm ca 70 % → không cảnh báo. | Không |
| 3 | AC-141 | rev.md:348 | 6 Weak AC | Không có ca âm (≤ 70 %) cho bộ nhớ như AC-140 có cho CPU. | Hiện thực cảnh báo bộ nhớ ở mọi mức vẫn qua AC-141. | Thêm "ở 70 % không có cảnh báo". | Không |
| 4 | R-09 | rev.md:113, 347–348 | 2 Missing path | R-09 nói "cho mỗi môi trường" nhưng AC chỉ thử production; không AC nào cho staging. | Cảnh báo chỉ cài ở production vẫn qua mọi AC. | Hỏi owner staging có cần cảnh báo không; nếu có, thêm AC hoặc ghi "mỗi môi trường" vào AC-140. | Không |
| 5 | R-09 | rev.md:113 | 1 Unsupported (nhẹ) | Vẫn trích SRC-1#L333, câu có "capacity scaling automatically", trái với R-09 mới. Ai đọc nguồn sẽ thấy mâu thuẫn. | Người kiểm dò nguồn kết luận R-09 sai SRC-1. | Ghi trong R-09 hoặc change log rằng SRC-17#L28 thay phần tự co giãn của SRC-1#L333. | Không |
| 6 | Change log | rev.md:391 | 1 Unsupported (nhẹ) | Change log không nhắc SRC-15#L37 mới được thêm vào trích dẫn R-09. | — | Thêm SRC-15#L37 vào dòng change log. | Không |
| 7 | AC-26 | rev.md:237 (không đổi) | 3 Contradiction (inference, nhẹ) | AC-26 "không có chỉnh năng lực bằng tay" viết cho tự co giãn; với một máy chủ cố định vẫn đúng nhưng ý nghĩa đổi. | — | Không cần sửa; cân nhắc câu chữ. | Không |

## Ba điểm hàng đầu

1. R-09 chưa định nghĩa thời gian giữ ngưỡng và cách lặp/kết thúc cảnh báo (phát hiện 1), làm AC-140 "một cảnh báo" không kiểm được một cách xác định.
2. Biên 70 % và ca âm cho bộ nhớ chưa được thử (phát hiện 2, 3).
3. Trích SRC-1#L333 nay mâu thuẫn một phần với R-09; nên ghi rõ SRC-17 thay phần tự co giãn (phát hiện 5).

Tổng: 1 phát hiện chặn, 6 không chặn.
