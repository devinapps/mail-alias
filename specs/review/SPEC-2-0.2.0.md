---
review_of: SPEC-2
version: 0.2.0
reviewed_hash: sha256:874875050b0b7fe50bb3ad33
---

# Review: SPEC-2 0.2.0 (re-review after SRC-12)

- Reviewer: subagent mới, chỉ đọc (skyline-guard:review), không có lịch sử hội thoại
- Ngày: 2026-10-27
- Artifact: specs/spec/SPEC-2-quan-ly-alias-hub-va-cap-phat-tren-google.rev.md
- Tệp đã đọc: SPEC-2 rev (toàn bộ); BRIEF-1 (A-01, A-02, C-04..C-11, C-88, K-05, K-06); SRC-1 L95-L130, L250-L262, L310-L400, L470-L487; SRC-4, SRC-7, SRC-8, SRC-9, SRC-10, SRC-11, SRC-12 (toàn bộ); reference/spec-logic.md mục 6-7.
- Không tính là phát hiện: SRC-10, SRC-11, SRC-12 còn draft (việc quy trình đã biết).
- Verdict: **chưa sẵn sàng duyệt**: 6 phát hiện chặn, 14 không chặn.

## Phát hiện

| Mục | Dòng | Loại | Chặn | Phát hiện | Tình huống bác bỏ | Câu hỏi cho chủ dự án |
| --- | --- | --- | --- | --- | --- | --- |
| R-19 / X-19 / X-20 | :128, :85-86 | 2 Missing path | chặn | Sau khi thêm ở hub đích và thêm lại vào hub cũ cùng lỗi, alias sang setup incomplete nhưng không nói tài khoản trỏ hub nào, chỗ giữ ở hub đích có được nhả không, và admin khôi phục thế nào (R-04 chỉ cho gửi lại "với hub đã chọn") | chi@ chuyển hub-1→hub-2, cả hai lần thêm lỗi; gửi lại thì "hub đã chọn" là hub-1 hay hub-2; hub-2 vẫn giữ chỗ cho thao tác đã chết | Sau X-19/X-20 tài khoản trỏ hub nào, chỗ giữ ở hub đích có được nhả, và gửi lại thì thêm vào hub nào? |
| R-19 / F-06 | :128, :247-248 | 2 Missing path (inference) | chặn | Xóa ở hub cũ làm tải đọc từ Google của hub cũ giảm 1; không có gì giữ chỗ ở hub cũ cho lần thêm lại | hub-1 30/30, chuyển chi@ đi, một lần tạo khác chiếm chỗ; thêm ở hub-2 lỗi, thêm lại vào hub-1 thành 31/30 hoặc lỗi | Trong lúc chuyển, chỗ ở hub cũ có được giữ tới khi alias được xác nhận ở hub đích? |
| R-19 chép dữ liệu | :128, :249, :326 | 2 Missing path | chặn | Không có luật khi chép mail, lịch, file lỗi sau khi địa chỉ đã ở hub đích | thêm ở hub-2 đạt, chép 2 file lỗi; alias ở trạng thái nào, trỏ hub nào | Chép lỗi sau khi địa chỉ đã chuyển thì alias ở trạng thái nào, trỏ hub nào, chạy lại chỉ chép phần thiếu? |
| R-21 retire | :130, :87 | 2 Missing path | chặn | Retire chuyển từng alias; một alias lỗi giữa chừng thì không nói hub ở enabled hay disabled | hub-5 có 3 alias, alias 2 lỗi và được thêm lại vào hub-5; hub-5 có thành disabled khi còn alias (trái R-11)? | Một alias lỗi trong retire thì hub-5 giữ enabled tới khi mọi alias đã chuyển, chạy lại tiếp từ alias lỗi? |
| R-16 đặt dấu | :125, :391-392 | 3 Contradiction | chặn | R-16 và AC-137 đặt dấu "không truy cập được" cho mọi lỗi trong một lượt chạy tay; SRC-12#L31 (Q6, chấp nhận ở SRC-12#L43) chỉ đặt dấu cho lỗi làm hub không đọc hay gửi được mail, lỗi Gmail API lặp ở 2 lượt liên tiếp, không cho lỗi Calendar, Drive hay lỗi một lượt | chỉ scope Drive của hub-1 lỗi khi chạy tay: R-16 đặt dấu, SRC-12#L31 không | Health check chạy tay có theo đúng tiêu chí đặt dấu của SRC-12#L31? |
| R-06 xung đột khi tạo mới | :115, :154, :394 | 3 Contradiction (SRC-12 vs SRC-1) | chặn | SRC-12#L23 nói luật thử lại khi xung đột áp cho cả tạo mới; SRC-1#L380 nói chỉ thử lại khi chuyển hub, mọi trường hợp khác thất bại và nêu bên giữ. R-06 và AC-139 theo SRC-1 nhưng trích SRC-12#L23 mà không ghi việc gạt phần đó | tạo hoa@ ngay sau khi hoa@ bị xóa khỏi hub-2: theo SRC-12 thử lại, theo R-06/AC-139 thất bại ngay | Xác nhận R-06 theo SRC-1#L380 (tạo mới thất bại ngay) và ghi rằng SRC-12#L23 bị gạt ở điểm này? |
| Change log 0.2.0 dòng 2 | :427 | 3 Contradiction (nội bộ) | không | Dòng còn ghi thêm ở hub đích trước, DF-11 và ngoại lệ đối soát; các dòng sau đảo lại | người đọc thấy hai thứ tự chuyển hub | Ghi rõ phần SRC-10 Q4 đã bị SRC-12 Q1 thay? |
| R-15 vs SRC-1 | :124 | 3 Contradiction (SRC-8 vs SRC-1) | không | SRC-1#L314 chỉ cho mạo danh hub và quản trị viên directory; R-15 theo SRC-8#L41 nhưng vẫn trích SRC-1#L314; không AC cho hộp thư đang chuyển đổi | mạo danh em.vo@ khi chuyển đổi | Xác nhận SRC-8#L41 gạt SRC-1#L314, thêm AC cho mạo danh khi chuyển đổi? |
| N-02 vs R-06/R-19 | :407, :115, :335 | 5 Ambiguity / 6 Weak AC | không | N-02 "khoảng 1 s" nhưng R-06 cho thử lại tới 10 phút; AC-80 không so với mục tiêu | thêm ở hub-2 đạt ở phút 9, địa chỉ bounce 9 phút, AC vẫn pass | Trần đo được của N-02 là bao nhiêu, vượt thì báo lỗi hay cảnh báo? |
| R-06 back-off send-as | :115, :357 | 5 Silent default | không | Sau back-off 0; 1,5; 3; 5 giây không rõ dừng hay tiếp tới 10 phút | lỗi kéo dài 20 s | Send-as dừng sau 4 lần hay thử tới 10 phút? |
| R-03 group của chính alias | :112, :268 | 5 Ambiguity (inference) | không | Không nói cách chứng minh group là của chính alias | group giang@ do người khác tạo với hub-1 là thành viên bị nhận nhầm | Chứng minh bằng bản ghi bước trước hay chỉ bằng thành viên? |
| R-13 ứng viên hub | :122 | 2 Missing path | không | Thêm hub không từ chối hộp thư kiểm tra hay hộp thư liên kết | thêm probe@ làm hub, thông báo bị chặn | Thêm hub có từ chối hai loại hộp thư đó? |
| R-08/R-10 "admin enabled" | :117, :119 | 5 Ambiguity | không | Alias có vai trò admin có tính là "admin enabled khác"? | admin duy nhất còn lại là alias được nâng quyền | Alias có vai trò admin có tính không? |
| R-04 "đang xử lý" | :113, :358 | 6 Weak AC | không | Không rõ tạo đồng thời khi hub còn nhiều chỗ có bị từ chối | hub 20/30 có một lần tạo đang chạy | Tạo đồng thời khi còn hơn một chỗ được phép? |
| Bảng R-11 | :166-171 | 6 Weak AC | không | Bảng không tính chỗ đang giữ của R-04 | hub 29 với một lần tạo đang chạy | Thêm điều kiện "tải + chỗ đang giữ < sức chứa"? |
| R-23 vs AC-02 | :132, :257 | 3 Contradiction (inference) | không | Lời gọi 403 của alias có ghi audit không | alias gọi P-02 | Lời gọi bị từ chối 403 có tạo bản ghi audit? |
| R-14 / AC-110 | :123, :365 | 6 Weak AC | không | Không có luật cho lượt 02:00 bị lỡ | app tắt 01:55-02:10 | Lượt lỡ có chạy bù, sai số bao nhiêu? |
| R-21 đề xuất hub | :130, :372 | 5 Ambiguity | không | Đề xuất có cộng các alias đã đề xuất trước trong cùng preview? | 20 alias đều đề xuất hub-A 10/30 | Preview có cộng dồn tải? |
| R-04 / R-08 khóa | :113, :117 | 7 Layer leak | không | "giao dịch có khóa" là cơ chế hiện thực | n/a | Chuyển sang DSN, giữ kết quả quan sát được? |
| R-02 hub không tồn tại | :111 | 6 Weak AC | không | Không AC cho hub không tồn tại | ID hub không có | Thêm AC? |

## Ba điểm hàng đầu

1. Chuyển hub lỗi không có trạng thái cuối xác định (X-19/X-20, chỗ ở hub cũ, chép lỗi, retire lỗi giữa chừng).
2. R-16 trái SRC-12#L31 về khi nào đặt dấu "không truy cập được".
3. SRC-12#L23 trái SRC-1#L380 về thử lại xung đột khi tạo mới; R-06 theo SRC-1 nhưng phải được chủ dự án xác nhận rõ.
