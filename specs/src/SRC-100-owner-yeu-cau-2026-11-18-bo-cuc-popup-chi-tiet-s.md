---
id: SRC-100
title: Owner yêu cầu 2026-11-18: bố cục popup chi tiết sự kiện và chế độ tối
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-18
from: owner
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-18
approved_hash: sha256:d6fa3ab55e268594d28c1c97
---
Yêu cầu của owner (2026-11-18), kèm ảnh popup chi tiết sự kiện "Test attach file" của app ở chế độ sáng và tối, và ảnh popup của Google Calendar làm mẫu:
"improve layout của popup.
dark mode, popup khá trùng với background"

Mô tả ảnh mẫu Google Calendar (Claude ghi lại từ ảnh): thanh trên có biểu tượng sửa, xóa, thêm, đóng; tiêu đề lớn "Test attach file" và dòng "Thursday, November 19 · 2:30 – 3:30pm"; mỗi dòng có biểu tượng bên trái: "Join with Google Meet" kèm meet.google.com/iik-cozj-jmf, "Join by phone" kèm số và PIN, địa điểm, "2 guests / 1 yes / 1 awaiting" với người tổ chức và khách, mô tả "tét attach file in drive", chip tệp "InApps_Leaders…", nhắc trước 10 phút, tên lịch; chân popup "Going?" với Yes, No, Maybe.

Q1. Bố cục popup chi tiết sự kiện theo mẫu Google Calendar. Giữ các phần nào theo thứ tự?
A1. Như Google Calendar: thanh trên: nút Sửa, Hủy (khi là người tổ chức), Đóng (✕). Tiêu đề lớn + ngày giờ. Từng dòng có biểu tượng: Meet (nút Tham gia + mã, số quay số/PIN), địa điểm, khách (người tổ chức + danh sách, số đã trả lời), mô tả, chip tệp. Chân popup: "Tham gia?" với Yes / No / Maybe.

Q2. Chế độ tối: popup khác nền thế nào?
A2. Nền sáng hơn + viền + bóng: popup dùng một màu nền nổi sáng hơn surface (đề xuất #2a2b2b), viền #3a3b3b và bóng đậm, lớp phủ phía sau tối hơn. Áp cho mọi hộp thoại ở chế độ tối.

Q3. Làm mockup trước để owner xem bằng mắt rồi mới sửa spec và code?
A3. Làm thẳng: soạn spec và code theo lựa chọn trên.
