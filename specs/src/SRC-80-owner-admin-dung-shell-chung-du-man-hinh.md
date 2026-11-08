---
id: SRC-80
title: Owner: admin dùng shell chung, đủ màn hình
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-08
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-08
approved_hash: sha256:a110c0b6a1587b57c25ff77f
---
Owner (HoaNguyen), 2026-11-08, chat, chọn phần tử trang /admin trên staging:

khá nhiều tính năng về admin nhưng UI không thể hiện đủ các features đã làm + UI/UX không thống nhất

Khi được hỏi làm lại UI admin theo hướng nào (shell chung và đủ màn hình, hay chỉ shell chung trước), owner chọn:

Shell chung, đủ màn hình

Claude đề xuất (2026-11-08): admin vào cùng shell với Mail, Calendar, Drive (rail có icon "Quản trị", cột menu 7 mục theo thứ tự: Tài khoản; Hub; Nâng cấp alias; Chuyển nhân viên thành alias; Thông báo; Đối soát; Nhật ký audit). Thêm vào Tài khoản: tạo admin, cấp hoặc gỡ quyền admin, xem bước tạo alias và thử lại. Thêm vào Hub: tắt hoặc bật hub, sửa sức chứa, kiểm delegation. Nâng cấp alias: xem trước, chạy, hoàn tác. Chuyển nhân viên thành alias: xem trước, chạy, xóa tài khoản cũ. Thông báo: gửi tới mọi alias, gửi lại cho alias lỗi. Đối soát: xem chênh lệch, chạy lại, đánh dấu đã xem. Chưa làm: chuyển hub, retire hub (API trả 501 trong MVP), nhập hộp thư và trả về hộp thư (route chưa bật), lịch sử bảo mật của người khác (SPEC-1/R-17 cấm). Chữ: Claude soạn chữ tiếng Việt và tiếng Anh cho mọi màn hình mới ngay trong revision SPEC-6; owner đọc trong diff và duyệt một lần.

Owner trả lời:

Theo đề xuất

Claude hỏi tiếp (2026-11-08): (1) Hộp thoại xóa tài khoản cũ sau chuyển đổi: đề xuất màn hình gọi xóa chưa xác nhận, hiện chữ máy chủ trả về, bấm xác nhận thì gửi lại kèm xác nhận. (2) Gửi lại cho alias lỗi: đề xuất N trong "Gửi <tiêu đề> tới N alias?" là số alias lỗi của lần gửi đó còn đang bật.

Owner trả lời:

As proposed

Claude đề xuất tiếp (2026-11-08), 17 điểm của SPEC-6 3.0.0: (ASM-11) /admin và icon "Quản trị" chuyển thẳng tới Tài khoản, bỏ trang chủ thẻ. (ASM-12) đường dẫn /admin/upgrades, /admin/conversions, /admin/announcements, /admin/reconciliation. (ASM-13) "Tắt hub" có hộp thoại xác nhận, "Bật hub" gửi ngay. (ASM-14) hỏi lại job và đợt gửi mỗi 2 giây; 5 lỗi liên tiếp thì ngừng và hiện banner "Thử lại"; không tìm thấy thì ngừng ngay. (ASM-15) giữ mã job hay đợt gửi trong địa chỉ trang để quay lại hay tải lại thì khôi phục tiến độ và các nút. (ASM-16) "Hoàn tác" ở dòng đã ở dạng group của xem trước và dòng đã nâng cấp của kết quả, luôn qua xác nhận. (ASM-17) thời gian không nhận thư hiện bằng giây, làm tròn lên. (ASM-18) một ô chọn chấp nhận bỏ mọi thư đã liệt kê. (ASM-19) tiếng Việt hiện nguyên câu server; tiếng Anh giao diện tự ghép "Send <subject> to N aliases?". (ASM-20) từ chối hộp thư liên kết đến sau khi bấm "Xác nhận gửi", về trang soạn, không thư nào gửi. (ASM-21) chưa đăng nhập hay hết phiên thì về đăng nhập rồi quay lại đúng trang. (ASM-22) "Xem thêm" của audit hiện khi lần tải trả đủ 50; tải ra 0 thì nút biến mất. (ASM-23) "Xem trước" chuyển đổi khóa tới khi có địa chỉ và hub; không hub còn chỗ thì ghi "Không có hub nào còn chỗ.". (ASM-24) kiểm delegation không có giải thích hiện "—"; 0 kết quả hiện "Không có kết quả kiểm nào.". (ASM-25) ô sức chứa chỉ nhận chữ số 1 đến 30; bằng giá trị hiện tại thì "Lưu" khóa. (ASM-26) hai admin được gửi thông báo cùng lúc, mỗi admin một đợt; đổi câu ANNOUNCEMENT_IN_PROGRESS. (ASM-27) nút "Kiểm delegation" hiện ở mọi trạng thái trang Hub trừ đang tải.

Owner trả lời:

Accept all
