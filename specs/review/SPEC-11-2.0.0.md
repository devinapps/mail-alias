---
review_of: SPEC-11
version: 2.0.0
reviewed_hash: sha256:d8a9d2ffd2cf74bc7a8ea923
---

# Review SPEC-11 revision 2.0.0

Reviewer: subagent độc lập (Claude, ngữ cảnh mới, chỉ đọc), ngày 2026-11-29. Phạm vi: R-14 và AC-96 (thu hồi quyền làm thẳng trong Google tối đa 15 phút, SRC-125). Codex không chạy lượt này.

## Reviewer Claude

| # | Mục | Loại | Phát hiện | Cách giải quyết |
| --- | --- | --- | --- | --- |
| 1 | R-14 nguồn | 1 | SRC-125 còn draft; SRC-113#L19, L23 ("Thu hồi ngay") vẫn được trích | Duyệt cùng SPEC bằng `--with-sources`; R-14 giữ trích SRC-113 cho thu hồi qua app |
| 2 | R-14 nguồn | 1 | SRC-125#L18 là lời Claude; "15 phút" có thể hiểu là chu kỳ, không phải trần | Câu hỏi Q-K1 |
| 3 | R-14 so với SRC-1#L304 | 3 (inference) | Cửa sổ 15 phút nới yêu cầu gốc "không bao giờ hơn" | Câu hỏi Q-K1: ghi vào Change log đây là nới có chủ ý |
| 4 | R-14, AC-96 | 2 | Chủ file hạ vai trò của alias trong Google: alias chưa mất quyền nhưng danh tính còn vai trò cao hơn | Câu hỏi Q-K2 |
| 5 | R-14, R-12, AC-89 | 5 | Sự kiện R-12 có tính là "qua app" (thu hồi ngay) không; chưa có AC | Câu hỏi Q-K2 |
| 6 | R-14, AC-89 | 2 | Thao tác app lỗi giữa chừng khi gọi Google thu hồi: không có yêu cầu | Câu hỏi Q-K3 |
| 7 | AC-96 | 6 | AC đo T+14 và T+16, không đo T+15; chu kỳ 15 phút cộng thời gian chạy có thể vượt 15 phút | Câu hỏi Q-K1 |
| 8 | R-14 | 5 | "Mất quyền" chưa định nghĩa cho file ngoài hub (gỡ trực tiếp, thùng rác, xóa, qua nhóm) | Câu hỏi Q-K2 |
| 9 | R-22, AC-89, AC-96 | 3 | AC đòi audit thu hồi nhưng R-22 không liệt kê thu hồi quyền file, nguyên nhân (app hay đối soát) | Câu hỏi Q-K3, sửa R-22 cùng đợt |
| 10 | AC-89, AC-96 | 3 | "Ngay" ở AC-89 không có số; chuyển chủ trực tiếp trong Google không thuộc AC nào | Câu hỏi Q-K2 |

## Ba điểm hàng đầu

1. Cửa sổ 15 phút nới yêu cầu gốc "không bao giờ hơn" (SRC-1#L304), chưa ghi là nới có chủ ý; "15 phút" chưa rõ là trần hay chu kỳ.
2. Phạm vi "mất quyền" và ranh giới "qua app / trong Google" chưa rõ: hạ vai trò, thùng rác, sự kiện R-12, lỗi giữa chừng.
3. AC-96 không chứng minh được trần 15 phút; R-22 không liệt kê thu hồi quyền file.

## Cách giải quyết

Q-K1 đã được owner trả lời (SRC-126): 15 phút là trần cam kết, đối soát mỗi 5 phút. Đã sửa: AC-96 đo ở T+15, thêm N-06 (trần 15 phút), DSN-4/CMP-14, RZ-24, DEC-08 đổi chu kỳ 5 phút (#2, #7). Q-K2 đã được owner trả lời (SRC-127): R-14 mở rộng phạm vi mất quyền (gỡ trực tiếp, hạ vai trò, thùng rác, xóa, chuyển chủ) và các sự kiện R-12 thu hồi ngay; đã thêm AC-97 đến AC-101; DSN-4/RZ-24 thêm bước hạ vai trò (#4, #5, #8, #10). Q-K3 đã được owner trả lời (SRC-128): thu hồi lỗi thì thử lại mỗi lượt và báo vận hành sau hai lượt lỗi (R-14); R-22 thêm thu hồi hay hạ quyền kể cả thất bại kèm nguyên nhân và cấm ghi access token; thêm AC-102, AC-103; DSN-4/RZ-24, RZ-32 đổi theo (#6, #9). Điểm #3: R-14 và N-06 nêu rõ trần 15 phút theo SRC-125, SRC-126; câu nới yêu cầu gốc SSO-016 (SRC-1#L304) được ghi trong báo cáo này và trong lý do của revision khi `approve`. Các thay đổi sau lượt review này (R-14 mở rộng, R-22, AC-97 đến AC-103) áp dụng đúng đề xuất của reviewer và chưa có reviewer thứ hai kiểm lại.
