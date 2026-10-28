# Phân loại lát 15/11 và phần làm sau

Căn cứ: SRC-22 A4 (L19-L22): lát 15/11 = lõi Accounts và Mail (đăng nhập và mật khẩu, tạo và xóa alias, mail gồm danh sách, mở, gửi, xóa, tìm kiếm, cùng pipeline và health check cơ bản); LATER = chuyển hub, retire, chuyển đổi, nâng cấp, thông báo hàng loạt, nhập thư cũ. SRC-6#L23/L24: Accounts và Mail trước, Calendar và Drive sau. Thêm điều kiện của chính lần ra mắt: 60 alias hiện có phải chạy được, nên chuyển tài khoản, hub và trạng thái mail từ app cũ (SPEC-1/R-20, SPEC-2/R-22, SPEC-3/R-31) thuộc lát.

Dữ liệu máy đọc: `audit/slice-15-11.json`. Tệp này chỉ đọc từ specs/, không sửa gì dưới specs/ hay .skyline/.

## 0. Tổng kết

| | SLICE | LATER |
| --- | --- | --- |
| Rule SPEC-1 (21) | 21 | 0 |
| Rule SPEC-2 (23) | 17 | 6 |
| Rule SPEC-3 (32) | 29 | 3 |
| Rule SPEC-4 (24) | 23 | 1 |
| Tổng rule (100) | 90 | 10 |
| AC SPEC-1 (108) | 108 | 0 |
| AC SPEC-2 (155) | 99 | 56 |
| AC SPEC-3 (133) | 115 | 18 |
| AC SPEC-4 (148) | 137 | 11 |
| Task PLAN-1 (49) | 49 | 0 |
| Task PLAN-2 (27) | 27 | 0 |
| Task PLAN-3 (50) | 32 | 18 |
| Task PLAN-4 (60) | 53 | 7 |
| Task PLAN-5 (50) | 44 | 6 |
| Tổng task (236) | 205 | 31 |

Quy tắc phân loại AC: AC là LATER khi mọi mục trong cột Covers đều LATER; AC trộn thì xét theo nội dung (mục 4). Quy tắc task: xét theo các AC task nêu; task không nêu AC thì xét theo mục DSN (RZ theo lớp của rule, API, DM, CMP theo tính năng).

## 1. Rule theo SPEC

### SPEC-1 (21 rule, tất cả SLICE)

| Rule | Lớp | Lý do |
| --- | --- | --- |
| R-01 | SLICE | Đăng nhập bằng địa chỉ và mật khẩu: A4 "đăng nhập và mật khẩu" |
| R-02 | SLICE | Địa chỉ không tồn tại và mật khẩu sai cho cùng phản hồi |
| R-03 | SLICE | Mật khẩu chỉ lưu dạng băm chậm có salt |
| R-04 | SLICE | Chính sách mật khẩu dùng chung ở server |
| R-05 | SLICE | Phiên hết hạn theo tuổi, kiểm mọi request |
| R-06 | SLICE | Mọi endpoint cần phiên, trừ danh sách công khai (gồm health và Gmail push) |
| R-07 | SLICE | Chỉ token do app cấp mới là phiên |
| R-08 | SLICE | Alias không có hub dùng được bị từ chối; cần để Mail chạy đúng (xem mục 3) |
| R-09 | SLICE | Đăng xuất thu hồi phiên |
| R-10 | SLICE | Đổi mật khẩu, tắt tài khoản, xóa alias kết thúc phiên (vế retire hub là phần LATER nhỏ) |
| R-11 | SLICE | Tự đổi mật khẩu |
| R-12 | SLICE | Khóa tạm theo tài khoản và nguồn |
| R-13 | SLICE | Gợi ý "liên hệ admin", không đặt lại qua email |
| R-14 | SLICE | Admin đặt mật khẩu tạm: đường duy nhất lấy lại mật khẩu (R-13) cho 60 alias |
| R-15 | SLICE | Thông báo đặt lại và lịch sử bảo mật, dấu vết của R-14 (BRIEF-1/G-06) |
| R-16 | SLICE | Vai trò kiểm ở server |
| R-17 | SLICE (phán đoán) | Cấp và thu hồi admin: không nằm trong danh sách LATER; có thể hoãn (xem mục 3) |
| R-18 | SLICE | Cập nhật một thuộc tính không đổi thuộc tính khác |
| R-19 | SLICE | Audit đăng nhập, khóa, đổi mật khẩu, đổi vai trò |
| R-20 | SLICE | Chuyển tài khoản và mã băm từ app cũ: bắt buộc cho 60 alias |
| R-21 | SLICE | Phiên chỉ tạo khi mật khẩu vẫn là mật khẩu hiện tại |

### SPEC-2 (23 rule: 17 SLICE, 6 LATER)

| Rule | Lớp | Lý do |
| --- | --- | --- |
| R-01 | SLICE | Admin liệt kê tài khoản |
| R-02 | SLICE | Kiểm đầu vào khi tạo tài khoản: A4 "tạo alias" |
| R-03 | SLICE | Kiểm directory Google trước khi tạo |
| R-04 | SLICE | Một thao tác tạo alias, gửi lại; các vế chuyển hub, retire, chuyển đổi trong rule là phần LATER nhỏ |
| R-05 | SLICE | Mỗi alias là một Google Group với hub là thành viên duy nhất |
| R-06 | SLICE | Bước cấp phát chỉ xong khi đọc lại từ Google trong 10 phút; vế thử lại khi chuyển hub là LATER nhỏ |
| R-07 | SLICE | Hai thư thử ready |
| R-08 | SLICE | Xóa alias có xác nhận, dọn Google: A4 "xóa alias" |
| R-09 | SLICE | Gỡ mọi tài nguyên Google khi xóa |
| R-10 | SLICE (phán đoán) | Tắt và bật lại login; cần cho alias migrated_disabled (R-22) |
| R-11 | SLICE | Mỗi alias một hub enabled; cờ retiring là phần LATER nhỏ |
| R-12 | SLICE | Sức chứa đọc từ Google lúc quyết định |
| R-13 | SLICE (phán đoán) | Thêm, tắt, bật lại hub, sửa sức chứa; hub được chuyển từ app cũ, 60 alias cần từ 2 hub |
| R-14 | LATER (phán đoán) | Báo cáo đối soát hub không thuộc lõi A4 và quyết định sức chứa không phụ thuộc nó |
| R-15 | SLICE | Một service identity, mạo danh có danh sách cho phép |
| R-16 | SLICE | Health check delegation: "health check cơ bản" của A4 |
| R-17 | LATER | Thông báo hàng loạt tới mọi alias: A4 "thông báo hàng loạt" |
| R-18 | LATER | Chuyển hộp thư nhân viên thành alias và ngược lại: A4 "chuyển đổi" |
| R-19 | LATER | Chuyển alias giữa các hub: A4 "chuyển hub" |
| R-20 | LATER | Nâng cấp plain alias lên group: A4 "nâng cấp" |
| R-21 | LATER (phán đoán) | Thay đổi hàng loạt, retire hub: A4 "retire"; vế preview dùng cho công cụ chuyển dữ liệu (R-22) vẫn cần trong lát |
| R-22 | SLICE | Chuyển hub, alias và cấu hình hub từ app cũ: bắt buộc cho 60 alias |
| R-23 | SLICE | Audit mọi thao tác admin của lát; audit cho thao tác LATER đi cùng chúng |

### SPEC-3 (32 rule: 29 SLICE, 3 LATER)

| Rule | Lớp | Lý do |
| --- | --- | --- |
| R-01 | SLICE | Thư thuộc alias khi có địa chỉ trong To, Cc, Delivered-To hoặc hub đã gửi |
| R-02 | SLICE | So khớp địa chỉ theo từng địa chỉ đã tách |
| R-03 | SLICE | Truy vấn dựng ở server từ alias và năm view cố định |
| R-04 | SLICE | Id thư không thuộc alias trả 404 |
| R-05 | SLICE | Danh sách và hội thoại chỉ dựng từ thư của alias |
| R-06 | SLICE | Trạng thái đọc, spam, xóa theo từng alias |
| R-07 | SLICE | Inbox, mỗi trang 20: A4 "mail danh sách" |
| R-08 | SLICE | Sent |
| R-09 | SLICE | Mở hội thoại: A4 "mở" |
| R-10 | SLICE | Soạn và gửi, gửi đúng một thư: A4 "gửi" |
| R-11 | SLICE | From và Reply-To là alias, không phải hub |
| R-12 | SLICE (phán đoán) | Cc và Bcc: một phần của gửi |
| R-13 | SLICE | Trả lời |
| R-14 | SLICE | Reply all |
| R-15 | SLICE (phán đoán) | Chuyển tiếp: một phần của gửi |
| R-16 | SLICE | Mở hội thoại đánh dấu đã đọc |
| R-17 | SLICE | Xóa, Undo, Restore: A4 "xóa" |
| R-18 | SLICE (phán đoán) | View Spam: view cố định của danh sách |
| R-19 | SLICE (phán đoán) | Đính kèm khi soạn, gửi: một phần của gửi |
| R-20 | SLICE (phán đoán) | Liệt kê và tải đính kèm: một phần của mở thư |
| R-21 | SLICE | Chọn nội dung thư hiển thị |
| R-22 | SLICE | Làm sạch HTML |
| R-23 | SLICE (phán đoán) | Giữ xuống dòng, link; chỉ vế mở link Drive trong trình xem Drive thuộc pha Drive |
| R-24 | SLICE | Từ chối ký tự điều khiển, thư đúng định dạng |
| R-25 | SLICE | Tìm thư: A4 "tìm kiếm" |
| R-26 | LATER | Chép mail hộp thư nhân viên vào hub: A4 "nhập thư cũ" |
| R-27 | LATER | Chép chạy lại được, cutover, xóa tài khoản cũ: A4 "nhập thư cũ" |
| R-28 | SLICE (phán đoán) | Kiểm DNS trước khi alias ready (điều kiện thêm của SPEC-2/R-07) |
| R-29 | SLICE | Admin không dùng mail, log không có nội dung mail |
| R-30 | SLICE | Thời gian tải Inbox và mở thư (N-01, N-02) |
| R-31 | SLICE | Khởi tạo trạng thái từng alias từ label Gmail khi chuyển từ app cũ: bắt buộc cho 60 alias |
| R-32 | LATER | Alias trở lại hộp thư thật: A4 "chuyển đổi" |

### SPEC-4 (24 rule: 23 SLICE, 1 LATER)

| Rule | Lớp | Lý do |
| --- | --- | --- |
| R-01 | SLICE | Staging tách production: A4 "pipeline" |
| R-02 | SLICE | Pipeline build một artifact, staging rồi production, kiểm live |
| R-03 | SLICE (phán đoán) | Rollback một bước: phần của pipeline (CMP-17) |
| R-04 | SLICE | Cấu hình theo môi trường, feature switch |
| R-05 | SLICE | Bí mật trong kho bí mật |
| R-06 | SLICE | Truy cập Google không key, kiểm scope: nền cho health check |
| R-07 | SLICE (phán đoán) | Sao lưu và khôi phục: an toàn khi chạy với 60 tài khoản thật |
| R-08 | SLICE | Giới hạn kích thước; vế Drive là LATER ở mức AC (AC-23, AC-24) |
| R-09 | SLICE | Hiệu năng đăng nhập, Inbox, mở thư; lịch và Drive thuộc pha sau |
| R-10 | SLICE (phán đoán) | Sẵn sàng đăng nhập và mail; báo bảo trì bằng tay vì SPEC-2/R-17 là LATER |
| R-11 | SLICE | Sự cố một hub chỉ ảnh hưởng người liên quan |
| R-12 | SLICE | Health check theo lịch: "health check cơ bản" |
| R-13 | SLICE | HTTPS, CORS |
| R-14 | SLICE | Cô lập alias trả 404; đối tượng Drive thuộc pha sau |
| R-15 | SLICE | Hiển thị an toàn |
| R-16 | SLICE | Quyền tối thiểu cho từng danh tính |
| R-17 | SLICE | Log có cấu trúc, lỗi chuẩn |
| R-18 | SLICE | Audit của feature switch, xem và xóa sau 1 năm |
| R-19 | SLICE | UTF-8 và RFC 2047 cho mail; thời gian lịch là LATER (AC-56) |
| R-20 | SLICE | Trình duyệt; vế lịch và Drive LATER (AC-106) |
| R-21 | SLICE | Unit test mỗi push, regression test |
| R-22 | SLICE | Smoke test staging với Google thật |
| R-23 | LATER (phán đoán) | Công tắc mail mời làm bằng chứng (BRIEF-1/C-53) thuộc chia sẻ, pha Calendar và Drive |
| R-24 | SLICE (phán đoán) | Cảnh báo CPU và bộ nhớ: giám sát cơ bản |

## 2. Task theo PLAN

PLAN-1 (49) và PLAN-2 (27): tất cả SLICE. Ranh giới ở PLAN-3 theo A4, khác ranh giới PLAN-3 tự ghi (TK-01..TK-26); xem mục 3.

### Task LATER (31)

| Task | Lý do |
| --- | --- |
| PLAN-3/TK-21 | Thông báo admin, kiểm đầu vào (SPEC-2/R-17) |
| PLAN-3/TK-22 | Hộp thư liên kết của admin, chỉ dùng cho thông báo (R-17) |
| PLAN-3/TK-23 | Gửi thông báo |
| PLAN-3/TK-25 | Màn hình thông báo admin |
| PLAN-3/TK-32 | Báo cáo đối soát (R-14) |
| PLAN-3/TK-33 | Xác nhận chênh lệch đối soát |
| PLAN-3/TK-34 | Lịch 02:00 cho đối soát (R-14); phần health delegation hằng ngày đã có ở PLAN-5/TK-06 |
| PLAN-3/TK-39 | Chuyển alias giữa các hub (R-19); xem ngoại lệ AC-37 |
| PLAN-3/TK-40 | Chuyển hub, thử lại xung đột |
| PLAN-3/TK-41 | Chuyển hub, đường lỗi |
| PLAN-3/TK-42 | Chuyển hub, chép dữ liệu lỗi |
| PLAN-3/TK-43 | Retire hub, kế hoạch (R-21) |
| PLAN-3/TK-44 | Retire hub, lỗi giữa chừng; xem ngoại lệ AC-145 |
| PLAN-3/TK-45 | Chuyển hộp thư nhân viên thành alias (R-18) |
| PLAN-3/TK-46 | Chuyển đổi ngược |
| PLAN-3/TK-47 | Nâng cấp plain alias (R-20) |
| PLAN-3/TK-49 | Màn hình hàng loạt |
| PLAN-3/TK-50 | Chạy thật chuyển hub, chuyển đổi, nâng cấp, retire |
| PLAN-4/TK-50 | Chạy thử chép hộp thư nhân viên (R-26) |
| PLAN-4/TK-51 | Chép thật |
| PLAN-4/TK-52 | Chép chạy lại không trùng (R-27) |
| PLAN-4/TK-53 | Cutover địa chỉ |
| PLAN-4/TK-54 | Xóa tài khoản cũ |
| PLAN-4/TK-55 | Alias trở lại hộp thư thật, phần chép (R-32) |
| PLAN-4/TK-56 | Alias trở lại hộp thư thật, thứ tự bước |
| PLAN-5/TK-16 | Lệnh ops invite-proof-switch (R-23) |
| PLAN-5/TK-17 | Audit đổi công tắc |
| PLAN-5/TK-18 | Đọc công tắc từ SSM, không ghi đè |
| PLAN-5/TK-21 | Đối soát sau khôi phục, dùng báo cáo của SPEC-2/R-14 (Depends không nêu PLAN-3/TK-32) |
| PLAN-5/TK-32 | Giờ công ty cho thời gian lịch |
| PLAN-5/TK-40 | CHỜ pha Calendar và Drive |

### Task SLICE (205)

- PLAN-1: TK-01..TK-49 (49)
- PLAN-2: TK-01..TK-27 (27)
- PLAN-3: TK-01..TK-20, TK-24, TK-26..TK-31, TK-35..TK-38, TK-48 (32)
- PLAN-4: TK-01..TK-49, TK-57..TK-60 (53)
- PLAN-5: TK-01..TK-15, TK-19, TK-20, TK-22..TK-31, TK-33..TK-39, TK-41..TK-50 (44)

Task SLICE có phần LATER nhỏ bên trong (giữ SLICE vì còn AC hay cột DSN của lát): PLAN-1/TK-15, TK-19, TK-20 (bảng và cột cho announcement, reconciliation_run, import_run, retiring, disabled_before_move); PLAN-3/TK-02 (khóa LINKED_MAILBOXES), TK-10 (kind move_source), TK-48 (ma trận quyền AC-02, xem mục 3); PLAN-4/TK-04; PLAN-5/TK-19, TK-35, TK-36.

## 3. Task SLICE phụ thuộc task LATER (xung đột)

Có 3 task, 8 cặp. Cách xử lý là sửa cột Depends hoặc tách phạm vi cho lát; không sửa PLAN ở đây.

| Task SLICE | Phụ thuộc task LATER | Cách xử lý |
| --- | --- | --- |
| PLAN-3/TK-24 (màn hình admin tài khoản) | PLAN-3/TK-22 | Bỏ TK-22 khỏi Depends cho lát; hộp thư liên kết không hiện và không sửa trong lát |
| PLAN-3/TK-48 (ma trận quyền, SPEC-2/AC-02 phủ P-01..P-14) | PLAN-3/TK-23, TK-33, TK-39, TK-43, TK-45, TK-47 | Bản lát chỉ phủ P-01..P-06 và P-12, phụ thuộc TK-01, 04, 15, 19, 27, 30; phần còn lại đi cùng task LATER |
| PLAN-5/TK-19 (app không có chức năng vận hành, AC-38, AC-112) | PLAN-5/TK-16 | Bản lát kiểm P-03..P-06; phần công tắc mời mail (R-23, AC-127) đi cùng TK-16 |

Ngược lại, hai AC của lát chỉ nằm trong task LATER: SPEC-2/AC-37 (chỉ ở PLAN-3/TK-39) và SPEC-2/AC-145 (chỉ ở PLAN-3/TK-44). Đã đặt hai task đó LATER (ngoại lệ của quy tắc "task phủ AC nào của lát thì SLICE" vì AC chỉ là phần phụ trong task). Cần chuyển AC-37 sang PLAN-3/TK-19 hoặc TK-04, AC-145 sang PLAN-3/TK-36 hoặc TK-37.

Khác biệt với ranh giới PLAN tự ghi: PLAN-3 coi TK-01..TK-26 là lát 15/11, gồm TK-21..TK-25 (thông báo admin) mà A4 xếp LATER; PLAN-3/TK-32..34 (đối soát) và PLAN-4/TK-57, TK-58 (chuyển trạng thái mail, kiểm DNS) PLAN xếp sau lát đầu nhưng ở đây là SLICE (TK-32..34 là LATER, TK-57/58 SLICE).

## 4. Các quyết định mang tính phán đoán

Những chỗ dễ đổi nhất nếu owner nghĩ khác (kèm hệ quả):

1. SPEC-2/R-14 (đối soát) LATER. Nếu SLICE: PLAN-3/TK-32, 33, 34 và PLAN-5/TK-21 chuyển sang SLICE.
2. SPEC-2/R-21 LATER nhưng R-22 dùng preview của R-21: vế preview, chạy lại an toàn, kết quả từng mục cần có ở PLAN-3/TK-36.
3. SPEC-1/R-17 (cấp, thu hồi admin) SLICE; có thể hoãn: PLAN-2/TK-16 và các AC của nó.
4. SPEC-2/R-10, R-13 SLICE vì alias migrated_disabled cần bật tay, hub được chuyển và cần thêm hub; retire là LATER.
5. SPEC-3/R-26, R-27, R-32 LATER; nhưng view Imported và R-31 SLICE vì thư SPAM, TRASH cũ khi chuyển từ app cũ vào Imported (SPEC-3/AC-66, 85, 121).
6. SPEC-3/R-28 (DNS) SLICE vì là điều kiện ready của alias; PLAN-4 xếp sau lát đầu (TK-58).
7. SPEC-3/R-17..R-20, R-12, R-15 (Undo, Spam, đính kèm, Cc/Bcc, forward) SLICE như các phần của danh sách, gửi, xóa; R-23 chỉ vế Drive thuộc pha sau.
8. SPEC-4/R-23 (công tắc mời mail) LATER vì gắn với chia sẻ ở pha Calendar và Drive; PLAN-5/TK-16..18 LATER.
9. SPEC-4/R-03, R-07, R-24 (rollback, sao lưu, cảnh báo CPU/RAM) SLICE vì an toàn khi chạy thật; nếu LATER thì PLAN-1/TK-32, 44 và PLAN-5/TK-03, 04, 13, 14, 15, 20, 49, 50 chuyển sang LATER.
10. SPEC-4/R-08, R-09, R-10, R-12, R-14, R-19, R-20 là rule trộn với Calendar và Drive: giữ SLICE, đặt LATER ở mức AC (SPEC-4/AC-23, 24, 42, 56, 106; PLAN-5/TK-32, TK-40).
11. SPEC-4/R-10: báo trước bảo trì 24 giờ vốn dùng thông báo hàng loạt (LATER); trong lát gửi tay, PLAN-5/TK-46 giữ SLICE.
12. SPEC-4/AC-94 LATER vì chạy báo cáo đối soát sau khôi phục.
13. AC trộn slice và later: SPEC-2/AC-02, AC-120, AC-145, SPEC-3/AC-66, AC-85, AC-121, SPEC-4/AC-38 SLICE; các AC SPEC-2 AC-77, 85, 95, 111, 112, 113, 140, 141, 144, 149, 150, 151, 153, 155 và SPEC-3 AC-54, 114, 115, 134, 135 đặt LATER theo nội dung dù Covers có một rule của lát (rule đó chỉ là phụ).
14. Hai task đặt LATER trái quy tắc "phủ AC lát thì SLICE": PLAN-3/TK-39 (AC-37) và PLAN-3/TK-44 (AC-145), xem mục 3. PLAN-3/TK-34 LATER vì AC của nó là lịch đối soát.
15. Task xét theo AC lệch với xét theo DSN: PLAN-3/TK-22, 34, 39, 40; PLAN-5/TK-17, 18, 21, 32, 40; tất cả theo AC (LATER).
