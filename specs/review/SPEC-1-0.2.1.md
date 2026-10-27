---
review_of: SPEC-1
version: 0.2.1
reviewed_hash: sha256:04864dbfc28efe96d17ebde0
---

# Review SPEC-1 0.2.1 (lần 3, sau SRC-12)

- Reviewer: một subagent mới (general-purpose), chỉ đọc, không có lịch sử hội thoại.
- Ngày: 2026-10-27
- Artifact: specs/spec/SPEC-1-dang-nhap-phien-mat-khau-va-vai-tro.rev.md (revision 0.2.1, risk high)
- Báo cáo trước: bản trước của tệp này (review 0.2.1 lần 2). Thay đổi kể từ đó: SRC-12 Q5, Q6, Q10 (R-08, T-07, bảng R-01, vai trò Operator R-22, P-11, AC-101 tới AC-105).
- Ghi chú: SRC-10/11/12 còn draft là việc quy trình đã biết (duyệt cùng qua --with-sources), không tính là phát hiện.

## Tệp đã đọc

- specs/spec/SPEC-1-dang-nhap-phien-mat-khau-va-vai-tro.rev.md (đọc trọn)
- specs/brief/BRIEF-1-alias-mail-app.md (A-05, G-01, K-37)
- specs/src/SRC-1 (L107–120, L251–258, L316–335, L353); SRC-6, SRC-7, SRC-8 (L20–31), SRC-9, SRC-10, SRC-11, SRC-12
- specs/spec/SPEC-4-nen-tang-va-van-hanh.md (R-11, R-12, R-23, AC-38); SPEC-2 rev (R-16, R-21)

## Phát hiện

| # | Mục | Loại | Phát hiện (path:line) | Tình huống bác bỏ | Câu hỏi cho chủ dự án | Mức | Cách giải quyết |
|---|---|---|---|---|---|---|---|
| 1 | R-22, DF-03, T-02 | 5 Ambiguity / 2 Missing path | rev.md:46, :113. Hai CLARIFY mở: Operator là tài khoản riêng hay vai trò gắn thêm; ai cấp và thu hồi. SRC-12#L41 không nói cách cấp. | Không có đường tạo tài khoản O nên Given của AC-104, AC-105 không dựng được; nếu Operator gắn vào admin thì R-16 tự mâu thuẫn. | Operator là login riêng hay cờ trên tài khoản alias/admin? Ai cấp, thu hồi, qua đâu? | Blocking | Mở, chờ owner |
| 2 | R-08 (gỡ dấu), AC-98 | 5 Ambiguity | rev.md:99. CLARIFY: lượt kiểm có mạo danh và Gmail đạt nhưng Calendar/Drive lỗi có tính là "đạt" để gỡ dấu không. | Hub mang dấu, delegation đã sửa nhưng Drive API chưa bật: nếu không tính đạt thì alias bị khóa mãi dù lỗi Drive không đủ để đặt dấu (AC-101). | "Đạt" để gỡ dấu chỉ xét mạo danh và Gmail hay cả lượt kiểm? | Blocking | Mở, chờ owner |
| 3 | R-08 vs SPEC-2/R-16 | 3 Contradiction | rev.md:99 chỉ đặt dấu theo điều kiện SRC-12 Q6 và nói lượt chạy tay "theo cùng cách"; SPEC-2 rev R-16 (dòng 125) ghi lượt kiểm lỗi trên hub đặt dấu, kể cả Calendar/Drive. | Admin chạy tay, chỉ Calendar lỗi: SPEC-2 đặt dấu, SPEC-1 không. Lượt tay + lượt tự động lỗi Gmail có tính "2 lượt liên tiếp"? AC-99 (hub K) không nêu loại lỗi. | Lượt tay dùng đúng điều kiện SRC-12 Q6? Lượt tay và tự động có cộng chung chuỗi 2 lượt? | Blocking | Mở; cần sửa SPEC-2/R-16 hoặc hỏi owner |
| 4 | R-08 (phiên alias không hub) | 1 Unsupported / 4 Hidden decision | rev.md:99 đoạn cuối và change log. SRC-1#L319 yêu cầu phiên alias không có hub trả 401 và gửi cảnh báo toàn vẹn dữ liệu; SRC-12#L30 chỉ đổi cảnh báo cho hub bị đánh dấu. | Phiên alias có hub = null (inference: lỗi dữ liệu): spec chuyển cảnh báo sang "sự cố hub" nhưng không có hub; yêu cầu Must của SRC-1 bị bỏ không nguồn, không AC. | Phiên alias không có hub có còn gửi cảnh báo toàn vẹn dữ liệu nêu tên alias không? | Blocking | Mở |
| 5 | R-01, F-01 | 2 Missing path | rev.md:92, :116–125, :168. Không nêu Operator đăng nhập xong vào đâu. | O đăng nhập: không có đích. | Operator vào thẳng màn hình vận hành? | Non-blocking | Mở |
| 6 | R-14, R-17, R-19, R-20 với Operator | 2 Missing path | rev.md:105, :108, :110, :111. Đặt lại mật khẩu cho Operator, audit đổi vai trò Operator, chuyển dữ liệu Operator chưa nêu. | Đổi vai trò Operator không có bản ghi audit, trái SRC-1 OPS-029 (role changes). | Đổi vai trò Operator ghi audit và kết thúc phiên (R-10)? Admin đặt lại mật khẩu cho Operator được không? | Non-blocking | Mở |
| 7 | R-12 | 2 Missing path | rev.md:103. Không AC cho hai lần sai đồng thời khi bộ đếm đang 4. | Hai request cùng đọc 4: không khóa hoặc hai bản ghi khóa. | Bộ đếm nguyên tử, đúng một lần khóa? | Non-blocking | Mở |
| 8 | R-08 (a), AC-78 | 5 Ambiguity | rev.md:99 "tối đa một email mỗi giờ cho mỗi alias": trượt hay theo giờ đồng hồ. | 10:59 và 11:01. | Cửa sổ trượt 60 phút hay giờ đồng hồ? | Non-blocking | Mở |
| 9 | R-14, R-15, AC-96 | 6 Weak AC | rev.md:105, :293. Biên đúng 30 ngày chưa định nghĩa. | Đặt lại 09:00 01/10, đăng nhập 09:00:00 31/10. | Đúng biên là hết như R-05, R-12? | Non-blocking | Mở |
| 10 | R-16, AC-31 | 6 Weak AC | rev.md:107, :229. Admin gọi chức năng hộp thư bị từ chối nhưng không nêu mã HTTP. | 200 kèm body lỗi vẫn qua AC-31. | Mã là 403? | Non-blocking | Mở |
| 11 | AC-45, N-01 | 6 Weak AC | rev.md:243, :308. SRC-1#L333 có p95 production 7 ngày; AC chỉ đo staging. | Production p95 3 s cả tuần không bị bắt. | Cần AC production hay thuộc SPEC-4? | Non-blocking | Mở |
| 12 | X-08, R-12, AC-72 | 5 Ambiguity | rev.md:77, :103. Đặt mật khẩu tạm chỉ gỡ khóa tài khoản. | Tài khoản và IP cùng bị khóa: AC-72 vẫn 429. | Gỡ khóa nguồn không? AC-72 cần ghi IP không bị khóa? | Non-blocking | Mở |

**Verdict: chặn duyệt.** 4 phát hiện Blocking, 8 Non-blocking.

## Ba điểm hàng đầu

1. Vai trò Operator chưa xác định (R-22, DF-03, T-02): tài khoản riêng hay vai trò gắn thêm, ai cấp; AC-104, AC-105 không dựng được Given.
2. Điều kiện đặt và gỡ dấu lệch giữa SPEC-1/R-08 và SPEC-2/R-16, cộng CLARIFY về "đạt".
3. Cảnh báo toàn vẹn dữ liệu của SRC-1#L319 cho phiên alias không có hub bị bỏ mà không có nguồn.
