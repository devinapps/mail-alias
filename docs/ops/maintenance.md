# Sổ tay bảo trì có kế hoạch

Theo SPEC-4/R-10 và DSN-1/RZ-86. Bảo trì có kế hoạch là quy trình vận hành; app không có chức năng xếp lịch. Thời gian bảo trì không được trừ khi tính độ sẵn sàng (xem `tools/availability`).

## Điều kiện của R-10

- Báo trước ít nhất 24 giờ bằng thông báo tới mọi alias theo SPEC-2/R-17.
- Toàn bộ thời gian bảo trì nằm ngoài 08:00–18:00 giờ Việt Nam các ngày làm việc: được bắt đầu từ 18:00 và phải kết thúc trước hoặc đúng 08:00.
- Ngày làm việc là thứ Hai đến thứ Sáu, trừ ngày lễ Việt Nam. Thứ Bảy, Chủ nhật và ngày lễ được bảo trì cả ngày.
- Ngày lễ Việt Nam gồm ngày nghỉ bù và các ngày nghỉ Tết, theo lịch nghỉ chính thức nhà nước công bố hằng năm.

## Danh sách ngày lễ

Vận hành giữ một tệp JSON là mảng ngày `"YYYY-MM-DD"` (giờ Việt Nam), ví dụ `["2026-09-02", "2027-02-08"]`. Mỗi năm, khi nhà nước công bố lịch nghỉ chính thức, cập nhật tệp với mọi ngày nghỉ, gồm ngày nghỉ bù và các ngày nghỉ Tết. Công cụ không mã hóa sẵn ngày nào.

## Checklist

1. Chọn khung giờ đạt điều kiện trên.
2. Ghi `window.json`: `{ "start": "<ISO>", "end": "<ISO>", "noticeSentAt": "<ISO lúc gửi thông báo>" }`.
3. Gửi thông báo (mục dưới), ghi đúng thời điểm gửi vào `noticeSentAt`.
4. Chạy `node tools/maintenance/check-window.mjs window.json holidays.json`. Exit 0 là đạt; exit 1 kèm `violations`:
   - `notice`: báo trước dưới 24 giờ, dời lịch bảo trì.
   - `working-hours`: có phần nằm trong 08:00–18:00 ngày làm việc, chọn khung khác.
5. Chỉ bắt đầu bảo trì khi kết quả đạt; kết thúc đúng giờ đã báo.

## Gửi thông báo theo SPEC-2/R-17

1. Admin đăng nhập app, mở màn hình gửi thông báo tới mọi alias.
2. Nhập tiêu đề (không rỗng, không có CR hoặc LF) và nội dung gồm giờ bắt đầu, giờ kết thúc (giờ Việt Nam) và chức năng bị ảnh hưởng.
3. Xác nhận ở hộp thoại "Gửi <tiêu đề> tới N alias?".
4. Xem tổng, số đã gửi và lỗi theo alias; nếu có lỗi, bấm "gửi lại cho các alias lỗi". Thư tóm tắt về hộp thư liên kết của admin là bằng chứng thời điểm gửi.
5. Admin phải có hộp thư liên kết gửi được (đặt trong cấu hình môi trường); nếu không, app từ chối gửi và không dùng địa chỉ hub thay.
