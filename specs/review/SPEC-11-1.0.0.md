---
review_of: SPEC-11
version: 1.0.0
reviewed_hash: sha256:c9b6c8197dc735c1ebd2e865
---

# Review SPEC-11 revision 1.0.0

Reviewer: subagent độc lập (Claude, ngữ cảnh mới, không có lịch sử hội thoại, chỉ đọc), hai lượt, ngày 2026-11-29.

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

## Cách giải quyết (lượt 1)

Đã sửa 3 điểm (#6, #8 và CLARIFY cho #3). Q-I1..Q-I3 đã được owner trả lời (SRC-120, SRC-121) và đưa vào revision.

## Lượt review thứ hai (reviewer Claude mới, phần R-03, R-05, R-12, AC mới)

| # | Mục | Loại | Phát hiện | Cách giải quyết |
| --- | --- | --- | --- | --- |
| 1 | R-03, AC-94 | 2, 7 | Thu hồi khi dùng lại mã chỉ xảy ra khi mã chưa hết hạn 60 giây và client, verifier đúng (SRC-118#L21, L24); R-03 viết vô điều kiện | Câu hỏi Q-J1 cho owner |
| 2 | R-03/R-10, AC-40, AC-94 | 7, 2 | Hai request đồng thời: bên thua có bị tính là dùng lại, và token bên thắng sống không | Q-J1 |
| 3 | AC-92, R-05 | 3 | Biên 300 giây (≤ hay <, giây hay mili giây); thư viện hết hạn tại đúng 300 giây | Q-J2 |
| 4 | R-05, AC-92 nguồn | 1 | Trích SRC-121#L22 đơn lẻ không nêu giá trị 300 | Đã sửa: trích SRC-121#L18, L19, L22 |
| 5 | T-04, DF, S/X | 2, 5 | Chưa có thực thể access token trong dữ liệu và máy trạng thái | Ghi nhận; thêm khi viết PLAN hoặc nếu owner muốn, chưa chặn check |
| 6 | AC-93 | 4, 6 | Câu chữ "mỗi lần một access token mới" không dựng được sau khi tắt hay xóa alias | Đã sửa: token cấp ngay trước từng sự kiện |
| 7 | R-11, AC-42 | 2 | Access token chưa nằm trong cấm làm phiên app | Đã sửa: thêm vào R-11 và AC-42 |
| 8 | AC-91 | 6, 8 | Dựng issuer, audience sai bằng cách sửa bản ghi lưu | Q-J3: giữ như phòng thủ chiều sâu hay bỏ |
| 9 | AC-11 | 5 | Gộp nhiều điều; `token_type` Bearer chưa có rule | Ghi nhận cho test: assert từng vế |
| 10 | AC-20 | 3 | Không kiểm bên gọi đổi được hạn access token | Đã sửa: AC-20 kiểm `expires_in` vẫn 300 |
| 11 | N-04 | 3 | Thiếu dòng NFR cho hạn access token | Đã sửa: thêm N-05 |
| 12 | R-05 ↔ SRC-1#L300 | 7 | Lệch khỏi yêu cầu khách chưa ghi | R-05 đã trích SRC-120#L21; dòng Change log khi duyệt ghi lý do |

Số phát hiện làm artifact đổi: 6 (#4, #6, #7, #10, #11 và cite).

Owner trả lời Q-J1..Q-J3 theo đề xuất (SRC-122): R-03 giới hạn thu hồi trong 60 giây đầu với client và verifier đúng, bên thua cuộc đua không tính là dùng lại (đã sửa, AC-94 tách hai ca, thêm AC-95 cho cuộc đua); R-05 ghi hết hiệu lực tại đúng giây 300 và AC-92 đo thêm T+300; AC-91 giữ như phòng thủ chiều sâu. Các thay đổi này áp dụng đúng đề xuất của reviewer, chưa có reviewer thứ ba kiểm lại.
