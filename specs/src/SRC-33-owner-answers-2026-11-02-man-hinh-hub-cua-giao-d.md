---
id: SRC-33
title: Owner answers 2026-11-02 màn hình hub của giao diện quản trị
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-02
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-02
approved_hash: sha256:c6cc09a862ca6132551cdf8d
---
Owner answers, 2026-11-02 (owner: HoaNguyen), về màn hình hub của giao diện quản trị

Q1: Ghi chú MVP ngày 01/11 nói admin vẫn giữ "thêm hub", nhưng SPEC-6 mục 11 xếp "Hub" vào phần nâng cao đã hoãn (dẫn SRC-30#L16, dòng đó chỉ có chữ "Làm admin") và SPEC-6 chưa có màn hình hub. Nếu muốn làm màn hình hub (PLAN-3/TK-31) thì cần sửa SPEC-6 bằng flow change (SRC mới, revision, owner duyệt) rồi mới code. (Đề xuất: làm theo hướng đó.)
A1: theo đề xuất

Q2: Phạm vi màn hình hub: (a) chỉ danh sách và thêm hub (ghi chú MVP 01/11 chỉ nêu "thêm hub"); (b) đủ bốn việc gồm tắt, bật lại, sửa sức chứa. Cột "Tải" là tải đọc từ Google (SPEC-2/R-12). Lỗi thêm hub: nguyên văn lời giải thích của API cho lỗi mạo danh, một câu chung cho lỗi khác, khóa nút khi ô trống. Form thêm hub luôn hiện (trừ lúc tải lần đầu), sau khi thêm thành công danh sách tải lại tại chỗ, hub đang ngừng và không truy cập được chưa có dấu riêng. (Đề xuất: (a) và các lựa chọn trên.)
A2: làm hết task của MVP. cần suyệt thì báo tôi
Ghi chú của Claude: A2 không nêu rõ từng lựa chọn; Claude làm theo các đề xuất ở Q2 và để owner xác nhận hoặc đổi khi duyệt SPEC-6.

Q3: Chọn phạm vi màn hình hub: (a) chỉ danh sách và thêm hub; (b) thêm tắt, bật lại, sửa sức chứa. Đề xuất (a), kèm các lựa chọn: cột Tải là số địa chỉ Google đang chuyển về hub; hub xếp theo thứ tự thêm, không phân trang; hub đã tắt vẫn có trong danh sách; mọi hàng không có nút; hub đang ngừng và hub không truy cập được chưa có dấu riêng; form thêm hub hiện ở trạng thái có hub, rỗng và lỗi, không hiện khi đang tải; nút Thêm hub khóa khi ô trống hoặc chỉ có dấu cách và khi đang gửi; địa chỉ gửi đi đã bỏ dấu cách đầu cuối, danh sách hiện địa chỉ theo API; thêm thành công thì danh sách quay về skeleton rồi hiện lại; lỗi mạo danh hiện nguyên văn lời giải thích của API, lỗi đã là hub, là quản trị viên directory, không phải user có licence mỗi lỗi một câu riêng, lỗi khác một câu chung, lỗi mạng hoặc máy chủ một câu "hãy thử lại"; thêm hub sinh sự kiện audit hiện nhãn "Sự kiện khác" ở MVP; hoãn tắt, bật lại, sửa sức chứa, retire, chuyển hub, đối soát hub, nhập hộp thư, thông báo toàn hệ thống.
A3: theo đề xuất
Ghi chú của Claude: Q3 thay Q2 ở hai điểm: sau khi thêm hub thành công danh sách quay về skeleton (không tải lại tại chỗ), và form thêm hub không hiện khi đang tải. Q3 liệt kê hành vi, không nêu từng chữ; chữ là đề xuất ở SPEC-6/ASM-03.
