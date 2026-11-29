---
review_of: SPEC-11
reviewer: claude-subagent (không lịch sử hội thoại)
date: 2026-11-29
---

# Review SPEC-11 revision 1.0.0

Phạm vi: ba mục đổi (R-05, AC-22, AC-23) do owner giữ access token mờ (SRC-119#L21). Codex không chạy lượt này (lượt trước timeout, xem báo cáo DSN-4).

## Reviewer Claude

| # | Mục | Loại | Phát hiện | Cách giải quyết |
| --- | --- | --- | --- | --- |
| 1 | R-05, SRC-1#L300 | 3 | R-05 mới bỏ "kiểm bằng khóa RS256" và cặp test alg none, issuer khác, audience khác mà yêu cầu gốc SSO-012 nêu; owner chỉ được hỏi về định dạng token | Câu hỏi Q-I1 cho owner |
| 2 | R-05 nguồn | 1 | "ID token làm bearer bị 401" chỉ có ở SRC-118#L25 và lời đề xuất SRC-119#L18 | Q-I1 xác nhận |
| 3 | R-05, AC-23 | 6, 4 | Hạn access token không có giá trị; DSN-4 chọn 300, thư viện mặc định 3600 | Đã thêm CLARIFY ở R-05; Q-I2 |
| 4 | R-12 | 2 | R-12 không liệt access token đã cấp; DSN-4/RZ-22 hủy token | Q-I3 cho owner |
| 5 | R-03, AC-11/17/40 | 2, 4 | Không rule nào nói phản hồi token trả `access_token`, `expires_in`; dùng lại mã thu hồi access token đã cấp (SRC-118#L22) | Q-I3 |
| 6 | AC-19, AC-20, AC-21 | 5 | "Token" mơ hồ khi có hai loại token | Đã sửa: ghi "ID token" |
| 7 | T-04, T-05, DF | 2 | Không có thực thể access token | Ghi nhận, đưa vào revision sau khi owner trả lời Q-I2, Q-I3 |
| 8 | R-05 | 7 | Nêu cơ chế "tra bản ghi", "đã lưu" | Đã sửa: "do app tra cứu" |
| 9 | AC-23 | 6 | Gộp sáu loại; issuer, audience khác không dựng được với token mờ nếu không chèn bản ghi | Tách AC sau khi owner trả lời Q-I1 |
| 10 | Change log | 5 | Chưa có dòng 1.0.0 | `approve` ghi dòng này |

## Ba điểm hàng đầu

1. R-05 nới SSO-012 (nguồn khách), cần owner xác nhận và ghi SRC.
2. Hạn access token và việc hủy access token khi kết thúc phiên (R-12) chưa có trong SPEC.
3. Phản hồi token và AC-19/20/21 mơ hồ giữa hai loại token (AC đã sửa; thêm AC cho `access_token`, `expires_in` chờ Q-I2).

## Cách giải quyết

Đã sửa 3 điểm (#6, #8 và CLARIFY cho #3). Q-I1..Q-I3 chờ owner; chưa `review-stamp`.
