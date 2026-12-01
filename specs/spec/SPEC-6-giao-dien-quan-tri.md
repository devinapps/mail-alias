---
id: SPEC-6
title: Giao diện quản trị
version: 3.2.0
status: approved
owner: HoaNguyen
flow: feature
depth: full
risk: high
review: specs/review/SPEC-6-3.2.0.md
parent: []
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-01
approved_hash: sha256:5d93a14cdcc7b017e0695b37
---

# SPEC-6: Giao diện quản trị

<!-- Skyline SPEC (feature flow, full). Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). -->

## 1. Scope

Owner yêu cầu xem và làm giao diện phần admin (SRC-30#L16), theo design system Mail Alias đã duyệt (màu, font và token như bản 1.3 trước đó; SRC-149#L15, SRC-149#L33). Từ bản 3.0.0, owner thấy UI admin không thể hiện đủ các tính năng đã làm và không thống nhất với phần còn lại (SRC-80#L17), và chọn "Shell chung, đủ màn hình" (SRC-80#L21) theo đề xuất của Claude (SRC-80#L23, SRC-80#L27): các trang quản trị nằm trong cùng shell với Mail, Calendar và Drive (cột icon, cột menu, thanh phiên; SRC-72#L29, SRC-72#L31, SRC-72#L43, SRC-72#L45), rail có icon "Quản trị" và cột menu có bảy mục (SRC-80#L23). SPEC này nói giao diện của: trang Tài khoản (danh sách, lọc, phân trang, tạo alias, tạo admin, chi tiết, xóa, tắt hoặc bật login, đặt lại mật khẩu theo SRC-36#L17, cấp hoặc thu hồi vai trò admin, xem bước tạo alias và thử lại); trang Hub (danh sách với tải và sức chứa, thêm hub theo SRC-33#L18 và SRC-33#L25; tắt hoặc bật hub, sửa sức chứa, kiểm delegation theo SRC-80#L23); trang Nâng cấp alias (xem trước, chạy, hoàn tác); trang Chuyển nhân viên thành alias (xem trước, chạy, xóa tài khoản cũ); trang Thông báo (gửi tới mọi alias, gửi lại cho alias lỗi); trang Đối soát (xem chênh lệch, chạy lại, đánh dấu đã xem); và trang Nhật ký audit (SRC-80#L23). Hành vi của các màn hình giữ theo SPEC-1, SPEC-2 và SPEC-3; SPEC này không đổi API, quyền hay chữ thông báo đã duyệt của các SPEC đó (ASM-01). Chữ tiếng Việt và tiếng Anh của mọi màn hình mới do Claude soạn ngay trong SPEC này (mục 12) và owner duyệt một lần (SRC-80#L23, SRC-80#L27).

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | Trang quản trị | Một trong bảy trang của admin: Tài khoản /admin/accounts, Hub /admin/hubs, Nâng cấp alias /admin/upgrades, Chuyển nhân viên thành alias /admin/conversions, Thông báo /admin/announcements, Đối soát /admin/reconciliation, Nhật ký audit /admin/audit; đường /admin chuyển thẳng tới /admin/accounts (R-12); đường dẫn của bốn trang mới (upgrades, conversions, announcements, reconciliation) chờ owner theo ASM-12 | SRC-30#L16, SRC-33#L18, SRC-80#L23, SRC-80#L27 |
| T-02 | Menu quản trị | Cột menu 256px của shell chung khi đang ở ứng dụng "Quản trị", gồm bảy mục theo thứ tự: Tài khoản; Hub; Nâng cấp alias; Chuyển nhân viên thành alias; Thông báo; Đối soát; Nhật ký audit; ở bề rộng 375 menu nằm trong ngăn kéo mở bằng nút ☰ | SRC-80#L23, SRC-72#L29, SRC-72#L31, SRC-72#L43, SRC-72#L45 |
| T-03 | Huy hiệu trạng thái | Chữ trạng thái của tài khoản hoặc hub đặt trong khung nhỏ, tô màu theo token | SRC-149#L34, SRC-149#L40, SRC-149#L44 |
| T-04 | Hộp thoại | Lớp phủ giữa màn hình dùng cho hộp thoại xóa, hộp thoại chi tiết tài khoản, form tạo alias và các popup mới của bản 3.0.0 | SRC-30#L16, SRC-31#L16, SRC-34#L17, SRC-80#L23 |
| T-05 | Skeleton, banner lỗi | Năm dòng giả khi tải; dải lỗi có nút Thử lại, như ở giao diện mail | SRC-149#L64, SRC-149#L66 |
| T-06 | Hub | Hộp thư Workspace mà app mạo danh để giữ alias; có địa chỉ, trạng thái bật hoặc tắt, sức chứa và tải | SRC-33#L24, SRC-33#L25 |
| T-07 | Job | Một lần chạy nền của nâng cấp alias hay chuyển nhân viên thành alias; giao diện hỏi lại trạng thái của job cho tới khi job xong hoặc lỗi (R-25); kết quả báo theo từng địa chỉ (SPEC-2/R-21) | SRC-80#L23, SRC-1#L124, SRC-1#L358 |
| T-08 | Chênh lệch đối soát | Một dòng của báo cáo đối soát theo hub thuộc một trong ba loại: Google có mà app không có, app có mà Google không chuyển về hub, tải lưu lệch (SPEC-2/R-14) | SRC-80#L23, SRC-1#L121 |
| T-09 | Rail quản trị | Icon "Quản trị" trên cột icon 72px của shell chung, chỉ có với phiên admin, mở trang quản trị | SRC-80#L23, SRC-72#L43, SRC-72#L45 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | Tài khoản.địa chỉ | text | yes | dài thì xuống dòng hoặc bị cắt, không làm trang cuộn ngang (R-06) | SRC-149#L67, SRC-149#L19 |
| DF-02 | Hub.địa chỉ | text | yes | dài thì không làm trang cuộn ngang và không đè lên cột khác (R-06) | SRC-149#L19 |
| DF-03 | Hub.sức chứa | số nguyên | yes | từ 1 đến 30 (R-17, SPEC-2/R-13) | SRC-80#L23, SRC-1#L122 |
| DF-04 | Admin mới (địa chỉ, tên hiển thị, mật khẩu) | text | yes | kiểm ở server theo SPEC-2/R-02 và SPEC-2/R-03; không có hub (R-13) | SRC-80#L23, SRC-1#L112, SRC-1#L113 |
| DF-05 | Nâng cấp.danh sách địa chỉ | danh sách text | yes | mỗi dòng một địa chỉ, bỏ dấu cách hai đầu và dòng trống (R-19) | SRC-80#L23, SRC-80#L27 |
| DF-06 | Chuyển đổi (địa chỉ nhân viên, hub đích, tên hiển thị, mật khẩu, thư chấp nhận bỏ) | text | địa chỉ và hub đích luôn bắt buộc; tên và mật khẩu bắt buộc ở lần chạy đầu (R-20) | thư chấp nhận bỏ chỉ gồm thư đã được liệt kê lỗi ở lần chạy trước (SPEC-2/R-18) | SRC-80#L23, SRC-68#L25 |
| DF-07 | Thông báo.tiêu đề | text | yes | không rỗng sau khi bỏ ký tự trắng, không có CR hay LF, tab được phép (SPEC-2/R-17) | SRC-80#L23, SRC-1#L123 |
| DF-08 | Thông báo.nội dung | text | yes | không rỗng sau khi bỏ ký tự trắng (SPEC-2/R-17) | SRC-80#L23, SRC-1#L123 |

## 4. States

| Code | Machine | State | Kind |
| --- | --- | --- | --- |
| S-01 | Danh sách tài khoản | đang tải | initial |
| S-02 | Danh sách tài khoản | có tài khoản | normal |
| S-03 | Danh sách tài khoản | rỗng | normal |
| S-04 | Danh sách tài khoản | lỗi | normal |
| S-05 | Nhật ký audit | đang tải | initial |
| S-06 | Nhật ký audit | có bản ghi | normal |
| S-07 | Nhật ký audit | rỗng | normal |
| S-08 | Nhật ký audit | lỗi | normal |
| S-09 | Danh sách hub | đang tải | initial |
| S-10 | Danh sách hub | có hub | normal |
| S-11 | Danh sách hub | rỗng | normal |
| S-12 | Danh sách hub | lỗi | normal |
| S-13 | Kiểm delegation | chưa chạy | initial |
| S-14 | Kiểm delegation | đang kiểm | normal |
| S-15 | Kiểm delegation | có kết quả | normal |
| S-16 | Kiểm delegation | lỗi | normal |
| S-17 | Nâng cấp alias | nhập danh sách | initial |
| S-18 | Nâng cấp alias | đang xem trước | normal |
| S-19 | Nâng cấp alias | có xem trước | normal |
| S-20 | Nâng cấp alias | job đang chạy | normal |
| S-21 | Nâng cấp alias | job xong | normal |
| S-22 | Nâng cấp alias | job dừng | normal |
| S-23 | Nâng cấp alias | lỗi xem trước | normal |
| S-24 | Chuyển nhân viên thành alias | nhập | initial |
| S-25 | Chuyển nhân viên thành alias | đang xem trước | normal |
| S-26 | Chuyển nhân viên thành alias | có xem trước | normal |
| S-27 | Chuyển nhân viên thành alias | job đang chạy | normal |
| S-28 | Chuyển nhân viên thành alias | job xong | normal |
| S-29 | Chuyển nhân viên thành alias | job dừng | normal |
| S-30 | Chuyển nhân viên thành alias | lỗi xem trước | normal |
| S-31 | Chuyển nhân viên thành alias | đã xóa tài khoản cũ | normal |
| S-32 | Thông báo | soạn | initial |
| S-33 | Thông báo | đang hỏi số người nhận | normal |
| S-34 | Thông báo | chờ xác nhận | normal |
| S-35 | Thông báo | đang gửi | normal |
| S-36 | Thông báo | có kết quả | normal |
| S-37 | Đối soát | đang tải | initial |
| S-38 | Đối soát | có chênh lệch | normal |
| S-39 | Đối soát | không có chênh lệch | normal |
| S-40 | Đối soát | lỗi | normal |
| S-41 | Bước tạo alias | đang tải | initial |
| S-42 | Bước tạo alias | có bước | normal |
| S-43 | Bước tạo alias | lỗi tải | normal |
| S-44 | Bước tạo alias | đang thử lại | normal |
| S-45 | Đối soát | chưa có lượt đối soát | normal |

| Code | From | Event | Guard | To | Rules |
| --- | --- | --- | --- | --- | --- |
| X-01 | S-01 | tải xong | accounts > 0 | S-02 | R-02 |
| X-02 | S-01 | tải xong | accounts = 0 | S-03 | R-02 |
| X-03 | S-01 | tải lỗi | | S-04 | R-02 |
| X-04 | S-04 | bấm Thử lại | | S-01 | R-02 |
| X-05 | S-02 | lọc hoặc đổi trang | | S-01 | R-02, R-08 |
| X-06 | S-03 | lọc | | S-01 | R-02 |
| X-07 | S-04 | lọc | | S-01 | R-02 |
| X-08 | S-05 | tải xong | entries > 0 | S-06 | R-05 |
| X-09 | S-05 | tải xong | entries = 0 | S-07 | R-05 |
| X-10 | S-05 | tải lỗi | | S-08 | R-05 |
| X-11 | S-08 | bấm Thử lại | | S-05 | R-05 |
| X-12 | S-06 | lọc | | S-05 | R-05 |
| X-13 | S-07 | lọc | | S-05 | R-05 |
| X-14 | S-08 | lọc | | S-05 | R-05 |
| X-15 | S-09 | tải xong | hubs > 0 | S-10 | R-09 |
| X-16 | S-09 | tải xong | hubs = 0 | S-11 | R-09 |
| X-17 | S-09 | tải lỗi | | S-12 | R-09 |
| X-18 | S-12 | bấm Thử lại | | S-09 | R-09 |
| X-19 | S-10 | API thêm hub trả thành công | | S-09 | R-10 |
| X-20 | S-11 | API thêm hub trả thành công | | S-09 | R-10 |
| X-21 | S-12 | API thêm hub trả thành công | | S-09 | R-10 |
| X-22 | S-13 | bấm Kiểm delegation | | S-14 | R-18 |
| X-23 | S-14 | API kiểm trả kết quả | | S-15 | R-18 |
| X-24 | S-14 | API kiểm lỗi | | S-16 | R-18 |
| X-25 | S-15 | bấm Kiểm delegation | | S-14 | R-18 |
| X-26 | S-16 | bấm Thử lại | | S-14 | R-18 |
| X-27 | S-17 | bấm Xem trước | addresses > 0 | S-18 | R-19 |
| X-28 | S-18 | API xem trước trả kết quả | | S-19 | R-19 |
| X-29 | S-18 | API xem trước lỗi | | S-23 | R-19 |
| X-30 | S-23 | bấm Thử lại | | S-18 | R-19 |
| X-31 | S-19 | API chạy nâng cấp nhận job | | S-20 | R-19 |
| X-32 | S-19 | sửa danh sách | | S-17 | R-19 |
| X-33 | S-20 | job xong | | S-21 | R-19, R-25 |
| X-34 | S-20 | job lỗi | | S-22 | R-19, R-25 |
| X-35 | S-21 | sửa danh sách | | S-17 | R-19 |
| X-36 | S-22 | bấm Xem trước | | S-18 | R-19 |
| X-37 | S-23 | sửa danh sách | | S-17 | R-19 |
| X-38 | S-24 | bấm Xem trước | | S-25 | R-20 |
| X-39 | S-25 | API xem trước trả kết quả | | S-26 | R-20 |
| X-40 | S-25 | API xem trước lỗi | | S-30 | R-20 |
| X-41 | S-30 | bấm Thử lại | | S-25 | R-20 |
| X-42 | S-26 | API chạy chuyển đổi nhận job | | S-27 | R-20 |
| X-43 | S-26 | sửa ô | | S-24 | R-20 |
| X-44 | S-27 | job xong | | S-28 | R-20, R-25 |
| X-45 | S-27 | job lỗi | | S-29 | R-20, R-25 |
| X-46 | S-29 | API chạy lại nhận job | | S-27 | R-20 |
| X-47 | S-28 | API xóa tài khoản cũ trả thành công | | S-31 | R-21 |
| X-48 | S-31 | bấm Chuyển hộp thư khác | | S-24 | R-20 |
| X-49 | S-30 | sửa ô | | S-24 | R-20 |
| X-50 | S-32 | bấm Gửi | | S-33 | R-22 |
| X-51 | S-33 | API trả số người nhận | | S-34 | R-22 |
| X-52 | S-33 | API từ chối | | S-32 | R-22 |
| X-53 | S-34 | bấm Hủy | | S-32 | R-22 |
| X-54 | S-34 | bấm Xác nhận gửi | | S-35 | R-22 |
| X-55 | S-35 | đợt gửi xong | | S-36 | R-22, R-25 |
| X-56 | S-36 | bấm Gửi lại cho các alias lỗi | failures > 0 | S-33 | R-22 |
| X-57 | S-36 | bấm Soạn thông báo mới | | S-32 | R-22 |
| X-58 | S-35 | API từ chối xác nhận | | S-32 | R-22 |
| X-59 | S-37 | tải xong | runs > 0 and items > 0 | S-38 | R-23 |
| X-60 | S-37 | tải xong | runs > 0 and items = 0 | S-39 | R-23 |
| X-61 | S-37 | tải lỗi | | S-40 | R-23 |
| X-62 | S-40 | bấm Thử lại | | S-37 | R-23 |
| X-63 | S-38 | API chạy đối soát trả thành công | | S-37 | R-23 |
| X-64 | S-39 | API chạy đối soát trả thành công | | S-37 | R-23 |
| X-65 | S-41 | tải xong | | S-42 | R-15 |
| X-66 | S-41 | tải lỗi | | S-43 | R-15 |
| X-67 | S-43 | bấm Thử lại | | S-41 | R-15 |
| X-68 | S-42 | bấm Thử lại các bước | | S-44 | R-15 |
| X-69 | S-44 | API thử lại nhận | | S-41 | R-15 |
| X-70 | S-44 | API thử lại từ chối | | S-42 | R-15 |
| X-71 | S-37 | tải xong | runs = 0 | S-45 | R-23 |
| X-72 | S-45 | API chạy đối soát trả thành công | | S-37 | R-23 |

Các ô còn lại của lưới bị từ chối vì màn hình không có điều khiển đó: trạng thái đang tải không có Thử lại hay lọc; trạng thái rỗng và lỗi không có phân trang; trạng thái có dữ liệu và rỗng không có Thử lại. Ở danh sách hub, trạng thái đang tải không có form thêm hub; trạng thái đang tải, rỗng và có hub không có Thử lại; danh sách hub không có lọc hay phân trang. Thêm hub bị API từ chối giữ nguyên trạng thái hiện tại, chỉ hiện banner của form (R-10). Tắt, bật hub và sửa sức chứa không đổi trạng thái của máy danh sách hub ngoài lần tải lại sau khi thành công, đi qua S-09 như X-19 (R-16, R-17). Ở các máy của bản 3.0.0 (SRC-80#L23): trong mọi trạng thái "đang …" (S-14, S-18, S-20, S-25, S-27, S-33, S-35, S-37, S-41, S-44) nút gửi của màn hình đó bị khóa và bấm lần hai bị từ chối (R-25); ở S-17 với 0 địa chỉ nút "Xem trước" khóa (R-19); ở S-19 khi không có mục "Sẽ nâng cấp" nút "Chạy nâng cấp" khóa và API chạy nâng cấp từ chối thì ở lại S-19 với dòng lỗi (R-19); ở S-26 khi xem trước báo không đạt nút "Chạy chuyển đổi" khóa và API chạy từ chối thì ở lại S-26 với dòng lỗi (R-20); ở S-29 API chạy lại từ chối thì ở lại S-29 với dòng lỗi (R-20); ở S-28 hộp thoại xóa bị hủy hay API xóa từ chối thì ở lại S-28 (R-21); S-31 không còn nút xóa (R-21); ở S-36 khi không có alias lỗi nút "Gửi lại cho các alias lỗi" không hiện (R-22); ở S-38, S-39 và S-45 API chạy đối soát từ chối thì ở lại với dòng lỗi (R-23); đánh dấu đã xem một chênh lệch chỉ đổi dòng đó, không đổi trạng thái máy (R-23); ở S-42 nút "Thử lại các bước" chỉ có khi tài khoản ở setup incomplete (R-15).

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Mọi trang quản trị nằm trong shell chung của Mail, Calendar và Drive: thanh phiên ở đầu, cột icon 72px và cột menu 256px ở bề rộng 1280; cột icon của phiên admin có icon "Quản trị" (T-09), phiên alias không có; khi đang ở trang quản trị, icon "Quản trị" là mục đang mở và cột menu là menu quản trị (T-02) với bảy mục theo thứ tự Tài khoản, Hub, Nâng cấp alias, Chuyển nhân viên thành alias, Thông báo, Đối soát, Nhật ký audit; mục của trang đang mở được đánh dấu là trang hiện tại (nền accent-soft, chữ accent-soft-text); mỗi trang có tiêu đề trang bằng chữ của mục menu; ở bề rộng 375 cột icon và cột menu ẩn, nút ☰ ở thanh trên mở ngăn kéo chứa các ứng dụng (kể cả "Quản trị") và bảy mục menu quản trị; bấm một mục trong ngăn kéo thì mở trang đó và đóng ngăn kéo; không còn thanh điều hướng ba liên kết hay ba thẻ lớn của bản 2.2.0; cột icon và ngăn kéo của phiên admin hiện cả bốn icon Hộp thư, Lịch, Drive, Quản trị, trong đó Hộp thư, Lịch, Drive mờ, không bấm được (không mở trang nào) và có chú thích UI-64 hiện khi rê chuột hay khi icon nhận focus bàn phím (icon vẫn nhận focus); ở ngăn kéo 375 chú thích UI-64 hiện thành dòng chữ nhỏ dưới ba mục mờ | SRC-80#L23, SRC-80#L27, SRC-72#L29, SRC-72#L31, SRC-72#L43, SRC-72#L45, SRC-82#L19, SRC-82#L25 |
| R-02 | Danh sách tài khoản hiện đúng một trong bốn trạng thái: skeleton năm dòng khi đang tải; câu "Không có tài khoản nào." không có nút khi rỗng; banner lỗi "Không tải được danh sách tài khoản. Hãy thử lại." có nút "Thử lại" khi lỗi; bảng khi có tài khoản | SRC-149#L64, SRC-149#L65, SRC-149#L66 |
| R-03 | Ở bề rộng 1280 danh sách tài khoản là bảng sáu cột (Địa chỉ, Tên hiển thị, Hub, Vai trò, Trạng thái, Thao tác); ở bề rộng 375 mỗi tài khoản là một thẻ xếp dọc có đủ các trường và nút; nút thao tác là "Đặt lại mật khẩu", Tắt hoặc Bật login, Xóa, không có nút "Chi tiết" (SRC-36#L17, SRC-37#L17, SRC-37#L22), cộng các nút của bản 3.0.0 theo R-14 và R-15 (SRC-80#L23); dòng hay thẻ của chính tài khoản đang đăng nhập không có nút "Đặt lại mật khẩu" (SRC-37#L21); địa chỉ tài khoản ở bảng và thẻ là một nút (ASM-08), bấm được bằng chuột và bàn phím, có kiểu chữ liên kết màu #b8380f, và mở popup chi tiết (SRC-36#L17, SRC-37#L22); trạng thái hiện bằng huy hiệu chữ: "Đang bật" màu #b8380f, "Đang chờ dọn" màu #b91c1c, các trạng thái còn lại màu #5c5d5d | SRC-149#L19, SRC-149#L40, SRC-149#L44, SRC-149#L38, SRC-36#L17, SRC-37#L17, SRC-37#L21, SRC-37#L22, SRC-37#L25, SRC-61#L26, SRC-80#L23 |
| R-04 | Form tạo alias, hộp thoại chi tiết tài khoản và hộp thoại xóa dùng token của SRC-149 và Button chung; chi tiết tài khoản hiện dạng popup giữa màn hình trên lớp phủ như hộp thoại xóa (SRC-31#L16); form tạo alias cũng hiện dạng popup giữa màn hình trên lớp phủ, tạo xong thì popup đóng (SRC-34#L17); popup tạo alias chỉ đóng bằng nút "Hủy" hoặc khi tạo xong, bấm ra lớp phủ hay nhấn Esc không đóng (SRC-35#L17); tạo lỗi thì popup vẫn mở, hiện dòng lỗi màu #b91c1c bên trong và giữ nội dung đã nhập (SRC-35#L18); tạo xong thì danh sách tải lại ở đúng trang và bộ lọc đang xem, không có thông báo thêm (SRC-35#L19); trong lúc chờ API nút "Tạo alias" bị khóa và hiện "Đang tạo…", chữ đã có của nút (SRC-35#L20, R-07); mỗi lần mở, form trống kể cả trường mật khẩu (SRC-35#L21); ở bề rộng 375 popup không vượt khung nhìn và nút "Tạo alias", "Hủy" bấm được (SRC-149#L19); nút gửi của form là nút chính (nền #3f4040, chữ #ffffff); hộp thoại xóa nằm giữa màn hình trên lớp phủ, nêu địa chỉ cần xóa, nút "Xác nhận xóa" màu #b91c1c và nút "Hủy"; ở bề rộng 375 hộp thoại không vượt khung nhìn | SRC-149#L34, SRC-149#L40, SRC-149#L44, SRC-149#L19, SRC-34#L17, SRC-35#L17, SRC-35#L18, SRC-35#L19, SRC-35#L20, SRC-35#L21, SRC-35#L25, SRC-61#L26 |
| R-05 | Trang Nhật ký audit có bộ lọc ba trường và bốn trạng thái như R-02: skeleton, "Không có bản ghi nào.", banner lỗi "Không tải được nhật ký audit. Hãy thử lại." có nút "Thử lại", bảng; từ bản ghi thứ 50 trở đi có nút "Xem thêm" ở cuối (điều kiện hiện nút và trường hợp bấm ra 0 bản ghi chờ owner theo ASM-22); ở 375 mỗi bản ghi là một thẻ | SRC-149#L64, SRC-149#L65, SRC-149#L66, SRC-149#L19 |
| R-06 | Mỗi trang quản trị, kể cả năm trang mới của bản 3.0.0 và mọi popup của chúng, dùng được ở bề rộng 375 và 1280 mà không phải cuộn ngang trang; địa chỉ, lời giải thích lỗi và nội dung dài từ API xuống dòng thay vì làm trang cuộn ngang; mọi mã màu nêu trong SPEC này là giá trị chế độ sáng của token (accent #b8380f, muted #5c5d5d, danger #b91c1c, primary #3f4040); ở chế độ tối cùng token lấy giá trị tối của SRC-149 (accent #f0754f, muted #a6a8a8, danger #f87171, primary #cf4416) | SRC-149#L19, SRC-149#L67, SRC-80#L23, SRC-149#L71, SRC-149#L77, SRC-149#L82, SRC-149#L84, SRC-149#L85, SRC-149#L87 |
| R-07 | Chữ nút, nhãn và thông báo của các màn hình quản trị đã có trước bản 1.0.0 (Tài khoản, Nhật ký audit) giữ nguyên như hiện có; chỉ cách trình bày đổi; ngoại lệ: nút "Chi tiết" bị bỏ và nút "Đặt lại mật khẩu" được thêm theo R-03 (SRC-36#L17). Chữ của trang Hub là chữ mới, theo ASM-03; chữ của popup đặt lại mật khẩu là chữ mới, theo ASM-08. Chữ của bản 3.0.0 (menu quản trị, tạo admin, vai trò admin, bước tạo alias, tắt và bật hub, sức chứa, kiểm delegation, nâng cấp alias, chuyển nhân viên thành alias, thông báo, đối soát, chữ đang tải, rỗng, lỗi và mọi mã lỗi) là đúng các dòng tiếng Việt và tiếng Anh của mục 12, do Claude đề xuất (SRC-80#L23, SRC-80#L27); ngoại lệ: các câu đã duyệt ở SPEC-2 dùng nguyên văn: "Gửi <tiêu đề> tới N alias?" và nút "gửi lại cho các alias lỗi" (SPEC-2/R-17); "lịch và file chưa chép", hộp thoại "Xóa tài khoản <tên đã đổi> (trước đây là <địa chỉ nhân viên>)? File Drive do tài khoản này sở hữu sẽ chuyển cho admin hoặc bị xóa theo cài đặt Workspace." với nút "Xóa", và dòng "N thư không chép được sẽ mất cùng tài khoản này" (SPEC-2/R-18); ngôn ngữ tiếng Anh dùng cột EN của mục 12 (SRC-149#L18) | SRC-30#L16, SRC-36#L17, SRC-80#L23, SRC-80#L27, SRC-149#L18 |
| R-08 | Danh sách tài khoản mỗi trang 50 tài khoản, có nút "Trang trước" và "Trang sau" cùng dòng "Trang N (T tài khoản)" ở cuối bảng; "Trang trước" khóa ở trang 1 và "Trang sau" khóa ở trang cuối | SRC-149#L31, SRC-30#L16 |
| R-09 | Danh sách hub hiện đúng một trong bốn trạng thái như R-02: skeleton năm dòng khi đang tải; câu "Chưa có hub nào." không có nút khi rỗng; banner lỗi "Không tải được danh sách hub." có nút "Thử lại" khi lỗi; bảng khi có hub. Mọi hub đều có trong danh sách, kể cả hub đã tắt (hành vi theo SPEC-2/R-13), xếp theo thứ tự thêm (hub thêm trước đứng trước), không phân trang. Ở bề rộng 1280 bảng có bốn cột (Địa chỉ, Trạng thái, Tải, Thao tác); cột Tải ghi "tải/sức chứa" với tải là số địa chỉ Google đang chuyển về hub (ví dụ 10/30), và với hub đang bật thì thêm dòng nhỏ "Không nhận alias mới" khi và chỉ khi hub đó không có trong ô chọn hub của form tạo alias theo SPEC-2/R-11: hub mang cờ retiring, hoặc tải cộng chỗ đang giữ ≥ sức chứa (SPEC-2/R-04, SPEC-2/R-13); hub đã tắt không có dòng này vì huy hiệu "Đã tắt" đã nói điều đó; ở bề rộng 375 mỗi hub là một thẻ xếp dọc có đủ bốn trường. Trạng thái hiện bằng huy hiệu chữ: "Đang bật" màu #b8380f, "Đã tắt" màu #5c5d5d. Cột Thao tác của mỗi hàng có đúng hai nút: "Tắt hub" khi hub đang bật hoặc "Bật hub" khi hub đã tắt (R-16), và "Sửa sức chứa" (R-17) (SRC-80#L23). Trên danh sách có nút "Kiểm delegation" (R-18), hiện ở mọi trạng thái của danh sách trừ đang tải, kể cả trạng thái lỗi (ASM-27) | SRC-33#L24, SRC-33#L25, SRC-149#L64, SRC-149#L65, SRC-149#L66, SRC-149#L19, SRC-149#L40, SRC-149#L44, SRC-149#L38, SRC-61#L26, SRC-80#L23, SRC-1#L120, SRC-1#L121, SRC-8#L39 |
| R-10 | Trang Hub có form thêm hub một ô "Địa chỉ hub" và nút chính "Thêm hub" (nền #3f4040, chữ #ffffff); form hiện ở trạng thái có hub, rỗng và lỗi, không hiện khi đang tải. Nút "Thêm hub" bị khóa khi ô trống hoặc chỉ có dấu cách, và khi đang gửi. Địa chỉ gửi đi đã bỏ dấu cách đầu và cuối; form không kiểm định dạng email, danh sách hiện địa chỉ theo giá trị API trả. API trả thành công thì ô được xóa và danh sách quay về skeleton rồi hiện lại, hub mới đứng cuối với huy hiệu "Đang bật". Bị từ chối thì không hub nào được thêm, danh sách và nội dung ô giữ nguyên, và banner lỗi màu #b91c1c hiện ngay dưới form, trên danh sách; banner biến mất khi admin gõ vào ô, gửi lại hoặc thêm thành công, và có thể cùng lúc với banner lỗi tải danh sách. Chữ của banner theo lỗi: app chưa mạo danh được hộp thư thì nguyên văn lời giải thích mà API trả (xuống dòng mọi chuỗi dài, không làm trang cuộn ngang); thiếu lời giải thích thì "Không thêm được hub. Hãy kiểm tra địa chỉ rồi thử lại."; địa chỉ đã là hub thì "Địa chỉ này đã là hub."; là quản trị viên directory thì "Địa chỉ này là quản trị viên directory, không thể làm hub."; không phải người dùng Workspace có licence thì "Địa chỉ này không phải người dùng Workspace có licence."; lỗi máy chủ (mã 500 trở lên) hoặc lỗi mạng thì "Không thêm được hub. Hãy thử lại."; mọi lỗi 4xx khác thì "Không thêm được hub. Hãy kiểm tra địa chỉ rồi thử lại." Thứ tự xét: các mã lỗi đã nêu trước, rồi lỗi máy chủ hoặc mạng, rồi mọi lỗi 4xx khác; lỗi 401 kết thúc phiên theo SPEC-1 và không hiện banner thêm hub | SRC-33#L24, SRC-33#L25, SRC-149#L40, SRC-149#L44, SRC-149#L66, SRC-61#L26 |
| R-11 | "Đặt lại mật khẩu" mở popup giữa màn hình trên lớp phủ như hộp thoại xóa, nêu địa chỉ tài khoản, có một ô "Mật khẩu tạm" do admin nhập, ô che ký tự như ô Mật khẩu của form tạo alias (ASM-08), mỗi lần mở popup ô trống và không có dòng lỗi, ô rỗng hoàn toàn thì nút chính bị khóa (ASM-08), mật khẩu được gửi nguyên văn, không cắt dấu cách (SPEC-1/R-04), nút chính "Đặt lại mật khẩu" (nền #3f4040, chữ #ffffff) và nút "Hủy" (SRC-37#L18); đặt lại xong (theo SPEC-1/R-14) thì popup thay nội dung bằng dòng "Đã đặt mật khẩu tạm cho <địa chỉ>. Người dùng phải đổi mật khẩu ở lần đăng nhập sau." và nút "Đóng" (SRC-37#L19); lỗi thì popup vẫn mở, hiện dòng lỗi màu #b91c1c bên trong và ô giữ nội dung, mật khẩu không đạt chính sách (SPEC-1/R-04) thì mỗi luật vi phạm một dòng như form tạo alias; lỗi khác (tài khoản không còn, bị từ chối, lỗi mạng hay máy chủ) hiện một dòng "Không đặt lại được mật khẩu. Hãy thử lại." theo ASM-08; phiên hết hạn thì về trang đăng nhập như các thao tác quản trị khác; đặt lại xong danh sách không tải lại (ASM-08); trong lúc chờ API nút chính bị khóa và hiện "Đang đặt lại…"; popup chỉ đóng bằng "Hủy" hoặc "Đóng", bấm lớp phủ hay nhấn Esc không đóng (SRC-37#L20); ở bề rộng 375 popup không vượt khung nhìn (SRC-149#L19) | SRC-37#L18, SRC-37#L19, SRC-30#L16, SRC-37#L20, SRC-37#L25, SRC-149#L19, SRC-149#L40, SRC-61#L26 |
| R-12 | Mở /admin bằng phiên admin thì trang chuyển thẳng tới /admin/accounts, không có trang chủ hay thẻ điều hướng; bấm icon "Quản trị" trên rail cũng mở /admin/accounts (thay ba thẻ của bản 2.2.0; chờ owner theo ASM-11) | SRC-80#L23, SRC-80#L27 |
| R-13 | Trang Tài khoản có nút "Tạo admin" cạnh nút "Tạo alias"; nút mở popup giữa màn hình trên lớp phủ với ba ô "Địa chỉ admin", "Tên hiển thị", "Mật khẩu" (che ký tự) và không có ô hub, vì login admin không có hub (SPEC-2/R-02); popup theo đúng khuôn của form tạo alias ở R-04: chỉ đóng bằng "Hủy" hoặc khi tạo xong, mỗi lần mở các ô trống, nút chính "Tạo admin" khóa và hiện "Đang tạo…" khi chờ API, lỗi thì popup vẫn mở, giữ nội dung và hiện mọi lỗi đầu vào mà server báo cùng lúc (SPEC-2/R-02), địa chỉ đã thuộc user Workspace, alias hay group thì hiện lỗi xung đột kèm tên mà server nêu (SPEC-2/R-03); tạo xong thì popup đóng và danh sách tải lại ở đúng trang và bộ lọc, tài khoản mới có vai trò "Admin" và hub trống | SRC-80#L23, SRC-80#L27, SRC-1#L112, SRC-1#L113 |
| R-14 | Mỗi dòng tài khoản không phải của chính admin đang đăng nhập có một nút vai trò: "Cấp vai trò admin" khi vai trò là alias, "Thu hồi vai trò admin" khi vai trò là admin; dòng của chính mình không có nút vai trò (SPEC-1/R-17); nút mở popup nêu địa chỉ, với nút chính cùng chữ và nút "Hủy"; cấp cho alias đang dùng mà server báo cần xác nhận (409 CONFIRMATION_REQUIRED) thì popup hiện câu "Đây là alias đang dùng. Khi là admin, tài khoản không còn quyền hộp thư nhưng vẫn giữ địa chỉ và vị trí trên hub. Mọi phiên đang mở của tài khoản sẽ kết thúc." và nút chính đổi thành "Xác nhận cấp", bấm thì gửi lại kèm xác nhận; đổi thật thì popup hiện "Đã đổi vai trò. Mọi phiên của tài khoản đã kết thúc." và nút "Đóng"; không đổi gì (đã là admin hoặc không phải admin) thì "Vai trò không thay đổi."; bấm "Đóng" thì danh sách tải lại; bị từ chối thì popup vẫn mở với một dòng lỗi màu #b91c1c theo mã: admin cuối cùng (LAST_ADMIN), login chỉ admin không có hub (ADMIN_ONLY_LOGIN), chính mình hay không phải admin (403), tài khoản không còn (404), lỗi khác; trong lúc chờ API nút chính khóa và hiện "Đang gửi…"; admin đang mở popup mà chính mình vừa bị admin khác thu hồi vai trò thì mọi phiên của mình đã kết thúc (SPEC-1/R-17, SPEC-1/R-10), lời gọi trả 401 và trang về đăng nhập theo R-25 | SRC-80#L23, SRC-80#L27, SRC-1#L110 |
| R-15 | Dòng của tài khoản ở setup incomplete (huy hiệu "Thiết lập chưa xong") có nút "Xem bước"; nút mở popup liệt kê từng bước tạo alias theo thứ tự server trả với tên bước, kết quả ("Xong" hoặc "Lỗi") và lỗi của bước lỗi (SPEC-2/R-04); popup có bốn trạng thái: skeleton khi tải, danh sách bước, banner lỗi tải có "Thử lại", và đang thử lại; popup có nút "Thử lại các bước" chỉ làm các bước còn thiếu với hub đã chọn (SPEC-2/R-04); server nhận thì popup tải lại danh sách bước; server từ chối thì popup giữ danh sách và hiện một dòng lỗi màu #b91c1c theo lỗi: địa chỉ hay hub đang được cấp phát ("đang xử lý", SPEC-2/R-04) thì "Tài khoản này đang được xử lý. Hãy thử lại sau."; tài khoản không còn ở setup incomplete (ACCOUNT_NOT_SETUP_INCOMPLETE) thì "Tài khoản không còn ở trạng thái thiết lập chưa xong."; hub đã chọn không nhận được alias (hub đầy, tắt hay retiring theo SPEC-2/R-11, hub không còn HUB_UNAVAILABLE, hay đổi hub bị từ chối RESEND_HUB_CHANGE_REFUSED) thì "Hub đã chọn không nhận thêm alias. Muốn đổi hub thì xóa rồi tạo lại alias.", vì gửi lại chỉ thử với hub đã chọn và muốn đổi hub thì xóa rồi tạo lại (SPEC-2/R-04); tài khoản không còn (404) thì "Tài khoản không còn tồn tại."; mọi lỗi khác thì "Không thử lại được. Hãy thử lại." (chữ ở UI-19, UI-23); popup đóng bằng nút "Đóng" và khi đóng danh sách tài khoản tải lại | SRC-80#L23, SRC-80#L27, SRC-1#L117 |
| R-16 | Bấm "Tắt hub" mở hộp thoại xác nhận nêu địa chỉ hub với câu UI-57, nút "Tắt hub" và "Hủy" ("Hủy" thì không gọi API), vì bật lại có thể bị từ chối khi app không còn mạo danh được hộp thư (SPEC-2/R-13); bấm "Bật hub" gửi yêu cầu ngay, không có hộp thoại (hai lựa chọn này chờ owner theo ASM-13); trong lúc chờ nút của hàng đó khóa; thành công thì danh sách tải lại và hàng đó đổi huy hiệu và nút; bị từ chối thì danh sách giữ nguyên và một dòng lỗi màu #b91c1c hiện dưới hàng đó (thẻ đó ở 375): hub còn alias (HUB_HAS_ACCOUNTS; muốn ngừng hub thì retire, SPEC-2/R-13), hub đã tắt hay đã bật (HUB_ALREADY_DISABLED, HUB_ALREADY_ENABLED), app không mạo danh được hộp thư khi bật lại (HUB_IMPERSONATION_FAILED) thì nguyên văn lời giải thích API trả hoặc câu UI-28 khi thiếu; mọi lỗi khác (kể cả hub không còn, 404, và lỗi máy chủ hay mạng) thì UI-55 "Không thực hiện được. Hãy thử lại."; dòng lỗi biến mất khi bấm lại hoặc danh sách tải lại | SRC-80#L23, SRC-80#L27, SRC-1#L122, SRC-7#L26, SRC-8#L39 |
| R-17 | Bấm "Sửa sức chứa" mở popup nêu địa chỉ hub, có ô số "Sức chứa" điền sẵn sức chứa hiện tại, dòng gợi ý "Từ 1 đến 30.", nút chính "Lưu" và nút "Hủy"; nút "Lưu" khóa khi ô không phải số nguyên từ 1 đến 30 (0, 31, 2.5, rỗng đều khóa; 1 và 30 mở), khi ô không phải chuỗi chữ số thuần ("1e1", "+5", " 5", "-0" đều khóa), khi giá trị bằng sức chứa hiện tại (cách đọc ô chờ owner theo ASM-25), và khi chờ API; server trả INVALID_CAPACITY thì popup vẫn mở với dòng lỗi UI-30; lỗi khác thì UI-55; lưu xong thì popup đóng và danh sách tải lại; sức chứa nhỏ hơn tải hiện có vẫn được lưu, hub ngừng nhận alias mới cho tới khi tải nhỏ hơn sức chứa và hàng hiện "Không nhận alias mới" theo R-09 (SPEC-2/R-13) | SRC-80#L23, SRC-80#L27, SRC-7#L29, SRC-8#L38, SRC-8#L39 |
| R-18 | Nút "Kiểm delegation" ở trang Hub chạy health check delegation theo yêu cầu (SPEC-2/R-16); trong lúc chạy nút khóa và vùng kết quả hiện skeleton; kết quả là bảng bốn cột Đối tượng, Scope, Kết quả, Giải thích, mỗi dòng một cặp đối tượng và scope theo thứ tự server trả, Kết quả "Đạt" hoặc "Lỗi" (huy hiệu lỗi màu #b91c1c), Giải thích là nguyên văn lời giải thích server trả, xuống dòng khi dài, và "—" khi server không trả lời giải thích; server trả 0 kết quả thì thay bảng bằng câu UI-58 (hai lựa chọn này chờ owner theo ASM-24); trên bảng có dòng tóm tắt "N/T đạt"; lỗi gọi API thì banner lỗi có "Thử lại"; kết quả mất khi rời trang | SRC-80#L23, SRC-80#L27, SRC-1#L355, SRC-149#L44, SRC-149#L66 |
| R-19 | Trang Nâng cấp alias có ô nhiều dòng "Địa chỉ cần nâng cấp" (mỗi dòng một địa chỉ; bỏ dấu cách hai đầu và dòng trống) và nút "Xem trước", khóa khi không còn địa chỉ nào; xem trước không đổi gì (SPEC-2/R-21) và hiện bảng Địa chỉ, Kết quả xem trước theo thứ tự đã nhập với nhãn: "Sẽ nâng cấp" (upgrade), "Đã ở dạng group" (already_group), "Login admin, bỏ qua" (skipped_admin), "Không phải plain alias, bỏ qua" (not_plain_alias) (SPEC-2/R-20); nút "Chạy nâng cấp" chỉ mở khi có ít nhất một dòng "Sẽ nâng cấp"; chạy thì hiện tiến trình job (R-25) và kết quả từng địa chỉ: "Đã nâng cấp" kèm "Không nhận thư: N giây" (thời gian địa chỉ không nhận thư, SPEC-2/R-20, làm tròn lên giây theo ASM-17) hoặc "Lỗi" kèm lỗi; job dừng ở địa chỉ đầu tiên không đạt thì banner "Nâng cấp dừng ở <địa chỉ>. Sửa lỗi rồi xem trước và chạy lại; địa chỉ đã nâng cấp sẽ được bỏ qua." (SPEC-2/R-20); mỗi dòng "Đã ở dạng group" ở xem trước và mỗi dòng "Đã nâng cấp" ở kết quả có nút "Hoàn tác" khôi phục plain alias (SPEC-2/R-20); bấm "Hoàn tác" mở hộp thoại xác nhận nêu địa chỉ với câu UI-59, nút "Hoàn tác" và "Hủy", "Hủy" thì không gọi API (chỗ hiện nút và hộp thoại chờ owner theo ASM-16); hoàn tác xong thì dòng đó hiện "Đã hoàn tác về plain alias"; server trả UPGRADE_NOT_GROUP thì dòng đó hiện lỗi "Địa chỉ này không ở dạng group, không hoàn tác được." | SRC-80#L23, SRC-80#L27, SRC-1#L358, SRC-1#L360 |
| R-20 | Trang Chuyển nhân viên thành alias có ô "Địa chỉ nhân viên", ô chọn "Hub đích" (các hub chọn được như form tạo alias, SPEC-2/R-11), ô "Tên hiển thị", ô "Mật khẩu" (che ký tự) và nút "Xem trước", khóa khi địa chỉ nhân viên trống hoặc chưa chọn hub đích; không có hub chọn được thì ô chọn ghi UI-60 và "Xem trước" khóa (ASM-23); xem trước không đổi gì và hiện danh sách bước dự kiến theo thứ tự server trả cùng kết quả đạt hay không đạt (SPEC-2/R-18); nút "Chạy chuyển đổi" chỉ mở khi xem trước đạt và đủ bốn ô; chạy thì hiện tiến trình job (R-25) và từng bước với kết quả; job xong thì hiện "Đã chuyển xong. Địa chỉ đã gắn vào hub." và, khi job báo lịch và file chưa chép, dòng "lịch và file chưa chép" (SPEC-2/R-18); job dừng thì hiện bước lỗi, lỗi, danh sách thư chưa chép hay không chép được (SPEC-2/R-18), một ô chọn "Chấp nhận bỏ các thư đã liệt kê" khi danh sách có thư (một ô cho mọi thư, chờ owner theo ASM-18), và nút "Chạy lại" (chạy lại không cần mật khẩu, gửi kèm đúng các thư đã liệt kê khi ô chọn được bật, SPEC-2/R-18); job đi tiếp từ bước dở (SPEC-2/R-18); ở S-31 có nút "Chuyển hộp thư khác" làm trống form | SRC-80#L23, SRC-80#L27, SRC-1#L124, SRC-68#L25, SRC-71#L17 |
| R-21 | Khi job chuyển đổi xong, trang có nút "Xóa tài khoản cũ" (màu #b91c1c); nút mở hộp thoại xác nhận với đúng câu đã duyệt của SPEC-2/R-18 "Xóa tài khoản <tên đã đổi> (trước đây là <địa chỉ nhân viên>)? File Drive do tài khoản này sở hữu sẽ chuyển cho admin hoặc bị xóa theo cài đặt Workspace.", thêm dòng "N thư không chép được sẽ mất cùng tài khoản này" khi N > 0 thư đã được xác nhận bỏ, thêm dòng "lịch và file chưa chép" khi job báo điều đó, nút "Xóa" và nút "Hủy"; "Hủy" thì không gọi API; "Xóa" gửi xóa kèm xác nhận cảnh báo file; xong thì trang hiện "Đã xóa tài khoản cũ." và không còn nút xóa; server từ chối vì chưa an toàn (hub chưa giữ địa chỉ, bản sao chưa kiểm, hoặc chưa thấy thư thật tới alias; SPEC-2/R-18) thì hộp thoại vẫn mở với dòng lỗi và tài khoản cũ không bị xóa; bấm "Xóa tài khoản cũ" thì giao diện gửi yêu cầu xóa chưa kèm xác nhận, hiện nguyên văn câu hộp thoại server trả về, và chỉ khi bấm "Xóa" mới gửi lại kèm xác nhận | SRC-80#L23, SRC-80#L27, SRC-80#L29, SRC-80#L33, SRC-1#L146, SRC-69#L17, SRC-69#L19 |
| R-22 | Trang Thông báo có ô một dòng "Tiêu đề", ô nhiều dòng "Nội dung" và nút chính "Gửi"; bấm "Gửi" hỏi server số người nhận rồi mở hộp thoại với đúng câu "Gửi <tiêu đề> tới N alias?" (SPEC-2/R-17; ở tiếng Việt hiện nguyên văn câu server trả, ở tiếng Anh dùng câu EN của mục 12 ghép từ tiêu đề đã bỏ ký tự trắng hai đầu và N server trả, theo ASM-19); với lần gửi lại, N là số alias lỗi của lần gửi đó còn đang bật (SRC-80#L29, SRC-80#L33); nút "Xác nhận gửi" và nút "Hủy"; "Hủy" không gửi gì; mỗi lần xác nhận gửi đúng một đợt và nút xác nhận khóa khi đang gửi (SPEC-2/R-17); trong lúc gửi trang hiện "Đang gửi… Đã gửi S/T" và hỏi lại tiến độ (R-25); xong thì hiện "Đã gửi S/T alias." và bảng lỗi theo alias (Địa chỉ, Lỗi) khi có lỗi; nút "Gửi lại cho các alias lỗi" (SPEC-2/R-17) chỉ hiện khi có ít nhất một alias lỗi và chỉ gửi tới các alias lỗi, cũng qua hộp thoại xác nhận; server từ chối thì trang về trạng thái soạn, giữ nội dung đã nhập và hiện một dòng lỗi màu #b91c1c theo mã: tiêu đề rỗng (ANNOUNCEMENT_SUBJECT_EMPTY), nội dung rỗng (ANNOUNCEMENT_BODY_EMPTY), tiêu đề có xuống dòng (ANNOUNCEMENT_SUBJECT_LINE_BREAK), không có người nhận (ANNOUNCEMENT_NO_RECIPIENTS), chính admin này đang có một đợt gửi (ANNOUNCEMENT_IN_PROGRESS; hai admin khác nhau gửi cùng lúc theo ASM-26), admin không có hộp thư liên kết gửi được (LINKED_MAILBOX_UNUSABLE: hiện câu UI-50 và không thư nào được gửi; lời từ chối này đến sau khi bấm "Xác nhận gửi" theo ASM-20), lỗi khác thì UI-55; giao diện phân biệt lỗi theo mã, không theo mã trạng thái HTTP; giao diện không tự chặn tiêu đề hay nội dung rỗng mà để server báo mã riêng (SPEC-2/R-17); tab trong tiêu đề được gửi nguyên; ô "Tiêu đề" là ô một dòng, không gõ được xuống dòng, chuỗi dán vào có xuống dòng vẫn được gửi để server từ chối | SRC-80#L23, SRC-80#L27, SRC-80#L29, SRC-80#L33, SRC-1#L123, SRC-10#L26, SRC-12#L24 |
| R-23 | Trang Đối soát hiện báo cáo đối soát gần nhất theo hub (SPEC-2/R-14): mỗi hub một nhóm có địa chỉ hub, mỗi chênh lệch một dòng với Loại ("Google có, app không có", "App có, Google không chuyển về hub", "Tải lưu lệch"), Địa chỉ (trống với tải lưu lệch), Giá trị app, Giá trị Google, và nút "Đánh dấu đã xem" hoặc nhãn "Đã xem" khi đã xác nhận; trên báo cáo có dòng "Chạy lúc <thời điểm>" theo định dạng thời gian của SRC-149#L22; năm trạng thái: skeleton, chưa có lượt đối soát nào thì câu UI-61 không có bảng (khác với rỗng), có lượt đối soát mà không có chênh lệch thì "Không có chênh lệch nào.", banner "Không tải được báo cáo đối soát. Hãy thử lại." có "Thử lại", và báo cáo; nút "Chạy đối soát" có ở mọi trạng thái trừ đang tải; nút "Chạy đối soát" chạy lại theo yêu cầu (SPEC-2/R-14), khóa khi đang chạy, xong thì báo cáo tải lại; "Đánh dấu đã xem" chỉ cập nhật tải lưu và đánh dấu dòng đó (SPEC-2/R-14), xong thì dòng hiện "Đã xem"; server trả ALREADY_ACKNOWLEDGED thì dòng hiện "Đã xem" kèm dòng nhỏ "Chênh lệch này đã được xác nhận trước đó."; trang có câu ghi chú "Đánh dấu đã xem không sửa gì trên Google. Dùng tạo hoặc xóa tài khoản để sửa." (SPEC-2/R-14) | SRC-80#L23, SRC-80#L27, SRC-1#L337, SRC-8#L40, SRC-149#L22, SRC-149#L64, SRC-149#L65, SRC-149#L66 |
| R-24 | Mọi chữ mới của bản 3.0.0 có đủ hai bản tiếng Việt và tiếng Anh ở mục 12; khi ngôn ngữ là tiếng Anh, mọi nhãn, nút, câu đang tải, rỗng, lỗi và chữ của từng mã lỗi trên các màn hình quản trị dùng cột EN; dữ liệu từ server (địa chỉ, tiêu đề, lời giải thích lỗi của Google, tên bước) hiện nguyên văn ở cả hai ngôn ngữ | SRC-149#L18, SRC-80#L23, SRC-80#L27 |
| R-25 | Chung cho các màn hình mới: job (T-07) và đợt gửi thông báo được hỏi lại trạng thái mỗi 2 giây cho tới khi xong hoặc lỗi, khi rời trang thì ngừng hỏi (chu kỳ 2 giây chờ owner theo ASM-14); một lần hỏi lỗi mạng hay lỗi máy chủ không đổi trạng thái và lần sau hỏi tiếp; 5 lần hỏi lỗi liên tiếp thì ngừng hỏi và hiện banner UI-62 có "Thử lại" (bấm thì hỏi lại ngay); server trả không tìm thấy job hay đợt gửi (404) thì ngừng hỏi và hiện UI-63 (ASM-14); mã của job hay đợt gửi đang xem được giữ trong địa chỉ trang (?job=<mã>, ?announcement=<mã>); rời trang rồi quay lại hay tải lại trang thì trang hỏi lại job hay đợt gửi đó và khôi phục tiến độ, kết quả, nút "Chạy lại", "Xóa tài khoản cũ" và "Gửi lại cho các alias lỗi" (ASM-15); "Chuyển hộp thư khác", "Soạn thông báo mới" hay sửa danh sách nâng cấp thì bỏ mã khỏi địa chỉ; trong lúc chờ một API, nút gửi của màn hình đó khóa, bấm hai lần chỉ có một lời gọi; lỗi 401 kết thúc phiên theo SPEC-1 và về trang đăng nhập; lỗi máy chủ (500 trở lên) hay lỗi mạng của một thao tác hiện "Không thực hiện được. Hãy thử lại." trừ khi rule của màn hình nêu chữ khác | SRC-80#L23, SRC-80#L27, SRC-149#L66 |
| R-26 | Phiên alias mở bất kỳ đường /admin/* thì bị từ chối: trang chuyển về /inbox, không có menu quản trị và không có lời gọi API quản trị (SPEC-1/R-16: chức năng admin chỉ cho admin); chưa đăng nhập hay phiên đã hết hạn mở /admin/* thì về trang đăng nhập, và đăng nhập bằng tài khoản admin xong thì quay lại đúng đường đã mở (ASM-21) | SRC-1#L258, SRC-30#L16, SRC-80#L23 |
| R-27 | Hàng hub ở trạng thái disabled có thêm nút "Xóa hẳn hub" (UI-24), cạnh "Bật hub"; hàng hub enabled không có nút này; bấm nút mở hộp thoại xác nhận nêu địa chỉ hub với câu UI-65, nút "Xóa hẳn hub" và "Hủy" ("Hủy" thì không gọi API); xác nhận thì gọi API xóa hẳn hub (quy tắc xóa hẳn hub rỗng của SPEC-2) kèm xác nhận; thành công thì danh sách tải lại, hub không còn trong danh sách; bị từ chối thì dòng lỗi dưới hàng theo mã (R-16): HUB_HAS_ACCOUNTS dùng câu UI-66, hub chưa tắt (HUB_NOT_DISABLED) và hub còn job đang chạy (HUB_BUSY) dùng câu UI-67, lỗi khác dùng câu chung UI-55; trong lúc chờ nút khóa; 401 do R-25 xử lý | SRC-85#L15 |
| R-28 | Ở bề rộng từ 1280 trở lên, nội dung mỗi trang quản trị chiếm hết bề rộng cột nội dung tới tối đa 1440px và canh giữa khi cột rộng hơn; tiêu đề trang và các nút chính cùng một hàng, nút canh phải; nút chính chỉ là "Tạo alias", "Tạo admin" ở Tài khoản và "Kiểm delegation" ở Hub, các trang khác không đổi chỗ nút; bảng, danh sách, bộ lọc, form, trạng thái đang tải, banner lỗi và câu báo rỗng nằm trong thẻ surface trên nền page, ở mọi trang quản trị kể cả Nâng cấp alias, Chuyển nhân viên thành alias, Thông báo, Đối soát, Nhật ký audit; câu báo rỗng (ở trang có trạng thái rỗng) canh giữa trong thẻ; ô "Địa chỉ hub" rộng tối đa 480px; ở bề rộng 375 các nút chính xuống dòng dưới tiêu đề và không trang nào cuộn ngang (R-06); popup giữ bề rộng hiện có và dùng cùng token thẻ | SRC-137#L28, SRC-137#L29, SRC-137#L30, SRC-137#L34, SRC-138#L25, SRC-138#L34, SRC-138#L43, SRC-138#L48, SRC-149#L57 |

<!-- decision: R-02 -->
| C: Lần tải đầu đã xong | C: Lần tải đầu lỗi | C: Số tài khoản đã tải > 0 | A: Danh sách hiện |
| --- | --- | --- | --- |
| N | - | - | skeleton năm dòng |
| Y | Y | - | banner lỗi và nút Thử lại, không có bảng |
| Y | N | N | câu giải thích, không có nút |
| Y | N | Y | bảng tài khoản |

<!-- decision: R-09 -->
| C: Lần tải đã xong | C: Lần tải lỗi | C: Số hub đã tải > 0 | A: Danh sách hub hiện |
| --- | --- | --- | --- |
| N | - | - | skeleton năm dòng, không có form thêm hub |
| Y | Y | - | banner lỗi và nút Thử lại, có form thêm hub, không có bảng |
| Y | N | N | câu giải thích, có form thêm hub |
| Y | N | Y | bảng hub, có form thêm hub |

<!-- decision: R-14 -->
| C: Dòng của chính mình | C: Vai trò là admin | A: Nút vai trò |
| --- | --- | --- |
| Y | - | không có nút |
| N | Y | "Thu hồi vai trò admin" |
| N | N | "Cấp vai trò admin" |

<!-- decision: R-16 -->
| C: Hub đang bật | C: Server nhận | A: Hàng hub |
| --- | --- | --- |
| Y | Y | danh sách tải lại, huy hiệu "Đã tắt", nút "Bật hub" |
| Y | N | giữ nguyên, dòng lỗi dưới hàng |
| N | Y | danh sách tải lại, huy hiệu "Đang bật", nút "Tắt hub" |
| N | N | giữ nguyên, dòng lỗi dưới hàng |

<!-- decision: R-19 -->
| C: Số địa chỉ sau khi bỏ dòng trống > 0 | C: Có dòng "Sẽ nâng cấp" | A: Nút |
| --- | --- | --- |
| N | - | "Xem trước" khóa, không có "Chạy nâng cấp" |
| Y | N | "Xem trước" mở, "Chạy nâng cấp" khóa |
| Y | Y | "Xem trước" mở, "Chạy nâng cấp" mở |

## 6. Permissions

| Code | Action | BRIEF-1/A-01 Alias user | BRIEF-1/A-02 Admin |
| --- | --- | --- | --- |
| P-01 | Thấy các trang quản trị và icon "Quản trị" trên rail | N | Y |
| P-02 | Thấy danh sách hub và thêm hub trên trang Hub (hành vi theo SPEC-2/R-13 và SPEC-2/P-05) | N | Y |
| P-03 | Đặt lại mật khẩu (mật khẩu tạm) cho tài khoản khác trên trang Tài khoản (hành vi theo SPEC-1/R-14 và SPEC-1/P-04) | N | Y |
| P-04 | Tạo login admin (hành vi theo SPEC-2/P-02 và SPEC-2/R-02) | N | Y |
| P-05 | Cấp hoặc thu hồi vai trò admin của tài khoản khác (hành vi theo SPEC-1/P-05 và SPEC-1/R-17) | N | R-14 |
| P-06 | Xem bước tạo alias và thử lại (hành vi theo SPEC-2/P-02 và SPEC-2/R-04) | N | Y |
| P-07 | Tắt hoặc bật lại hub (hành vi theo SPEC-2/P-05 và SPEC-2/R-13) | N | Y |
| P-08 | Sửa sức chứa hub (hành vi theo SPEC-2/P-12) | N | Y |
| P-09 | Chạy kiểm delegation (hành vi theo SPEC-2/P-06) | N | Y |
| P-10 | Nâng cấp plain alias lên dạng group và hoàn tác (hành vi theo SPEC-2/P-11) | N | Y |
| P-11 | Chuyển hộp thư nhân viên thành alias và xóa tài khoản cũ (hành vi theo SPEC-2/P-09) | N | Y |
| P-12 | Gửi thông báo tới mọi alias (hành vi theo SPEC-2/P-08) | N | Y |
| P-13 | Xem báo cáo đối soát và chạy lại (hành vi theo SPEC-2/P-07) | N | Y |
| P-14 | Đánh dấu đã xem một chênh lệch đối soát (hành vi theo SPEC-2/P-14) | N | Y |

## 7. Flows

### F-01 Xem danh sách tài khoản

1. Admin bấm icon "Quản trị" hoặc mở /admin; trang chuyển tới /admin/accounts (R-12) trong shell chung với menu quản trị (R-01).
2. Danh sách hiện skeleton (S-01, R-02).
3. Có tài khoản thì hiện bảng hoặc thẻ (X-01, R-03); không có thì hiện câu giải thích (X-02).
4. Tải lỗi thì hiện banner lỗi, admin bấm Thử lại (X-03, X-04).
5. Admin lọc hoặc đổi trang thì quay về bước 2 (X-05, X-06, X-07, R-08).

### F-02 Tạo và xóa tài khoản

1. Admin bấm "Tạo alias"; form trống hiện dạng popup trên lớp phủ (R-04); tạo xong hoặc bấm "Hủy" thì popup đóng, tạo lỗi thì popup vẫn mở và hiện lỗi (R-04).
2. Admin bấm "Xóa" ở một tài khoản; hộp thoại xóa hiện, nêu địa chỉ (R-04).
3. Bấm "Hủy" thì đóng và không gọi API; bấm "Xác nhận xóa" thì tài khoản bị xóa theo SPEC-2.

### F-05 Đặt lại mật khẩu

1. Admin bấm "Đặt lại mật khẩu" ở một tài khoản khác; popup nêu địa chỉ hiện ra (R-11, P-03).
2. Admin nhập mật khẩu tạm và bấm "Đặt lại mật khẩu"; lỗi thì popup vẫn mở và hiện lỗi (R-11).
3. Đặt lại xong thì popup hiện dòng xác nhận và nút "Đóng"; bấm "Đóng" hay "Hủy" thì popup đóng (R-11).

### F-03 Xem nhật ký audit

1. Admin bấm "Nhật ký audit" trong menu quản trị; danh sách hiện skeleton (S-05, R-05).
2. Có bản ghi thì hiện bảng hoặc thẻ (X-08); không có thì hiện "Không có bản ghi nào." (X-09).
3. Tải lỗi thì hiện banner lỗi, bấm Thử lại (X-10, X-11); lọc thì quay về bước 1 (X-12, X-13, X-14).

### F-04 Xem và thêm hub

1. Admin bấm "Hub" trong menu quản trị; danh sách hiện skeleton (S-09, R-09).
2. Có hub thì hiện bảng hoặc thẻ (X-15); không có thì hiện "Chưa có hub nào." (X-16); tải lỗi thì hiện banner, bấm Thử lại (X-17, X-18).
3. Admin nhập địa chỉ hub và bấm "Thêm hub"; API trả thành công thì danh sách quay về skeleton rồi hiện lại có hub mới (X-19, X-20, X-21, R-10); bị từ chối thì hiện banner dưới form và danh sách không đổi (R-10).

### F-06 Tạo admin

1. Admin bấm "Tạo admin" ở trang Tài khoản; popup ba ô trống hiện ra (R-13, P-04).
2. Admin nhập và bấm "Tạo admin"; lỗi thì popup vẫn mở, giữ nội dung và hiện lỗi (R-13).
3. Tạo xong thì popup đóng và danh sách tải lại có admin mới (R-13, X-05).

### F-07 Cấp hoặc thu hồi vai trò admin

1. Admin bấm "Cấp vai trò admin" hay "Thu hồi vai trò admin" ở dòng tài khoản khác; popup nêu địa chỉ hiện ra (R-14, P-05).
2. Admin bấm nút chính; alias đang dùng thì popup hiện câu cần xác nhận và nút "Xác nhận cấp", admin bấm để gửi lại kèm xác nhận (R-14).
3. Đổi xong hay không đổi gì thì popup hiện kết quả và nút "Đóng"; bị từ chối thì popup hiện dòng lỗi (R-14).

### F-08 Xem bước tạo alias và thử lại

1. Admin bấm "Xem bước" ở tài khoản "Thiết lập chưa xong"; popup hiện skeleton rồi danh sách bước (S-41, X-65, R-15, P-06); tải lỗi thì banner và Thử lại (X-66, X-67).
2. Admin bấm "Thử lại các bước" (X-68); server nhận thì popup tải lại bước (X-69); từ chối thì hiện dòng lỗi (X-70).
3. Admin bấm "Đóng"; danh sách tài khoản tải lại (R-15).

### F-09 Tắt, bật hub, sửa sức chứa và kiểm delegation

1. Admin bấm "Tắt hub" hay "Bật hub" ở một hàng; xong thì danh sách tải lại, bị từ chối thì dòng lỗi dưới hàng (R-16, P-07).
2. Admin bấm "Sửa sức chứa", nhập số từ 1 đến 30 và bấm "Lưu"; xong thì popup đóng và danh sách tải lại (R-17, P-08).
3. Admin bấm "Kiểm delegation"; vùng kết quả hiện skeleton rồi bảng kết quả (X-22, X-23, R-18, P-09); lỗi thì banner và Thử lại (X-24, X-26); bấm lại thì chạy lần nữa (X-25).

### F-10 Nâng cấp alias

1. Admin mở "Nâng cấp alias", dán danh sách địa chỉ và bấm "Xem trước" (X-27, R-19, P-10); xem trước lỗi thì banner và Thử lại (X-29, X-30), sửa danh sách thì về bước nhập (X-32, X-35, X-37).
2. Bảng xem trước hiện (X-28); admin bấm "Chạy nâng cấp" (X-31); tiến trình job hiện (R-25).
3. Job xong thì kết quả từng địa chỉ (X-33); job dừng thì banner nêu địa chỉ dừng, admin xem trước và chạy lại (X-34, X-36).
4. Admin bấm "Hoàn tác" ở một dòng để khôi phục plain alias (R-19).

### F-11 Chuyển nhân viên thành alias

1. Admin mở "Chuyển nhân viên thành alias", nhập bốn ô và bấm "Xem trước" (X-38, R-20, P-11); lỗi thì banner và Thử lại (X-40, X-41, X-49).
2. Xem trước hiện bước dự kiến (X-39); admin bấm "Chạy chuyển đổi" (X-42) hoặc sửa ô (X-43).
3. Job xong thì hiện kết quả (X-44); job dừng thì hiện bước lỗi và thư chưa chép, admin có thể chấp nhận bỏ các thư đã liệt kê và bấm "Chạy lại" (X-45, X-46).
4. Admin bấm "Xóa tài khoản cũ", đọc hộp thoại và bấm "Xóa" (X-47, R-21); rồi "Chuyển hộp thư khác" (X-48).

### F-12 Gửi thông báo

1. Admin mở "Thông báo", nhập tiêu đề và nội dung, bấm "Gửi" (X-50, R-22, P-12); server từ chối thì về soạn với dòng lỗi (X-52).
2. Hộp thoại "Gửi <tiêu đề> tới N alias?" hiện (X-51); "Hủy" thì về soạn (X-53); "Xác nhận gửi" thì bắt đầu gửi (X-54) hoặc bị từ chối (X-58).
3. Gửi xong thì hiện tổng, số đã gửi và lỗi theo alias (X-55); admin bấm "Gửi lại cho các alias lỗi" (X-56) hoặc "Soạn thông báo mới" (X-57).

### F-13 Đối soát

1. Admin mở "Đối soát"; skeleton rồi báo cáo hoặc "Không có chênh lệch nào." (S-37, X-59, X-60, R-23, P-13); lỗi thì banner và Thử lại (X-61, X-62).
2. Admin bấm "Đánh dấu đã xem" ở một chênh lệch; dòng hiện "Đã xem" (R-23, P-14).
3. Admin bấm "Chạy đối soát"; xong thì báo cáo tải lại (X-63, X-64).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |
| AC-01 | Admin, màn hình rộng 1280 | Mở /admin | Trang chuyển tới /admin/accounts; có thanh phiên, cột icon có icon "Quản trị" đang là mục mở, cột menu có đúng bảy mục "Tài khoản", "Hub", "Nâng cấp alias", "Chuyển nhân viên thành alias", "Thông báo", "Đối soát", "Nhật ký audit" theo thứ tự đó; không có ba thẻ lớn | R-01, R-12, P-01, F-01 |
| AC-02 | Admin, màn hình rộng 375 | Mở /admin/accounts rồi bấm ☰ | Trước khi bấm không thấy cột icon và cột menu; ngăn kéo mở có icon "Quản trị" và bảy mục menu quản trị theo thứ tự của AC-01; trang không cuộn ngang; bấm "Hub" thì /admin/hubs mở và ngăn kéo đóng | R-01, R-06 |
| AC-03 | Admin | Mở /admin/accounts | Mục menu "Tài khoản" là trang hiện tại (nền accent-soft, chữ accent-soft-text); sáu mục còn lại không phải; tiêu đề trang là "Tài khoản" | R-01 |
| AC-04 | API trả lời chậm, có 3 tài khoản | Mở /admin/accounts | Hiện đúng 5 dòng skeleton, rồi 3 tài khoản; skeleton biến mất | R-02, X-01, F-01 |
| AC-05 | 0 tài khoản | Mở /admin/accounts | Hiện "Không có tài khoản nào." và không có bảng, không có nút nào trong vùng danh sách | R-02, X-02 |
| AC-06 | API trả lỗi ở lần tải đầu | Mở /admin/accounts | Hiện banner "Không tải được danh sách tài khoản. Hãy thử lại." có nút "Thử lại", không có bảng | R-02, X-03 |
| AC-07 | Đang ở trạng thái của AC-06, API đã hồi phục với 3 tài khoản | Bấm "Thử lại" | Hiện 5 dòng skeleton rồi 3 tài khoản; banner biến mất | R-02, X-04, F-01 |
| AC-08 | 3 tài khoản với trạng thái Đang bật, Đang chờ dọn, Đã tắt; màn hình rộng 1280 | Mở /admin/accounts | Bảng sáu cột đúng thứ tự; huy hiệu "Đang bật" màu #b8380f, "Đang chờ dọn" màu #b91c1c, "Đã tắt" màu #5c5d5d | R-03 |
| AC-09 | Một tài khoản có địa chỉ 80 ký tự; màn hình rộng 375 | Mở /admin/accounts | Mỗi tài khoản là một thẻ; địa chỉ không làm trang cuộn ngang; không có nút "Chi tiết"; địa chỉ, nút "Đặt lại mật khẩu", "Tắt login" và "Xóa" nằm trong khung nhìn và bấm được | R-03, R-06 |
| AC-10 | 51 tài khoản | Mở /admin/accounts rồi bấm "Trang sau" | Trang 1 có 50 tài khoản, dòng "Trang 1 (51 tài khoản)", "Trang trước" khóa và "Trang sau" bật; sau khi bấm có 1 tài khoản, "Trang sau" khóa | R-08, X-05 |
| AC-11 | 50 tài khoản | Mở /admin/accounts | Có 50 tài khoản, cả "Trang trước" và "Trang sau" đều khóa | R-08 |
| AC-12 | Danh sách có tài khoản | Bấm "Tạo alias" | Popup nằm giữa màn hình trên lớp phủ, hiện form bốn trường (Địa chỉ alias, Tên hiển thị, Mật khẩu, Hub) với nút "Tạo alias" nền #3f4040 chữ #ffffff và nút "Hủy" | R-04, F-02 |
| AC-13 | Form tạo alias, API trả mã ACCOUNT_ADDRESS_EXISTS | Bấm "Tạo alias" | Hiện dòng "Địa chỉ này đã có tài khoản." màu #b91c1c và form vẫn giữ nội dung đã nhập | R-04, R-07 |
| AC-14 | Danh sách có tài khoản "lan0@example.test" | Bấm "Xóa" ở tài khoản đó | Hộp thoại nằm giữa màn hình trên lớp phủ, nêu "lan0@example.test", nút "Xác nhận xóa" nền #b91c1c và nút "Hủy" | R-04, F-02 |
| AC-15 | Hộp thoại xóa đang mở, màn hình rộng 375 | Bấm "Hủy" | Hộp thoại đóng, 0 lời gọi API xóa; lúc mở, chiều rộng hộp thoại không vượt chiều rộng khung nhìn | R-04, R-06, F-02 |
| AC-16 | Danh sách có tài khoản | Bấm vào địa chỉ của tài khoản | Popup nằm giữa màn hình trên lớp phủ, hiện địa chỉ, tên hiển thị, vai trò, hub (nếu có), trạng thái và nút "Đóng"; bấm "Đóng" thì popup đóng; ở bề rộng 375 popup không vượt khung nhìn | R-04, R-06 |
| AC-17 | API tắt login trả mã LAST_ADMIN | Bấm "Tắt login" ở admin cuối | Hiện "Không thực hiện được: đây là admin đang bật cuối cùng." màu #b91c1c gần bảng; trạng thái tài khoản không đổi | R-07 |
| AC-18 | API audit trả lời chậm, có 3 bản ghi | Mở /admin/audit | Hiện đúng 5 dòng skeleton, rồi 3 bản ghi | R-05, X-08, F-03 |
| AC-19 | 0 bản ghi | Mở /admin/audit | Hiện "Không có bản ghi nào." và không có bảng | R-05, X-09 |
| AC-20 | API audit trả lỗi | Mở /admin/audit rồi bấm "Thử lại" khi API hồi phục | Trước: banner "Không tải được nhật ký audit. Hãy thử lại." có nút "Thử lại"; sau: skeleton rồi 3 bản ghi | R-05, X-10, X-11, F-03 |
| AC-21 | API audit trả đủ 50 bản ghi ở trang đầu | Mở /admin/audit rồi bấm "Xem thêm" | Có 50 dòng và nút "Xem thêm" ở cuối; sau khi bấm và API trả 2 bản ghi nữa, có 52 dòng và nút biến mất | R-05 |
| AC-22 | 14 bản ghi, màn hình rộng 375 | Mở /admin/audit | Mỗi bản ghi là một thẻ có đủ sáu trường; trang không cuộn ngang | R-05, R-06 |
| AC-23 | Phiên alias | Mở /admin | Bị từ chối: trang chuyển về /inbox; không có menu quản trị và cột icon không có "Quản trị" | P-01 |
| AC-24 | Danh sách tài khoản đang ở trạng thái rỗng (S-03), rồi ở trạng thái lỗi (S-04) | Nhập "lan" và bấm "Lọc" | Mỗi lần đều hiện 5 dòng skeleton rồi kết quả mới; banner lỗi của lần trước biến mất | R-02, X-06, X-07 |
| AC-25 | Nhật ký audit đang có 14 bản ghi, rồi rỗng, rồi lỗi | Nhập tài khoản "lan0@example.test" và bấm "Lọc" | Mỗi lần đều hiện 5 dòng skeleton rồi kết quả mới | R-05, X-12, X-13, X-14 |
| AC-26 | API hub trả lời chậm, có 3 hub theo thứ tự thêm hub-1, hub-2, hub-3 | Mở /admin/hubs | Hiện đúng 5 dòng skeleton và chưa có form thêm hub, rồi 3 hub theo thứ tự hub-1, hub-2, hub-3 và form thêm hub; skeleton biến mất | R-09, R-10, X-15, F-04 |
| AC-27 | 0 hub | Mở /admin/hubs | Hiện "Chưa có hub nào." và không có bảng, không có nút "Thử lại"; form thêm hub vẫn có | R-09, R-10, X-16 |
| AC-28 | API hub trả lỗi ở lần tải đầu, rồi hồi phục với 3 hub | Mở /admin/hubs rồi bấm "Thử lại" | Trước: banner "Không tải được danh sách hub." có nút "Thử lại", có form thêm hub, không có bảng; sau: 5 dòng skeleton rồi 3 hub, banner biến mất | R-09, X-17, X-18 |
| AC-29 | hub-1 bật có tải Google 10 và sức chứa 30; hub-2 tắt có tải Google 0 và sức chứa 30; hub-3 bật có tải Google 30 và sức chứa 30; màn hình rộng 1280 | Mở /admin/hubs | Bảng bốn cột (Địa chỉ, Trạng thái, Tải, Thao tác); hàng 1 là hub-1 ghi "Đang bật" màu #b8380f, "10/30" và hai nút "Tắt hub", "Sửa sức chứa"; hàng 2 là hub-2 ghi "Đã tắt" màu #5c5d5d, "0/30" và hai nút "Bật hub", "Sửa sức chứa"; hàng 3 ghi "30/30" kèm "Không nhận alias mới"; hàng 1 và 2 không có "Không nhận alias mới" (hàng 2 đã tắt chỉ có huy hiệu "Đã tắt"); trên bảng có nút "Kiểm delegation" | R-09 |
| AC-30 | Một hub có địa chỉ 80 ký tự không có dấu cách | Mở /admin/hubs ở bề rộng 1280 rồi ở bề rộng 375 | Cả hai bề rộng trang không cuộn ngang; ở 1280 địa chỉ không đè lên cột Trạng thái, Tải và Thao tác; ở 375 mỗi hub là một thẻ có đủ bốn trường | R-09, R-06 |
| AC-31 | Danh sách có 3 hub; API thêm hub chấp nhận hub6 và tải lại chậm | Nhập " hub6@example.test " (có dấu cách hai đầu) và bấm "Thêm hub" | Lời gọi thêm hub mang địa chỉ "hub6@example.test"; hiện 5 dòng skeleton và form thêm hub biến mất; rồi bảng có 4 hub, hàng cuối là hub6 ghi "Đang bật" và "0/30", ô địa chỉ trống; nút "Thêm hub" nền #3f4040 chữ #ffffff | R-10, X-19, F-04 |
| AC-32 | 0 hub; API thêm hub chấp nhận hub6 | Nhập địa chỉ hub6 và bấm "Thêm hub" | Hiện skeleton rồi bảng có đúng 1 hub là hub6 ghi "Đang bật"; "Chưa có hub nào." biến mất | R-10, X-20 |
| AC-33 | Danh sách đang ở trạng thái lỗi; API đã hồi phục và chấp nhận hub6 | Nhập địa chỉ hub6 và bấm "Thêm hub" | Hiện skeleton rồi bảng có hub6; banner "Không tải được danh sách hub." biến mất | R-10, X-21 |
| AC-34 | API thêm hub trả mã HUB_IMPERSONATION_FAILED kèm lời giải thích dài "Các scope sau chưa được ủy quyền cho delegation: https://www.googleapis.com/auth/gmail.modify,https://www.googleapis.com/auth/gmail.settings.sharing,https://www.googleapis.com/auth/calendar. Hãy ủy quyền rồi chạy lại health check."; màn hình rộng 375 | Nhập hub7 và bấm "Thêm hub" | Banner màu #b91c1c ngay dưới form hiện đúng nguyên văn lời giải thích; trang không cuộn ngang; danh sách không có hub7; ô địa chỉ vẫn là hub7 | R-10, R-06 |
| AC-35 | API thêm hub trả lần lượt HUB_ALREADY_EXISTS, HUB_IS_DIRECTORY_ADMIN, HUB_NOT_LICENSED_USER | Bấm "Thêm hub" ba lần | Banner lần lượt "Địa chỉ này đã là hub.", "Địa chỉ này là quản trị viên directory, không thể làm hub.", "Địa chỉ này không phải người dùng Workspace có licence."; mỗi lần danh sách không đổi | R-10 |
| AC-36 | API thêm hub trả lần lượt HUB_IMPERSONATION_FAILED không kèm lời giải thích, mã 400 INVALID_HUB_INPUT, mã 500, và mất kết nối | Bấm "Thêm hub" bốn lần | Hai lần đầu banner "Không thêm được hub. Hãy kiểm tra địa chỉ rồi thử lại."; hai lần sau banner "Không thêm được hub. Hãy thử lại."; danh sách không đổi | R-10 |
| AC-37 | Banner lỗi thêm hub đang hiện | Gõ một ký tự vào ô địa chỉ | Banner biến mất; danh sách không đổi | R-10 |
| AC-38 | Ô địa chỉ hub trống | Mở /admin/hubs, rồi nhập "   " (ba dấu cách) | Nút "Thêm hub" khóa ở cả hai lúc; 0 lời gọi thêm hub | R-10 |
| AC-39 | API thêm hub trả lời chậm | Nhập hub6 và bấm "Thêm hub" hai lần | Nút khóa cho tới khi API trả lời; chỉ có 1 lời gọi thêm hub | R-10 |
| AC-40 | Admin, màn hình rộng 1280 rồi 375 | Mở /admin/hubs | Ở 1280 menu quản trị có bảy mục nằm trong khung nhìn, "Hub" là trang hiện tại, "Tài khoản" không phải; ở 375 trong ngăn kéo ☰ "Hub" là trang hiện tại; trang không cuộn ngang ở cả hai bề rộng | R-01, R-06 |
| AC-41 | Phiên alias | Mở /admin/hubs | Bị từ chối: trang chuyển về /inbox; không có menu quản trị và 0 lời gọi API hub | P-01, P-02 |
| AC-42 | Danh sách đang ở trang 1 với bộ lọc "lan"; popup tạo alias đang mở với địa chỉ "lan1@example.test", tên "Lan", mật khẩu "Lan@12345" và một hub | Bấm "Tạo alias" và API trả thành công | Popup đóng; danh sách tải lại, vẫn ở trang 1 với bộ lọc "lan" và có "lan1@example.test"; không có thông báo nào khác hiện ra | R-04, F-02 |
| AC-43 | Popup tạo alias đang mở, ô "Địa chỉ alias" đã nhập "lan2@example.test" | Bấm ra vùng lớp phủ ngoài popup, rồi nhấn Esc, rồi bấm "Hủy" | Sau khi bấm lớp phủ và nhấn Esc popup vẫn mở và ô còn "lan2@example.test"; sau khi bấm "Hủy" popup đóng; 0 lời gọi API tạo | R-04, F-02 |
| AC-44 | Popup tạo alias đang mở với địa chỉ "lan0@example.test"; API trả mã ACCOUNT_ADDRESS_EXISTS | Bấm "Tạo alias" | Popup vẫn mở; bên trong popup hiện "Địa chỉ này đã có tài khoản." màu #b91c1c; các ô giữ nội dung đã nhập | R-04, R-07, F-02 |
| AC-45 | Popup tạo alias đang mở với nội dung hợp lệ; API chưa trả lời | Bấm "Tạo alias" hai lần liên tiếp | Sau lần bấm đầu nút "Tạo alias" bị khóa và hiện "Đang tạo…"; đúng 1 lời gọi API tạo | R-04 |
| AC-46 | Popup tạo alias đã được nhập địa chỉ "lan0@example.test", tên "Lan" và mật khẩu "Lan@12345", bấm "Tạo alias" và API trả ACCOUNT_ADDRESS_EXISTS, rồi bấm "Hủy"; lần khác tạo xong "lan4@example.test" | Bấm "Tạo alias" ở trang Tài khoản để mở lại popup (sau mỗi trường hợp) | Ba ô Địa chỉ alias, Tên hiển thị, Mật khẩu trống; không còn dòng lỗi | R-04, F-02 |
| AC-47 | Màn hình rộng 375, cao 640 | Mở popup tạo alias | Chiều rộng popup không vượt chiều rộng khung nhìn; trang không cuộn ngang; nút "Tạo alias" và "Hủy" thấy và bấm được | R-04, R-06 |
| AC-48 | Admin "an.admin@example.test" đăng nhập; danh sách có "an.admin@example.test", admin khác "binh.admin@example.test", alias "lan0@example.test" đang bật và alias "lan9@example.test" đã tắt; màn hình rộng 1280 rồi 375 | Mở /admin/accounts | Dòng và thẻ của "lan0@example.test", "lan9@example.test" và "binh.admin@example.test" có nút "Đặt lại mật khẩu"; dòng "lan0@example.test" có "Tắt login" và "Xóa"; dòng và thẻ của "an.admin@example.test" không có nút "Đặt lại mật khẩu"; không dòng hay thẻ nào có nút "Chi tiết" | R-03, P-03 |
| AC-49 | Danh sách có alias "lan0@example.test" | Bấm "Đặt lại mật khẩu" ở tài khoản đó | Popup nằm giữa màn hình trên lớp phủ, nêu "lan0@example.test", có ô "Mật khẩu tạm" trống, nút "Đặt lại mật khẩu" nền #3f4040 chữ #ffffff và nút "Hủy"; ở bề rộng 375, với một địa chỉ 80 ký tự, popup không vượt khung nhìn và địa chỉ không làm popup cuộn ngang; nút "Đặt lại mật khẩu" bị khóa khi ô trống | R-11, R-06, F-05 |
| AC-50 | Popup đặt lại mật khẩu của "lan0@example.test" đang mở; API trả thành công | Nhập "Temp1234!" và bấm "Đặt lại mật khẩu", rồi bấm "Đóng" | Đúng 1 lời gọi đặt mật khẩu tạm cho "lan0@example.test" với mật khẩu "Temp1234!"; popup hiện "Đã đặt mật khẩu tạm cho lan0@example.test. Người dùng phải đổi mật khẩu ở lần đăng nhập sau." và nút "Đóng"; sau khi bấm "Đóng" popup đóng | R-11, F-05 |
| AC-51 | Popup đặt lại mật khẩu đang mở | Nhập "temp1234" (thiếu chữ hoa và ký tự đặc biệt theo SPEC-1/R-04) và bấm "Đặt lại mật khẩu"; lần khác API trả 404 | Lần đầu popup vẫn mở, bên trong hiện đúng hai dòng màu #b91c1c, mỗi dòng một luật vi phạm, ô vẫn là "temp1234"; lần sau popup vẫn mở và hiện "Không đặt lại được mật khẩu. Hãy thử lại." màu #b91c1c | R-11, F-05 |
| AC-52 | Popup đặt lại mật khẩu đang mở với "Temp1234!"; API chưa trả lời | Bấm "Đặt lại mật khẩu" hai lần liên tiếp | Sau lần bấm đầu nút bị khóa và hiện "Đang đặt lại…"; đúng 1 lời gọi API | R-11 |
| AC-53 | Popup đặt lại mật khẩu đang mở, ô đã nhập "Temp1234!" | Bấm ra vùng lớp phủ, rồi nhấn Esc, rồi bấm "Hủy" | Sau khi bấm lớp phủ và nhấn Esc popup vẫn mở và ô còn "Temp1234!"; sau khi bấm "Hủy" popup đóng; 0 lời gọi API | R-11, F-05 |
| AC-54 | Danh sách có "lan0@example.test"; màn hình rộng 1280 rồi 375 | Bấm vào địa chỉ "lan0@example.test"; lần khác đưa tiêu điểm tới địa chỉ bằng phím Tab rồi nhấn Enter, lần khác nữa nhấn Space | Mỗi lần popup chi tiết của "lan0@example.test" mở; chữ địa chỉ màu #b8380f; địa chỉ có vai trò nút với trình đọc màn hình | R-03, R-04 |
| AC-55 | Phiên alias | Mở /admin/accounts | Bị từ chối: trang chuyển về /inbox; không có nút "Đặt lại mật khẩu" hay popup đặt lại mật khẩu nào | P-03, P-01 |
| AC-56 | Popup đặt lại mật khẩu của "lan0@example.test" đã nhập "Temp1234!" rồi bấm "Hủy"; lần khác đã đặt lại xong rồi bấm "Đóng" | Bấm "Đặt lại mật khẩu" ở "lan1@example.test" | Popup nêu "lan1@example.test", ô "Mật khẩu tạm" trống, không có dòng lỗi hay dòng xác nhận | R-11, F-05 |
| AC-57 | Admin ở /admin/hubs, màn hình rộng 1280 | Bấm icon "Quản trị" trên cột icon | /admin/accounts mở; "Quản trị" là mục đang mở trên cột icon; cột menu là menu quản trị bảy mục | R-01, R-12, P-01 |
| AC-58 | Phiên alias, màn hình rộng 1280 rồi 375 | Mở /inbox, rồi mở ngăn kéo ☰ ở 375 | Cột icon và ngăn kéo không có "Quản trị" | R-01, P-01 |
| AC-59 | Phiên alias | Mở lần lượt /admin/upgrades, /admin/conversions, /admin/announcements, /admin/reconciliation | Bị từ chối: mỗi lần trang chuyển về /inbox; 0 lời gọi API quản trị; không có nút "Tạo admin", "Kiểm delegation", "Xem trước", "Gửi" hay "Chạy đối soát" nào | P-04, P-05, P-06, P-07, P-08, P-09, P-10, P-11, P-12, P-13, P-14 |
| AC-60 | Admin ở /admin/accounts | Bấm "Tạo admin" | Popup giữa màn hình trên lớp phủ có ba ô trống "Địa chỉ admin", "Tên hiển thị", "Mật khẩu" (ô mật khẩu che ký tự), không có ô Hub, nút "Tạo admin" nền #3f4040 chữ #ffffff và nút "Hủy" | R-13, F-06, P-04 |
| AC-61 | Danh sách ở trang 1 với bộ lọc "admin"; popup tạo admin có "cuong.admin@example.test", "Cường", "Cuong@12345"; API trả 201 | Bấm "Tạo admin" | Đúng 1 lời gọi tạo admin; popup đóng; danh sách tải lại vẫn trang 1 bộ lọc "admin" và có "cuong.admin@example.test" với vai trò "Admin", hub trống | R-13, F-06 |
| AC-62 | Popup tạo admin; API trả 400 với hai lỗi đầu vào (tên hiển thị rỗng và mật khẩu yếu); lần khác trả 409 vì địa chỉ là group "sales@example.test" | Bấm "Tạo admin" | Lần đầu popup vẫn mở, hiện đúng hai dòng lỗi màu #b91c1c cùng lúc và giữ nội dung; lần sau hiện dòng lỗi xung đột có "sales@example.test"; 0 tài khoản mới trong danh sách | R-13, F-06 |
| AC-63 | Popup tạo admin, API chưa trả lời; lần khác bấm ra lớp phủ và nhấn Esc | Bấm "Tạo admin" hai lần | Nút khóa và hiện "Đang tạo…", đúng 1 lời gọi; bấm lớp phủ hay Esc không đóng popup; mở lại sau "Hủy" thì ba ô trống | R-13 |
| AC-64 | Admin "an.admin@example.test" đăng nhập; danh sách có "an.admin@example.test", "binh.admin@example.test" và alias "lan0@example.test" | Mở /admin/accounts | Dòng "lan0@example.test" có "Cấp vai trò admin"; dòng "binh.admin@example.test" có "Thu hồi vai trò admin"; dòng "an.admin@example.test" không có nút vai trò nào | R-14, P-05 |
| AC-65 | Alias "lan0@example.test" có hub; API cấp trả 409 CONFIRMATION_REQUIRED, rồi 200 {changed: true} khi có xác nhận | Bấm "Cấp vai trò admin", bấm nút chính, rồi bấm "Xác nhận cấp", rồi "Đóng" | Sau lần đầu popup hiện "Đây là alias đang dùng. Khi là admin, tài khoản không còn quyền hộp thư nhưng vẫn giữ địa chỉ và vị trí trên hub. Mọi phiên đang mở của tài khoản sẽ kết thúc." và nút "Xác nhận cấp"; lời gọi thứ hai mang xác nhận; popup hiện "Đã đổi vai trò. Mọi phiên của tài khoản đã kết thúc."; sau "Đóng" danh sách tải lại; tổng 2 lời gọi | R-14, F-07 |
| AC-66 | API cấp trả 200 {changed: false} | Bấm "Cấp vai trò admin" rồi nút chính | Popup hiện "Vai trò không thay đổi." và nút "Đóng" | R-14, F-07 |
| AC-67 | API thu hồi trả lần lượt 409 LAST_ADMIN, 409 ADMIN_ONLY_LOGIN, 403, 404, 500 | Bấm "Thu hồi vai trò admin" rồi nút chính năm lần | Popup vẫn mở và hiện lần lượt "Không thu hồi được: đây là admin cuối cùng.", "Không thu hồi được: đây là login chỉ có vai trò admin, không có hộp thư.", "Không thực hiện được: không đổi vai trò của chính mình, và chỉ admin mới đổi được.", "Tài khoản không còn tồn tại.", "Không đổi được vai trò. Hãy thử lại." màu #b91c1c | R-14, F-07 |
| AC-68 | Alias "lan5@example.test" ở setup incomplete, bước "group" xong, bước "send-as" lỗi với lỗi "quota exceeded"; alias "lan0@example.test" đang bật | Mở /admin/accounts rồi bấm "Xem bước" ở "lan5@example.test" | Chỉ dòng "lan5@example.test" có "Xem bước"; popup hiện 5 dòng skeleton rồi bước "group" ghi "Xong" và bước "send-as" ghi "Lỗi" kèm "quota exceeded"; có nút "Thử lại các bước" và "Đóng" | R-15, S-41, X-65, F-08, P-06 |
| AC-69 | Popup bước của "lan5@example.test"; API thử lại trả 202 rồi bước "send-as" xong; lần khác trả 409 "đang xử lý" | Bấm "Thử lại các bước" | Lần đầu nút khóa khi chờ, popup tải lại và bước "send-as" ghi "Xong"; lần sau popup giữ danh sách và hiện "Tài khoản này đang được xử lý. Hãy thử lại sau." màu #b91c1c | R-15, X-68, X-69, X-70, F-08 |
| AC-70 | API bước trả lỗi ở lần tải đầu rồi hồi phục | Bấm "Xem bước", rồi "Thử lại" | Trước: banner "Không tải được các bước. Hãy thử lại." có "Thử lại"; sau: skeleton rồi danh sách bước | R-15, X-66, X-67 |
| AC-71 | hub-2@example.test đang bật, 0 alias; API tắt trả thành công | Bấm "Tắt hub" ở hub-2, rồi "Hủy"; rồi bấm "Tắt hub" lần nữa và bấm "Tắt hub" trong hộp thoại | Hộp thoại nêu "hub-2@example.test" và câu "Tắt hub hub-2@example.test? Hub sẽ không nhận alias mới. Bật lại cần app vẫn mạo danh được hộp thư này."; sau "Hủy" 0 lời gọi; sau khi xác nhận đúng 1 lời gọi, danh sách tải lại, hub-2 ghi "Đã tắt" và có nút "Bật hub"; bấm "Bật hub" thì không có hộp thoại | R-16, F-09, P-07 |
| AC-72 | hub-1 đang bật có 10 alias; API tắt trả HUB_HAS_ACCOUNTS | Bấm "Tắt hub" ở hub-1 rồi xác nhận | Dưới hàng hub-1 hiện "Không tắt được: hub còn alias. Muốn ngừng hub thì retire." màu #b91c1c; hub-1 vẫn "Đang bật" | R-16 |
| AC-73 | hub-2 đã tắt; API bật trả HUB_IMPERSONATION_FAILED kèm "Delegation chưa ủy quyền scope gmail.modify."; lần khác trả 409 HUB_ALREADY_ENABLED | Bấm "Bật hub" ở hub-2 | Lần đầu dưới hàng hiện đúng "Delegation chưa ủy quyền scope gmail.modify."; lần sau hiện "Hub này đã được bật."; hub-2 vẫn "Đã tắt" ở lần đầu | R-16 |
| AC-74 | hub-1 có sức chứa 30 | Bấm "Sửa sức chứa" rồi nhập lần lượt 0, 31, 2.5, rỗng, "1e1", "+5", " 5", "-0", "05", 1, 29, 30 | Popup nêu địa chỉ hub-1, ô điền sẵn 30, dòng "Từ 1 đến 30."; nút "Lưu" khóa với 0, 31, 2.5, rỗng, "1e1", "+5", " 5", "-0" và 30 (bằng sức chứa hiện tại); mở với "05", 1 và 29 | R-17, F-09, P-08 |
| AC-75 | hub-1 có tải 10, sức chứa 30; API lưu trả 200 | Nhập 5 và bấm "Lưu" | Đúng 1 lời gọi với sức chứa 5; popup đóng; danh sách tải lại; hàng hub-1 ghi "10/5" kèm "Không nhận alias mới" | R-17 |
| AC-76 | API lưu sức chứa trả 400 INVALID_CAPACITY | Nhập 12 và bấm "Lưu" | Popup vẫn mở, hiện "Sức chứa phải là số nguyên từ 1 đến 30." màu #b91c1c; ô vẫn là 12 | R-17 |
| AC-77 | API kiểm delegation trả chậm 3 kết quả: admin@example.test scope directory đạt; hub-1 scope gmail.modify đạt; hub-1 scope calendar lỗi với "Thiếu scope calendar." | Bấm "Kiểm delegation" ở /admin/hubs | Nút khóa và vùng kết quả hiện skeleton; rồi dòng "2/3 đạt" và bảng ba dòng theo thứ tự đó, dòng 3 ghi "Lỗi" màu #b91c1c và "Thiếu scope calendar." | R-18, X-22, X-23, F-09, P-09 |
| AC-78 | API kiểm delegation trả 500 rồi hồi phục; lần khác đã có kết quả | Bấm "Kiểm delegation", rồi "Thử lại"; lần khác bấm "Kiểm delegation" lần nữa | Trước: banner "Không kiểm được delegation. Hãy thử lại." có "Thử lại"; sau: bảng kết quả; bấm lại thì skeleton rồi kết quả mới | R-18, X-24, X-25, X-26 |
| AC-79 | Admin ở /admin/upgrades, ô trống; rồi nhập "  \n\n  " | Nhìn nút | "Xem trước" khóa ở cả hai lúc; không có "Chạy nâng cấp"; 0 lời gọi | R-19, F-10, P-10 |
| AC-80 | Nhập " a1@example.test \n\nb1@example.test\nadmin1@example.test\nc1@example.test"; xem trước trả upgrade, already_group, skipped_admin, not_plain_alias | Bấm "Xem trước" | Lời gọi mang đúng bốn địa chỉ a1, b1, admin1, c1 không dấu cách; bảng bốn dòng theo thứ tự đó ghi "Sẽ nâng cấp", "Đã ở dạng group", "Login admin, bỏ qua", "Không phải plain alias, bỏ qua"; dòng b1 có "Hoàn tác"; "Chạy nâng cấp" mở | R-19, X-27, X-28 |
| AC-81 | Xem trước trả bốn dòng không có dòng nào "Sẽ nâng cấp" | Bấm "Xem trước" | "Chạy nâng cấp" khóa | R-19 |
| AC-82 | Xem trước có a1 "Sẽ nâng cấp"; job chạy 4 giây rồi xong với a1 done, downtime 1200 ms | Bấm "Chạy nâng cấp" | Tiến trình "Đang chạy…" hiện và trang hỏi lại job mỗi 2 giây; rồi dòng a1 ghi "Đã nâng cấp" và "Không nhận thư: 2 giây" kèm nút "Hoàn tác" | R-19, R-25, X-31, X-33 |
| AC-83 | Job nâng cấp a1, a2, a3 dừng ở a2 với lỗi "mail list changed" | Đợi job kết thúc | a1 ghi "Đã nâng cấp", a2 ghi "Lỗi" kèm "mail list changed"; banner "Nâng cấp dừng ở a2@example.test. Sửa lỗi rồi xem trước và chạy lại; địa chỉ đã nâng cấp sẽ được bỏ qua." | R-19, X-34, F-10 |
| AC-84 | Ở trạng thái của AC-83; sửa danh sách; lần khác bấm "Xem trước" | Thao tác | Sửa danh sách thì bảng kết quả biến mất (về nhập); bấm "Xem trước" thì xem trước chạy lại | R-19, X-35, X-36, X-32 |
| AC-85 | Xem trước trả 500 rồi hồi phục | Bấm "Xem trước", rồi "Thử lại"; lần khác sửa danh sách | Trước: banner "Không xem trước được. Hãy thử lại." có "Thử lại"; sau: bảng xem trước; sửa danh sách thì banner biến mất | R-19, X-29, X-30, X-37 |
| AC-86 | Dòng b1@example.test "Đã ở dạng group"; API hoàn tác trả thành công; lần khác trả UPGRADE_NOT_GROUP | Bấm "Hoàn tác" ở b1, rồi "Hủy"; rồi "Hoàn tác" và "Hoàn tác" trong hộp thoại | Hộp thoại nêu "Hoàn tác b1@example.test về plain alias? Địa chỉ có thể không nhận thư trong lúc khôi phục."; sau "Hủy" 0 lời gọi; sau khi xác nhận lần đầu dòng b1 hiện "Đã hoàn tác về plain alias"; lần sau hiện "Địa chỉ này không ở dạng group, không hoàn tác được." màu #b91c1c | R-19, F-10 |
| AC-87 | Admin ở /admin/conversions; hub-1 chọn được | Nhập "nv1@example.test", chọn hub-1 và bấm "Xem trước"; xem trước trả 3 bước và đạt | Đúng 1 lời gọi xem trước mang nv1 và hub-1; danh sách 3 bước theo thứ tự server trả; "Chạy chuyển đổi" khóa khi "Tên hiển thị" hoặc "Mật khẩu" trống và mở khi đủ bốn ô | R-20, X-38, X-39, F-11, P-11 |
| AC-88 | Xem trước trả không đạt; lần khác API xem trước trả 500 rồi hồi phục | Bấm "Xem trước"; rồi "Thử lại"; rồi sửa ô | Không đạt thì "Chạy chuyển đổi" khóa; lỗi 500 thì banner "Không xem trước được. Hãy thử lại." có "Thử lại", thử lại thì xem trước hiện; sửa ô thì về nhập | R-20, X-40, X-41, X-43, X-49 |
| AC-89 | Xem trước đạt, đủ bốn ô; job chạy rồi xong và báo lịch và file chưa chép | Bấm "Chạy chuyển đổi" | Trang hỏi lại job mỗi 2 giây; rồi hiện "Đã chuyển xong. Địa chỉ đã gắn vào hub." và dòng "lịch và file chưa chép"; có nút "Xóa tài khoản cũ" | R-20, R-25, X-42, X-44 |
| AC-90 | Job chuyển đổi dừng ở bước chép với 2 thư không chép được (id m1, m2) | Bật "Chấp nhận bỏ các thư đã liệt kê" rồi bấm "Chạy lại" | Trước: bước lỗi và 2 thư m1, m2 được liệt kê; lời gọi chạy lại mang đúng m1, m2 là thư chấp nhận bỏ và không mang mật khẩu; trang quay về job đang chạy | R-20, X-45, X-46, F-11 |
| AC-91 | Job xong; nhân viên nv1@example.test đã đổi tên thành nv1.old-20261108@example.test; 2 thư đã được xác nhận bỏ; lịch và file chưa chép | Bấm "Xóa tài khoản cũ", rồi "Hủy"; rồi mở lại và bấm "Xóa" với API trả 200 | Hộp thoại hiện đúng "Xóa tài khoản nv1.old-20261108@example.test (trước đây là nv1@example.test)? File Drive do tài khoản này sở hữu sẽ chuyển cho admin hoặc bị xóa theo cài đặt Workspace.", dòng "2 thư không chép được sẽ mất cùng tài khoản này", dòng "lịch và file chưa chép", nút "Xóa" và "Hủy"; "Hủy" thì 0 lời gọi xóa kèm xác nhận; "Xóa" thì đúng 1 lời gọi kèm xác nhận cảnh báo file, trang hiện "Đã xóa tài khoản cũ." và không còn nút xóa | R-21, X-47, F-11 |
| AC-92 | Job xong, 0 thư bị bỏ; API xóa trả 409 CONVERT_OLD_ACCOUNT_NOT_SAFE | Bấm "Xóa tài khoản cũ" rồi "Xóa" | Hộp thoại không có dòng "thư không chép được"; sau khi bấm hộp thoại vẫn mở với "Chưa xóa được tài khoản cũ: hub chưa giữ địa chỉ, bản sao chưa kiểm xong hoặc chưa thấy thư thật tới alias. Hãy thử lại sau." màu #b91c1c | R-21 |
| AC-93 | Đã xóa tài khoản cũ | Bấm "Chuyển hộp thư khác" | Form trống, không còn kết quả job | R-20, X-48 |
| AC-94 | 12 alias enabled không phải admin; API trả n = 12 | Nhập tiêu đề "Nghỉ lễ" và nội dung "Văn phòng nghỉ ngày 2/9." rồi bấm "Gửi", rồi "Hủy" | Hộp thoại hiện đúng "Gửi Nghỉ lễ tới 12 alias?" với "Xác nhận gửi" và "Hủy"; sau "Hủy" về soạn, giữ nội dung, 0 lời gọi gửi có xác nhận | R-22, X-50, X-51, X-53, F-12, P-12 |
| AC-95 | Như AC-94; đợt gửi xong với 11 đã gửi và 1 lỗi ở lan3@example.test "mailbox full" | Bấm "Gửi" rồi "Xác nhận gửi" hai lần liên tiếp | Đúng 1 lời gọi gửi có xác nhận; nút xác nhận khóa; trang hiện "Đang gửi… Đã gửi S/12" và hỏi lại mỗi 2 giây; rồi "Đã gửi 11/12 alias." và bảng lỗi một dòng lan3@example.test "mailbox full"; có nút "Gửi lại cho các alias lỗi" | R-22, R-25, X-54, X-55 |
| AC-96 | Đợt gửi xong với 12/12 đã gửi, 0 lỗi | Nhìn trang rồi bấm "Soạn thông báo mới" | Không có bảng lỗi và không có nút "Gửi lại cho các alias lỗi"; bấm thì về soạn với hai ô trống | R-22, X-57 |
| AC-97 | Ở kết quả của AC-95; API trả n = 1 cho lần gửi lại | Bấm "Gửi lại cho các alias lỗi" rồi "Xác nhận gửi" | Hộp thoại "Gửi Nghỉ lễ tới 1 alias?" hiện; lời gọi gửi lại trỏ tới đợt gốc | R-22, X-56 |
| AC-98 | Server từ chối lần hỏi số người nhận lần lượt với ANNOUNCEMENT_SUBJECT_EMPTY (tiêu đề "   "), ANNOUNCEMENT_BODY_EMPTY, ANNOUNCEMENT_SUBJECT_LINE_BREAK, ANNOUNCEMENT_NO_RECIPIENTS | Bấm "Gửi" bốn lần | Không lần nào có hộp thoại; lần lượt hiện "Tiêu đề không được để trống.", "Nội dung không được để trống.", "Tiêu đề không được có xuống dòng.", "Không có alias nào để gửi." màu #b91c1c; nội dung đã nhập giữ nguyên; 0 thư được gửi | R-22, X-52 |
| AC-110 | Admin không có hộp thư liên kết gửi được; 12 alias; server trả n = 12 rồi từ chối xác nhận với LINKED_MAILBOX_UNUSABLE | Bấm "Gửi" rồi "Xác nhận gửi" | Hộp thoại "Gửi Nghỉ lễ tới 12 alias?" hiện; sau khi xác nhận trang về soạn, giữ nội dung, hiện "Không gửi được thông báo: bạn chưa có hộp thư liên kết gửi được." màu #b91c1c; không có tiến độ gửi và 0 thư được gửi (không dùng địa chỉ hub thay) | R-22, X-58 |
| AC-99 | Hộp thoại xác nhận đang mở; API xác nhận trả 409 ANNOUNCEMENT_IN_PROGRESS | Bấm "Xác nhận gửi" | Về soạn, giữ nội dung, hiện "Đang có một đợt thông báo đang gửi. Hãy đợi xong rồi gửi lại." | R-22, X-58 |
| AC-100 | Tiêu đề "Nghỉ\tlễ" có tab | Bấm "Gửi" | Lời gọi mang tiêu đề có tab nguyên văn; giao diện không báo lỗi | R-22 |
| AC-101 | Báo cáo đối soát có hub-1 với 3 chênh lệch: Google có x1@example.test, app có x2@example.test, tải lưu 9 so với Google 10; dòng 2 đã xác nhận; API chậm | Mở /admin/reconciliation | 5 dòng skeleton rồi nhóm hub-1 với ba dòng "Google có, app không có" x1, "App có, Google không chuyển về hub" x2, "Tải lưu lệch" địa chỉ trống, 9 và 10; dòng 2 ghi "Đã xem", dòng 1 và 3 có "Đánh dấu đã xem"; có câu ghi chú "Đánh dấu đã xem không sửa gì trên Google. Dùng tạo hoặc xóa tài khoản để sửa." | R-23, X-59, F-13, P-13 |
| AC-102 | Báo cáo không có chênh lệch; lần khác API trả 500 rồi hồi phục | Mở /admin/reconciliation; rồi "Thử lại" | Lần đầu "Không có chênh lệch nào." không có nút trong vùng danh sách ngoài "Chạy đối soát"; lần sau banner "Không tải được báo cáo đối soát. Hãy thử lại." có "Thử lại", thử lại thì báo cáo hiện | R-23, X-60, X-61, X-62 |
| AC-103 | Ở AC-101; API xác nhận dòng 1 trả 200; dòng 3 trả 409 ALREADY_ACKNOWLEDGED | Bấm "Đánh dấu đã xem" ở dòng 1 rồi dòng 3 | Dòng 1 ghi "Đã xem"; dòng 3 ghi "Đã xem" kèm "Chênh lệch này đã được xác nhận trước đó."; trạng thái trang không quay về skeleton | R-23, F-13, P-14 |
| AC-104 | Ở trạng thái có chênh lệch, rồi không có chênh lệch; API chạy đối soát chậm rồi trả 202 | Bấm "Chạy đối soát" hai lần | Đúng 1 lời gọi; nút khóa khi chờ; rồi skeleton và báo cáo mới | R-23, R-25, X-63, X-64 |
| AC-105 | Ngôn ngữ tiếng Anh, màn hình rộng 1280 | Mở /admin/accounts | Menu quản trị là "Accounts", "Hubs", "Alias upgrades", "Employee to alias", "Announcements", "Reconciliation", "Audit log"; icon rail là "Admin"; nút "Create admin" có | R-24, R-07 |
| AC-106 | Ngôn ngữ tiếng Anh; 12 alias; API trả prompt tiếng Việt | Nhập tiêu đề "Holiday" và bấm "Send" | Hộp thoại hiện "Send Holiday to 12 aliases?" | R-24, R-22 |
| AC-107 | Màn hình rộng 375; địa chỉ 80 ký tự không dấu cách ở xem trước nâng cấp, ở bảng đối soát và ở bảng kiểm delegation; lời giải thích 300 ký tự | Mở từng trang | Trang không cuộn ngang; mỗi dòng là thẻ xếp dọc; địa chỉ và lời giải thích xuống dòng | R-06, R-18, R-19, R-23 |
| AC-108 | API tắt hub trả lỗi máy chủ; lần khác trả không tìm thấy hub; lần khác nữa API bất kỳ của trang Thông báo báo phiên đã hết | Bấm "Tắt hub" và xác nhận (hai lần); lần khác bấm "Gửi" | Hai lần đầu dưới hàng hiện "Không thực hiện được. Hãy thử lại."; lần sau về trang đăng nhập | R-25, R-16 |
| AC-109 | Job nâng cấp đang chạy; một lần hỏi job lỗi mạng, lần sau trả xong | Đợi | Trang vẫn hiện "Đang chạy…" sau lần lỗi, rồi hiện kết quả; rời trang thì không còn lời gọi hỏi job | R-25 |
| AC-111 | Job nâng cấp đang chạy; 5 lần hỏi liên tiếp lỗi máy chủ; lần khác server trả không tìm thấy job | Đợi; rồi bấm "Thử lại" | Sau lần lỗi thứ 5 không còn lời gọi hỏi và hiện "Không lấy được tiến độ. Hãy thử lại." có "Thử lại"; bấm thì hỏi lại ngay; trường hợp không tìm thấy thì ngừng hỏi ngay và hiện "Không tìm thấy lượt chạy này." | R-25 |
| AC-112 | Job chuyển đổi mã j1 đang chạy ở /admin/conversions?job=j1 | Mở /admin/hubs, rồi quay lại /admin/conversions?job=j1 sau khi job xong; lần khác tải lại trang khi job đang chạy | Lần đầu trang hiện kết quả job j1 và nút "Xóa tài khoản cũ"; lần sau trang hiện tiến trình "Đang chạy…" và tiếp tục hỏi mỗi 2 giây; bấm "Chuyển hộp thư khác" thì địa chỉ trang không còn ?job= | R-25, R-20, R-21 |
| AC-113 | Đợt thông báo a1 đang gửi ở /admin/announcements?announcement=a1 | Tải lại trang | Trang hiện "Đang gửi… Đã gửi S/T" của a1 rồi kết quả; nút "Gửi lại cho các alias lỗi" hiện khi a1 có lỗi | R-25, R-22 |
| AC-114 | Chưa đăng nhập | Mở /admin/upgrades, rồi đăng nhập bằng admin | Trang đăng nhập hiện, 0 lời gọi API quản trị; đăng nhập xong trang mở /admin/upgrades | R-26 |
| AC-115 | Phiên alias | Mở /admin/reconciliation | Bị từ chối: trang chuyển về /inbox; 0 lời gọi API đối soát | R-26, P-13 |
| AC-116 | Chưa có lượt đối soát nào (server trả báo cáo không có lượt chạy); lần khác có lượt chạy lúc 02:00 hôm nay và không có chênh lệch | Mở /admin/reconciliation | Lần đầu hiện "Chưa có lượt đối soát nào. Bấm Chạy đối soát để chạy lần đầu." và nút "Chạy đối soát", không hiện "Không có chênh lệch nào."; lần sau hiện dòng "Chạy lúc" theo định dạng thời gian của design system và "Không có chênh lệch nào." | R-23, X-71, X-60 |
| AC-117 | Ở trạng thái của AC-116 lần đầu; server chạy đối soát thành công với 1 chênh lệch | Bấm "Chạy đối soát" | Nút khóa khi chờ; rồi skeleton và báo cáo có 1 dòng | R-23, X-72 |
| AC-118 | hub-1 đang bật, tải Google 29, sức chứa 30, 1 chỗ đang giữ; hub-4 đang bật mang cờ retiring, tải 3/30; hub-5 đang bật, tải 28/30, 1 chỗ giữ | Mở /admin/hubs | hub-1 và hub-4 có "Không nhận alias mới"; hub-5 không có | R-09 |
| AC-119 | Danh sách hub đang ở trạng thái lỗi | Nhìn trang rồi bấm "Kiểm delegation" | Có banner lỗi tải và nút "Kiểm delegation"; bấm thì kết quả kiểm hiện dưới banner | R-09, R-18 |
| AC-120 | Server kiểm delegation trả 2 kết quả, dòng 2 Lỗi không có lời giải thích; lần khác trả 0 kết quả | Bấm "Kiểm delegation" | Lần đầu ô Giải thích của dòng 2 là "—"; lần sau không có bảng và hiện "Không có kết quả kiểm nào." | R-18 |
| AC-121 | Popup bước của "lan5@example.test"; server từ chối thử lại lần lượt vì không còn setup incomplete, hub không còn, đổi hub bị từ chối, tài khoản không còn, lỗi máy chủ | Bấm "Thử lại các bước" năm lần | Lần lượt hiện "Tài khoản không còn ở trạng thái thiết lập chưa xong.", "Hub đã chọn không nhận thêm alias. Muốn đổi hub thì xóa rồi tạo lại alias." (hai lần), "Tài khoản không còn tồn tại.", "Không thử lại được. Hãy thử lại."; danh sách bước giữ nguyên | R-15 |
| AC-122 | /admin/conversions; mọi hub đều đầy; lần khác có hub-1 chọn được | Mở trang; lần khác chỉ nhập địa chỉ nhân viên, rồi chỉ chọn hub-1 | Lần đầu ô "Hub đích" ghi "Không có hub nào còn chỗ." và "Xem trước" khóa; lần sau "Xem trước" khóa khi thiếu một trong hai ô và mở khi đủ cả hai | R-20 |
| AC-123 | Hai admin an.admin và binh.admin là admin đang bật; mỗi người mở popup "Thu hồi vai trò admin" của người kia | an.admin bấm trước và thành công; rồi binh.admin bấm | an.admin thấy "Đã đổi vai trò. Mọi phiên của tài khoản đã kết thúc."; lời gọi của binh.admin bị từ chối vì phiên đã kết thúc và trang của binh.admin về đăng nhập; an.admin vẫn là admin | R-14, R-25 |
| AC-124 | Chế độ tối; tài khoản Đang bật, Đang chờ dọn, Đã tắt; hub Đang bật | Mở /admin/accounts và /admin/hubs | Huy hiệu "Đang bật" màu #f0754f, "Đang chờ dọn" màu #f87171, "Đã tắt" màu #a6a8a8; nút chính nền #cf4416 chữ #ffffff; mọi cặp chữ và nền đạt tương phản ≥ 4.5:1 | R-06, N-02 |
| AC-125 | Audit trả đúng 50 bản ghi ở trang đầu và 0 ở trang sau | Mở /admin/audit rồi bấm "Xem thêm" | Có 50 dòng và nút "Xem thêm"; sau khi bấm vẫn 50 dòng, nút biến mất, không có thông báo | R-05 |
| AC-126 | Ngôn ngữ tiếng Việt; server trả câu "Gửi Nghỉ lễ tới 12 alias?" với tiêu đề nhập "  Nghỉ lễ " | Bấm "Gửi" | Hộp thoại hiện nguyên văn câu server trả | R-22 |
| AC-127 | Admin ở /admin/accounts, rộng 1280, tiếng Việt | Nhìn cột icon, rê chuột lên icon Hộp thư rồi bấm nó; rồi dùng Tab tới icon Lịch | Cột icon có bốn icon Hộp thư, Lịch, Drive, Quản trị; ba icon đầu mờ; rê chuột hiện "Tài khoản admin không có hộp thư, lịch hay Drive."; bấm không đổi trang (vẫn /admin/accounts); focus bàn phím lên Lịch cũng hiện câu đó | R-01 |
| AC-128 | Admin ở /admin/accounts, rộng 375 | Bấm ☰ | Ngăn kéo có Hộp thư, Lịch, Drive mờ, dòng chữ "Tài khoản admin không có hộp thư, lịch hay Drive." dưới ba mục đó, mục Quản trị và bảy mục menu; bấm Hộp thư không đổi trang | R-01 |
| AC-129 | hub-2@example.test đang tắt, hub-1@example.test đang bật; API xóa hẳn trả thành công | Mở /admin/hubs | hàng hub-2 có nút "Xóa hẳn hub" cạnh "Bật hub"; hàng hub-1 không có nút "Xóa hẳn hub" | R-27 |
| AC-130 | hub-2 đang tắt; API xóa hẳn trả thành công | Bấm "Xóa hẳn hub" ở hub-2, rồi "Hủy"; rồi bấm lần nữa và bấm "Xóa hẳn hub" trong hộp thoại | hộp thoại nêu địa chỉ với câu UI-65; "Hủy" thì 0 lời gọi API; xác nhận thì đúng một lời gọi kèm xác nhận, danh sách tải lại và hub-2 không còn | R-27 |
| AC-132 | Admin ở trang Tài khoản | Mở trang ở bề rộng 1280, rồi 1920 | Ở 1280 nội dung chiếm hết cột nội dung; ở 1920 khối nội dung rộng 1440px và khoảng trống hai bên bằng nhau; "Tạo alias" và "Tạo admin" cùng hàng tiêu đề "Tài khoản", sát mép phải khối nội dung; ô lọc và bảng nằm trong một thẻ surface | R-28 |
| AC-133 | Chưa có hub nào | Admin mở trang Hub ở 1920 | "Kiểm delegation" cùng hàng tiêu đề "Hub", canh phải; ô "Địa chỉ hub" rộng 480px trong thẻ "Thêm hub"; "Chưa có hub nào." canh giữa trong thẻ danh sách | R-28 |
| AC-134 | Không có bản ghi audit, chưa có lượt đối soát | Admin mở Nhật ký audit, Nâng cấp alias, Chuyển nhân viên thành alias, Thông báo, Đối soát ở 1920; rồi mở Tài khoản ở 375 | Ở 1920 mỗi trang có khối nội dung rộng tối đa 1440px canh giữa, form hay bộ lọc và nội dung nằm trong thẻ surface; "Không có bản ghi nào." ở Nhật ký audit và câu "Chưa có lượt đối soát nào" ở Đối soát canh giữa trong thẻ; ở 375 "Tạo alias" và "Tạo admin" nằm dưới tiêu đề, trang không cuộn ngang | R-28 |
| AC-131 | hub-2 đang tắt; API xóa hẳn lần lượt trả HUB_HAS_ACCOUNTS, HUB_NOT_DISABLED, HUB_BUSY, rồi lỗi máy chủ | Bấm "Xóa hẳn hub" và xác nhận bốn lần | dưới hàng hub-2 lần lượt hiện UI-66, "Hãy tắt hub trước khi xóa.", "Hub đang có thao tác chạy. Hãy thử lại sau.", và UI-55; hub-2 vẫn trong danh sách | R-27 |

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Bề rộng | bề rộng màn hình phải chụp và kiểm, cho mọi trang quản trị và popup kể cả của bản 3.0.0 | 375 và 1280 pixel | SRC-149#L19, SRC-80#L23 |
| N-02 | Tương phản | tỷ lệ tương phản chữ và nền, cho mọi trang quản trị kể cả của bản 3.0.0, ở chế độ sáng và tối (giá trị token tối theo R-06) | không thấp hơn 4.5:1 | SRC-149#L20, SRC-149#L77, SRC-80#L23 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |
| ASM-01 | Giao diện không đổi API, quyền hay chữ thông báo đã duyệt của SPEC-1, SPEC-2 và SPEC-3; mọi hành vi của màn hình bản 3.0.0 lấy từ SPEC-1/R-17, SPEC-2/R-02..R-04, SPEC-2/R-12..R-14, SPEC-2/R-16..R-18, SPEC-2/R-20 và các dòng API của DSN-1 | review diff của các task: chỉ đổi tệp giao diện và test |
| ASM-02 | Màn hình đổi mật khẩu tạm của chính mình nằm ở SPEC-7; lịch sử bảo mật của người khác không có màn hình vì SPEC-1/R-17 cấm (SRC-80#L23); cấp và thu hồi vai trò admin nằm trong SPEC này từ 3.0.0 (R-14) | owner xác nhận khi duyệt |
| ASM-03 | Chữ, thứ tự điều hướng (Tài khoản, Hub, Nhật ký audit), tên cột và bố cục của trang Hub (R-09, R-10, AC-26 tới AC-41) là đề xuất của Claude vì chưa có chữ nào được duyệt cho màn hình này; SPEC-2 nêu hành vi nhưng không nêu chữ; owner trả lời "theo đề xuất" ở SRC-33#L25 cho phạm vi và các lựa chọn hành vi liệt kê ở SRC-33#L24, không cho từng chữ; từ 3.0.0 thứ tự điều hướng là bảy mục của SRC-80#L23 | owner xác nhận khi duyệt |
| ASM-04 | Từ 3.0.0 trang Hub có tắt, bật lại, sửa sức chứa và kiểm delegation (SRC-80#L23); hub đang ngừng (retiring) và hub không truy cập được chưa có dấu riêng ("Đang bật" hiện cả cho hai trường hợp đó), và "lịch sử" của hub (SPEC-2/AC-44) chưa có chỗ xem riêng trên trang này; chuyển hub và retire hub chưa có điều khiển vì API trả 501 trong MVP (SPEC-2/R-19, SPEC-2/R-21) | owner xác nhận khi duyệt |
| ASM-05 | Cột Tải dùng tải đọc từ Google (SPEC-2/R-12); khi API đọc tải của một hub lỗi thì cả danh sách hub ở trạng thái lỗi, vì API hiện trả danh sách hub trong một lần gọi; hub đã tắt cũng bị đọc tải, nên một hub tắt có hộp thư bị xóa hay delegation bị gỡ làm trang Hub lỗi cho tới khi hub đó được sửa hoặc gỡ, và nút Thử lại không vượt qua; ô chọn hub khi tạo alias dùng tải Google cộng chỗ giữ (SPEC-2/R-11) nên có thể ra số khác cột Tải | owner xác nhận khi duyệt |
| ASM-06 | Thêm hub ghi một sự kiện audit mà trang Nhật ký audit hiện bằng nhãn "Sự kiện khác" ở MVP (SRC-33#L24); R-05 và R-07 không đổi; sự kiện được ghi cả khi thêm hub bị từ chối (SRC-33#L25) | owner xác nhận khi duyệt |
| ASM-07 | Hai admin thêm cùng một hub cùng lúc: người sau nhận "Địa chỉ này đã là hub." và danh sách của họ chỉ cập nhật khi tải lại trang hoặc khi thêm hub khác thành công. Sau lỗi mạng hoặc lỗi máy chủ giao diện không biết hub đã được thêm hay chưa: banner "Hãy thử lại" có thể được theo sau bởi "Địa chỉ này đã là hub." khi thử lại, và danh sách chỉ có hub đó sau khi tải lại trang | owner xác nhận khi duyệt |
| ASM-08 | Chữ "Đang đặt lại…", "Không đặt lại được mật khẩu. Hãy thử lại." và cách nêu từng luật mật khẩu trong popup đặt lại mật khẩu là đề xuất của Claude theo khuôn của form tạo alias (SRC-37#L20 chỉ nói "chữ đang gửi"); popup nêu địa chỉ theo khuôn hộp thoại xóa (R-04), không có trong SRC-37#L18; ô rỗng hoàn toàn thì khóa nút (ô chỉ có dấu cách vẫn gửi, vì SPEC-1/R-04 cho dùng dấu cách); ô che ký tự như ô Mật khẩu của form tạo alias; đặt lại xong danh sách không tải lại vì SPEC-1/R-14 không đổi trạng thái tài khoản; địa chỉ ở R-03 là nút (Enter và Space) thay vì liên kết | owner xác nhận khi duyệt |
| ASM-09 | SRC-80#L23 chỉ nêu shell, bảy mục menu và các khả năng của từng trang; owner chấp nhận đúng đề xuất đó (SRC-80#L27). Mọi lựa chọn hành vi giao diện không có trong SRC-80#L23 được tách thành từng câu hỏi ASM-11 tới ASM-27, mỗi câu kèm đề xuất của Claude; rule nêu đề xuất và trỏ tới ASM tương ứng cho tới khi owner trả lời. Chữ của mục 12 (gồm chữ vai trò admin lấy lại từ chữ đang có trong mã giao diện) thuộc phần "Claude soạn chữ" mà owner đã chấp nhận ở SRC-80#L23, SRC-80#L27 | owner xác nhận khi duyệt |
| ASM-10 | Khi gửi lại cho các alias lỗi, N trong hộp thoại "Gửi <tiêu đề> tới N alias?" là số alias lỗi của lần gửi đó còn đang bật (owner trả lời SRC-80#L29, SRC-80#L33) | lời hỏi N của DSN-1 cho lần gửi lại trả N theo đúng cách đếm này; test của luồng gửi lại |
| ASM-11 | mở /admin hay bấm icon "Quản trị" thì chuyển thẳng tới /admin/accounts, không còn trang chủ hay ba thẻ (R-12) (SRC-80#L35, owner chấp nhận SRC-80#L39) | owner đã trả lời |
| ASM-12 | đường dẫn của bốn trang mới là /admin/upgrades, /admin/conversions, /admin/announcements, /admin/reconciliation (T-01) (SRC-80#L35, owner chấp nhận SRC-80#L39) | owner đã trả lời |
| ASM-13 | "Tắt hub" có hộp thoại xác nhận vì bật lại có thể bị từ chối khi app không còn mạo danh được hộp thư (SPEC-2/R-13), còn "Bật hub" gửi ngay không hộp thoại (R-16) (SRC-80#L35, owner chấp nhận SRC-80#L39) | owner đã trả lời |
| ASM-14 | hỏi lại job và đợt gửi mỗi 2 giây, không giới hạn thời gian; lỗi mạng hay máy chủ thì hỏi tiếp, 5 lần lỗi liên tiếp thì ngừng và hiện banner có "Thử lại"; không tìm thấy job hay đợt gửi thì ngừng ngay và báo (R-25) (SRC-80#L35, owner chấp nhận SRC-80#L39) | owner đã trả lời |
| ASM-15 | giữ mã job hay đợt gửi trong địa chỉ trang (?job=<mã>, ?announcement=<mã>) để rời trang, quay lại hay tải lại thì khôi phục tiến độ, kết quả và các nút "Chạy lại", "Xóa tài khoản cũ", "Gửi lại cho các alias lỗi" (R-25) (SRC-80#L35, owner chấp nhận SRC-80#L39) | owner đã trả lời |
| ASM-16 | nút "Hoàn tác" có ở dòng "Đã ở dạng group" của xem trước (kể cả group không do lần nâng cấp này tạo) và dòng "Đã nâng cấp" của kết quả, luôn qua hộp thoại xác nhận nêu địa chỉ có thể không nhận thư trong lúc khôi phục (R-19) (SRC-80#L35, owner chấp nhận SRC-80#L39) | owner đã trả lời |
| ASM-17 | thời gian địa chỉ không nhận thư hiện bằng giây, làm tròn lên (1200 ms thành 2 giây) (R-19) (SRC-80#L35, owner chấp nhận SRC-80#L39) | owner đã trả lời |
| ASM-18 | một ô chọn duy nhất "Chấp nhận bỏ các thư đã liệt kê" cho mọi thư đã liệt kê, không chọn từng thư (R-20) (SRC-80#L35, owner chấp nhận SRC-80#L39) | owner đã trả lời |
| ASM-19 | ở tiếng Việt hộp thoại thông báo hiện nguyên văn câu server trả; ở tiếng Anh giao diện ghép "Send <subject> to N aliases?" từ tiêu đề đã bỏ ký tự trắng hai đầu và N server trả, vì server chỉ trả câu tiếng Việt (R-22) (SRC-80#L35, owner chấp nhận SRC-80#L39) | owner đã trả lời |
| ASM-20 | SPEC-2/R-17 không nói kiểm hộp thư liên kết trước hay sau hộp thoại xác nhận; chốt: lời từ chối LINKED_MAILBOX_UNUSABLE đến sau khi bấm "Xác nhận gửi" như mã hiện có, trang về soạn, hiện câu riêng và không thư nào được gửi (R-22) (SRC-80#L35, owner chấp nhận SRC-80#L39) | owner đã trả lời |
| ASM-21 | chưa đăng nhập hay phiên hết hạn mà mở /admin/* thì về trang đăng nhập, đăng nhập bằng admin xong thì quay lại đúng đường đã mở (R-26) (SRC-80#L35, owner chấp nhận SRC-80#L39) | owner đã trả lời |
| ASM-22 | nút "Xem thêm" của nhật ký audit hiện khi lần tải vừa rồi trả đủ 50 bản ghi; bấm mà ra 0 bản ghi thì nút biến mất, không có thông báo (R-05) (SRC-80#L35, owner chấp nhận SRC-80#L39) | owner đã trả lời |
| ASM-23 | "Xem trước" ở trang chuyển đổi khóa khi địa chỉ nhân viên trống hoặc chưa chọn hub đích; không có hub chọn được thì ô chọn ghi "Không có hub nào còn chỗ." (R-20) (SRC-80#L35, owner chấp nhận SRC-80#L39) | owner đã trả lời |
| ASM-24 | kiểm delegation: dòng không có lời giải thích hiện "—"; 0 kết quả thì hiện "Không có kết quả kiểm nào." thay bảng (R-18) (SRC-80#L35, owner chấp nhận SRC-80#L39) | owner đã trả lời |
| ASM-25 | ô sức chứa chỉ nhận chuỗi chữ số thuần có giá trị 1 đến 30 ("05" là 5; "1e1", "+5", " 5", "-0" khóa nút), và giá trị bằng sức chứa hiện tại thì "Lưu" khóa (R-17) (SRC-80#L35, owner chấp nhận SRC-80#L39) | owner đã trả lời |
| ASM-26 | SPEC-2/R-17 không nói hai admin có được gửi thông báo cùng lúc; chốt cho phép (mỗi admin một đợt tại một thời điểm, như mã hiện có) và đổi câu ANNOUNCEMENT_IN_PROGRESS thành "Bạn đang có một đợt thông báo đang gửi. Hãy đợi xong rồi gửi lại." (R-22, UI-50) (SRC-80#L35, owner chấp nhận SRC-80#L39) | owner đã trả lời |
| ASM-27 | nút "Kiểm delegation" hiện ở mọi trạng thái của trang Hub trừ đang tải, kể cả khi danh sách hub lỗi, để admin tìm được nguyên nhân (R-09, R-18, ASM-05) (SRC-80#L35, owner chấp nhận SRC-80#L39) | owner đã trả lời |

## 11. Out of scope

- Màn hình đăng nhập và đổi mật khẩu của chính mình nằm ở SPEC-7; lịch sử bảo mật của người khác không làm vì SPEC-1/R-17 cấm (SRC-80#L23). Popup đặt lại mật khẩu (TemporaryPasswordDialog) nằm trong SPEC này từ 2.0.0 (SRC-36#L17); cấp và thu hồi vai trò admin nằm trong SPEC này từ 3.0.0 (SRC-80#L23).
- Chuyển alias giữa các hub và retire hub: chưa làm, API trả 501 trong MVP (SPEC-2/R-19, SPEC-2/R-21, SRC-80#L23).
- Nhập hộp thư và trả alias về hộp thư thật: chưa làm vì route chưa bật (SRC-80#L23).
- Từ 3.0.0 tắt hub, bật lại hub, sửa sức chứa, đối soát và thông báo toàn hệ thống không còn ở mục này mà nằm trong SPEC (SRC-80#L23).

## 12. Chữ giao diện

Mọi dòng dưới đây là đề xuất của Claude (SRC-80#L23), owner duyệt cả bảng khi duyệt SPEC (SRC-80#L27); dòng nào ghi SPEC-2 là câu đã duyệt, dùng nguyên văn. Văn phong tiếng Anh theo bản dịch đã có (SRC-77, SRC-79).

| Code | Nơi dùng | VI | EN | Source |
| --- | --- | --- | --- | --- |
| UI-01 | Icon rail | Quản trị | Admin | SRC-80#L23, SRC-80#L27 |
| UI-02 | Menu | Tài khoản | Accounts | SRC-80#L23, SRC-80#L27 |
| UI-03 | Menu | Hub | Hubs | SRC-80#L23, SRC-80#L27 |
| UI-04 | Menu | Nâng cấp alias | Alias upgrades | SRC-80#L23, SRC-80#L27 |
| UI-05 | Menu | Chuyển nhân viên thành alias | Employee to alias | SRC-80#L23, SRC-80#L27 |
| UI-06 | Menu | Thông báo | Announcements | SRC-80#L23, SRC-80#L27 |
| UI-07 | Menu | Đối soát | Reconciliation | SRC-80#L23, SRC-80#L27 |
| UI-08 | Menu | Nhật ký audit | Audit log | SRC-80#L23, SRC-80#L27 |
| UI-09 | Tạo admin: nút mở, tiêu đề, nút chính | Tạo admin | Create admin | SRC-80#L23, SRC-80#L27 |
| UI-10 | Tạo admin: ô | Địa chỉ admin; Tên hiển thị; Mật khẩu | Admin address; Display name; Password | SRC-80#L23, SRC-80#L27 |
| UI-11 | Tạo admin: đang gửi | Đang tạo… | Creating… | SRC-80#L23, SRC-80#L27 |
| UI-12 | Tạo admin: lỗi khác | Không tạo được admin. Hãy thử lại. | Couldn't create the admin. Please try again. | SRC-80#L23, SRC-80#L27 |
| UI-13 | Vai trò: nút và tiêu đề | Cấp vai trò admin; Thu hồi vai trò admin | Grant admin role; Revoke admin role | SRC-80#L23, SRC-80#L27 |
| UI-14 | Vai trò: câu cần xác nhận (theo SPEC-1/R-17) | Đây là alias đang dùng. Khi là admin, tài khoản không còn quyền hộp thư nhưng vẫn giữ địa chỉ và vị trí trên hub. Mọi phiên đang mở của tài khoản sẽ kết thúc. | This alias is in use. As an admin, the account loses mailbox access but keeps its address and its place on the hub. All of the account's open sessions will end. | SRC-80#L23, SRC-80#L27 |
| UI-15 | Vai trò: nút xác nhận; đang gửi | Xác nhận cấp; Đang gửi… | Confirm grant; Sending… | SRC-80#L23, SRC-80#L27 |
| UI-16 | Vai trò: kết quả | Đã đổi vai trò. Mọi phiên của tài khoản đã kết thúc.; Vai trò không thay đổi. | Role changed. All of the account's sessions were ended.; The role didn't change. | SRC-80#L23, SRC-80#L27 |
| UI-17 | Vai trò: LAST_ADMIN | Không thu hồi được: đây là admin cuối cùng. | Couldn't revoke: this is the last admin. | SRC-80#L23, SRC-80#L27 |
| UI-18 | Vai trò: ADMIN_ONLY_LOGIN | Không thu hồi được: đây là login chỉ có vai trò admin, không có hộp thư. | Couldn't revoke: this is an admin-only sign-in without a mailbox. | SRC-80#L23, SRC-80#L27 |
| UI-19 | Vai trò: 403; 404; khác | Không thực hiện được: không đổi vai trò của chính mình, và chỉ admin mới đổi được.; Tài khoản không còn tồn tại.; Không đổi được vai trò. Hãy thử lại. | Couldn't do that: you can't change your own role, and only admins can change roles.; The account no longer exists.; Couldn't change the role. Please try again. | SRC-80#L23, SRC-80#L27 |
| UI-20 | Bước: nút; tiêu đề popup | Xem bước; Các bước tạo alias | View steps; Alias setup steps | SRC-80#L23, SRC-80#L27 |
| UI-21 | Bước: kết quả | Xong; Lỗi | Done; Failed | SRC-80#L23, SRC-80#L27 |
| UI-22 | Bước: nút thử lại; lỗi tải | Thử lại các bước; Không tải được các bước. Hãy thử lại. | Retry steps; Couldn't load the steps. Please try again. | SRC-80#L23, SRC-80#L27 |
| UI-23 | Bước: đang xử lý; không còn setup incomplete; hub hết chỗ; khác | Tài khoản này đang được xử lý. Hãy thử lại sau.; Tài khoản không còn ở trạng thái thiết lập chưa xong.; Hub đã chọn không nhận thêm alias. Muốn đổi hub thì xóa rồi tạo lại alias.; Không thử lại được. Hãy thử lại. | This account is being processed. Please try again later.; The account is no longer in setup incomplete.; The chosen hub can't take more aliases. To use another hub, delete the alias and create it again.; Couldn't retry. Please try again. | SRC-80#L23, SRC-80#L27 |
| UI-24 | Hub: nút hàng; cột | Tắt hub; Bật hub; Xóa hẳn hub; Sửa sức chứa; Thao tác | Disable hub; Enable hub; Delete hub permanently; Edit capacity; Actions | SRC-80#L23, SRC-80#L27 |
| UI-25 | Hub: ghi chú đầy | Không nhận alias mới | Not taking new aliases | SRC-80#L23, SRC-80#L27 |
| UI-26 | Hub: HUB_HAS_ACCOUNTS | Không tắt được: hub còn alias. Muốn ngừng hub thì retire. | This hub still has aliases, so it can't be disabled. To stop using it, retire it. | SRC-80#L23, SRC-80#L27 |
| UI-27 | Hub: HUB_ALREADY_DISABLED; HUB_ALREADY_ENABLED | Hub này đã được tắt.; Hub này đã được bật. | This hub is already disabled.; This hub is already enabled. | SRC-80#L23, SRC-80#L27 |
| UI-28 | Hub: HUB_IMPERSONATION_FAILED không có lời giải thích | Không bật được hub: app không mạo danh được hộp thư này. | Couldn't enable the hub: the app can't act as this mailbox. | SRC-80#L23, SRC-80#L27 |
| UI-29 | Sức chứa: tiêu đề; ô; gợi ý; nút | Sửa sức chứa; Sức chứa; Từ 1 đến 30.; Lưu; Hủy | Edit capacity; Capacity; From 1 to 30.; Save; Cancel | SRC-80#L23, SRC-80#L27 |
| UI-30 | Sức chứa: INVALID_CAPACITY | Sức chứa phải là số nguyên từ 1 đến 30. | Capacity must be a whole number from 1 to 30. | SRC-80#L23, SRC-80#L27 |
| UI-31 | Delegation: nút; cột | Kiểm delegation; Đối tượng; Scope; Kết quả; Giải thích | Check delegation; Subject; Scope; Result; Explanation | SRC-80#L23, SRC-80#L27 |
| UI-32 | Delegation: kết quả; tóm tắt; lỗi | Đạt; Lỗi; N/T đạt; Không kiểm được delegation. Hãy thử lại. | Passed; Failed; N/T passed; Couldn't check delegation. Please try again. | SRC-80#L23, SRC-80#L27 |
| UI-33 | Nâng cấp: ô; nút | Địa chỉ cần nâng cấp (mỗi dòng một địa chỉ); Xem trước; Chạy nâng cấp; Hoàn tác | Addresses to upgrade (one per line); Preview; Run upgrade; Roll back | SRC-80#L23, SRC-80#L27 |
| UI-34 | Nâng cấp: nhãn xem trước | Sẽ nâng cấp; Đã ở dạng group; Login admin, bỏ qua; Không phải plain alias, bỏ qua | Will upgrade; Already a group; Admin sign-in, skipped; Not a plain alias, skipped | SRC-80#L23, SRC-80#L27 |
| UI-35 | Nâng cấp: kết quả | Đang chạy…; Đã nâng cấp; Không nhận thư: N giây; Đã hoàn tác về plain alias | Running…; Upgraded; Not receiving mail: N seconds; Rolled back to a plain alias | SRC-80#L23, SRC-80#L27 |
| UI-36 | Nâng cấp: job dừng | Nâng cấp dừng ở <địa chỉ>. Sửa lỗi rồi xem trước và chạy lại; địa chỉ đã nâng cấp sẽ được bỏ qua. | The upgrade stopped at <address>. Fix the problem, then preview and run again; upgraded addresses will be skipped. | SRC-80#L23, SRC-80#L27 |
| UI-37 | Nâng cấp: UPGRADE_NOT_GROUP | Địa chỉ này không ở dạng group, không hoàn tác được. | This address isn't a group, so it can't be rolled back. | SRC-80#L23, SRC-80#L27 |
| UI-38 | Xem trước lỗi (nâng cấp và chuyển đổi) | Không xem trước được. Hãy thử lại. | Couldn't load the preview. Please try again. | SRC-80#L23, SRC-80#L27 |
| UI-39 | Chuyển đổi: ô; nút | Địa chỉ nhân viên; Hub đích; Tên hiển thị; Mật khẩu; Xem trước; Chạy chuyển đổi; Chạy lại; Chuyển hộp thư khác | Employee address; Target hub; Display name; Password; Preview; Run conversion; Run again; Convert another mailbox | SRC-80#L23, SRC-80#L27 |
| UI-40 | Chuyển đổi: xem trước | Đạt, có thể chạy.; Chưa đạt, chưa chạy được. | Ready to run.; Not ready to run. | SRC-80#L23, SRC-80#L27 |
| UI-41 | Chuyển đổi: kết quả | Đã chuyển xong. Địa chỉ đã gắn vào hub.; lịch và file chưa chép | Conversion finished. The address is now on the hub.; calendar and files not copied | SRC-80#L23, SRC-80#L27, SRC-71#L17 |
| UI-42 | Chuyển đổi: job dừng | Chuyển đổi dừng ở bước <bước>.; Thư chưa chép được:; Chấp nhận bỏ các thư đã liệt kê | The conversion stopped at step <step>.; Messages not copied:; Accept dropping the listed messages | SRC-80#L23, SRC-80#L27 |
| UI-43 | Xóa tài khoản cũ: nút; hộp thoại (SPEC-2/R-18, nguyên văn ở VI) | Xóa tài khoản cũ; Xóa tài khoản <tên đã đổi> (trước đây là <địa chỉ nhân viên>)? File Drive do tài khoản này sở hữu sẽ chuyển cho admin hoặc bị xóa theo cài đặt Workspace.; N thư không chép được sẽ mất cùng tài khoản này; Xóa; Hủy | Delete old account; Delete account <renamed address> (formerly <employee address>)? Drive files owned by this account will move to an admin or be deleted, depending on Workspace settings.; N messages that couldn't be copied will be lost with this account; Delete; Cancel | SRC-80#L23, SRC-80#L27, SRC-1#L146, SRC-69#L17 |
| UI-44 | Xóa tài khoản cũ: xong; CONVERT_OLD_ACCOUNT_NOT_SAFE | Đã xóa tài khoản cũ.; Chưa xóa được tài khoản cũ: hub chưa giữ địa chỉ, bản sao chưa kiểm xong hoặc chưa thấy thư thật tới alias. Hãy thử lại sau. | Old account deleted.; Can't delete the old account yet: the hub doesn't hold the address, the copy isn't verified, or no real message has reached the alias. Please try again later. | SRC-80#L23, SRC-80#L27 |
| UI-45 | Thông báo: ô; nút | Tiêu đề; Nội dung; Gửi; Xác nhận gửi; Hủy; Soạn thông báo mới | Subject; Message; Send; Confirm send; Cancel; New announcement | SRC-80#L23, SRC-80#L27 |
| UI-46 | Thông báo: hộp thoại (SPEC-2/R-17, nguyên văn ở VI) | Gửi <tiêu đề> tới N alias? | Send <subject> to N aliases? | SRC-80#L23, SRC-80#L27, SRC-10#L26 |
| UI-47 | Thông báo: tiến độ; kết quả; cột lỗi | Đang gửi… Đã gửi S/T; Đã gửi S/T alias.; Địa chỉ; Lỗi | Sending… S/T sent; Sent to S/T aliases.; Address; Error | SRC-80#L23, SRC-80#L27 |
| UI-48 | Thông báo: nút gửi lại (SPEC-2/R-17) | Gửi lại cho các alias lỗi | Resend to failed aliases | SRC-80#L23, SRC-80#L27, SRC-12#L24 |
| UI-49 | Thông báo: ANNOUNCEMENT_SUBJECT_EMPTY; _BODY_EMPTY; _SUBJECT_LINE_BREAK | Tiêu đề không được để trống.; Nội dung không được để trống.; Tiêu đề không được có xuống dòng. | The subject can't be empty.; The message can't be empty.; The subject can't contain line breaks. | SRC-80#L23, SRC-80#L27 |
| UI-50 | Thông báo: ANNOUNCEMENT_NO_RECIPIENTS; ANNOUNCEMENT_IN_PROGRESS; LINKED_MAILBOX_UNUSABLE | Không có alias nào để gửi.; Bạn đang có một đợt thông báo đang gửi. Hãy đợi xong rồi gửi lại.; Không gửi được thông báo: bạn chưa có hộp thư liên kết gửi được. | There are no aliases to send to.; You already have an announcement being sent. Wait for it to finish, then try again.; You don't have a linked mailbox that can send, so you can't send announcements. | SRC-80#L23, SRC-80#L27 |
| UI-51 | Đối soát: nút; cột | Chạy đối soát; Loại; Địa chỉ; Giá trị app; Giá trị Google; Đánh dấu đã xem; Đã xem | Run reconciliation; Type; Address; App value; Google value; Mark as reviewed; Reviewed | SRC-80#L23, SRC-80#L27 |
| UI-52 | Đối soát: loại | Google có, app không có; App có, Google không chuyển về hub; Tải lưu lệch | In Google, not in the app; In the app, not routed to the hub by Google; Stored load differs | SRC-80#L23, SRC-80#L27 |
| UI-53 | Đối soát: rỗng; lỗi; ghi chú | Không có chênh lệch nào.; Không tải được báo cáo đối soát. Hãy thử lại.; Đánh dấu đã xem không sửa gì trên Google. Dùng tạo hoặc xóa tài khoản để sửa. | No differences.; Couldn't load the reconciliation report. Please try again.; Marking as reviewed doesn't change anything in Google. Use create or delete account to fix it. | SRC-80#L23, SRC-80#L27 |
| UI-54 | Đối soát: ALREADY_ACKNOWLEDGED | Chênh lệch này đã được xác nhận trước đó. | This difference was already reviewed. | SRC-80#L23, SRC-80#L27 |
| UI-55 | Chung: lỗi máy chủ hay mạng | Không thực hiện được. Hãy thử lại. | Couldn't do that. Please try again. | SRC-80#L23, SRC-80#L27 |
| UI-56 | Chung: Thử lại; Đóng | Thử lại; Đóng | Retry; Close | SRC-80#L23, SRC-80#L27 |
| UI-57 | Hub: hộp thoại tắt hub | Tắt hub <địa chỉ>? Hub sẽ không nhận alias mới. Bật lại cần app vẫn mạo danh được hộp thư này. | Disable hub <address>? It won't take new aliases. Enabling it again needs the app to still be able to act as this mailbox. | SRC-80#L23, SRC-80#L27 |
| UI-58 | Delegation: 0 kết quả; thiếu lời giải thích | Không có kết quả kiểm nào.; — | No check results.; — | SRC-80#L23, SRC-80#L27 |
| UI-59 | Nâng cấp: hộp thoại hoàn tác | Hoàn tác <địa chỉ> về plain alias? Địa chỉ có thể không nhận thư trong lúc khôi phục. | Roll back <address> to a plain alias? The address may not receive mail while it's being restored. | SRC-80#L23, SRC-80#L27 |
| UI-60 | Chuyển đổi: không có hub chọn được | Không có hub nào còn chỗ. | No hub has room. | SRC-80#L23, SRC-80#L27 |
| UI-61 | Đối soát: chưa có lượt; thời điểm chạy | Chưa có lượt đối soát nào. Bấm Chạy đối soát để chạy lần đầu.; Chạy lúc <thời điểm> | No reconciliation has run yet. Select Run reconciliation to run the first one.; Ran <time> | SRC-80#L23, SRC-80#L27 |
| UI-62 | Chung: hỏi tiến độ lỗi 5 lần | Không lấy được tiến độ. Hãy thử lại. | Couldn't get the progress. Please try again. | SRC-80#L23, SRC-80#L27 |
| UI-63 | Chung: không tìm thấy job hay đợt gửi | Không tìm thấy lượt chạy này. | This run wasn't found. | SRC-80#L23, SRC-80#L27 |
| UI-64 | Chú thích icon Hộp thư, Lịch, Drive mờ của phiên admin | Tài khoản admin không có hộp thư, lịch hay Drive. | Admin accounts don't have mail, calendar or Drive. | SRC-82#L21, SRC-82#L25, SRC-80#L23, SRC-80#L27 |
| UI-65 | Hub: hộp thoại xóa hẳn hub | Xóa hẳn hub <địa chỉ>? Chỉ xóa dữ liệu của hub trong app, hộp thư Google của hub không bị xóa. Không hoàn tác được. | Permanently delete hub <address>? This only removes the hub's data in the app; the Google mailbox is not deleted. This can't be undone. | SRC-85#L15 |
| UI-66 | Hub: HUB_HAS_ACCOUNTS khi xóa hẳn | Không xóa được: hub còn alias. Hãy xóa các alias trước. | This hub still has aliases, so it can't be deleted. Delete the aliases first. | SRC-85#L15 |
| UI-67 | Hub: HUB_NOT_DISABLED; HUB_BUSY khi xóa hẳn | Hãy tắt hub trước khi xóa.; Hub đang có thao tác chạy. Hãy thử lại sau. | Disable the hub before deleting it.; The hub has an operation in progress. Please try again later. | SRC-85#L15 |

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-11-01 | Claude | Bản nháp full từ SRC-30 và SRC-25 |
| 0.1.0 | 2026-11-01 | HoaNguyen | Approved |
| 0.1.1 | 2026-11-01 | Claude | Chi tiết tài khoản dạng popup (T-04, R-04, AC-16) theo SRC-31 |
| 0.1.1 | 2026-11-01 | HoaNguyen | Approved revision of 0.1.0 (patch): chi tiết tài khoản hiện dạng popup theo yêu cầu của owner |
| 1.0.0 | 2026-11-02 | Claude | Major: thêm trang Hub gồm danh sách và thêm hub (T-06, DF-02, S-09..S-12, X-15..X-21, R-09, R-10, P-02, F-04, AC-26..AC-41, ASM-03..ASM-07); đổi R-01, R-07, T-01, T-02, AC-01..AC-03 từ hai thành ba liên kết; thu hẹp mục ngoài phạm vi, theo SRC-33#L18, SRC-33#L24 và SRC-33#L25 |
| 1.0.0 | 2026-11-02 | HoaNguyen | Approved revision of 0.1.1 (major): thêm trang Hub (danh sách hub và thêm hub) vào phạm vi MVP theo SRC-33#L25; đổi R-01, R-07, AC-01..AC-03 (ba liên kết) và mục ngoài phạm vi |
| 1.1.0 | 2026-11-05 | Claude | Minor: form tạo alias dạng popup trên lớp phủ, tạo xong hoặc Hủy thì đóng (T-04, R-04, F-02, AC-12, thêm AC-42..AC-47) theo SRC-34#L17 và trả lời của owner SRC-35#L25 |
| 1.1.0 | 2026-11-05 | HoaNguyen | Approved revision of 1.0.0 (minor): Form tạo alias dạng popup, tạo xong thì đóng (SRC-34#L17) |
| 2.0.0 | 2026-11-05 | Claude | Major: thêm đặt lại mật khẩu dạng popup (R-11, P-03, F-05, AC-48..AC-53, AC-55, AC-56, ASM-08; R-07 ngoại lệ), bỏ nút Chi tiết và bấm địa chỉ để xem chi tiết (R-03, AC-09, AC-16, AC-54); thu hẹp mục ngoài phạm vi; theo SRC-36#L17 và SRC-37#L25 |
| 2.0.0 | 2026-11-05 | HoaNguyen | Approved revision of 1.1.0 (major): Thêm đặt lại mật khẩu dạng popup, bỏ nút Chi tiết, bấm địa chỉ để xem chi tiết (SRC-36#L17, SRC-37#L25) |
| 2.0.1 | 2026-11-05 | HoaNguyen | Approved revision of 2.0.0 (patch): trích SRC-62 thay SRC-25 đã bị thay thế (SRC-38); review skipped: SPEC-6 chỉ đổi trích dẫn SRC-25 sang SRC-62 |
| 2.1.0 | 2026-11-06 | HoaNguyen | Approved revision of 2.0.1 (minor): màu theo logo InApps, Hướng B của SRC-62 (SRC-61#L26); review skipped: chỉ đổi mã màu và trích dẫn sang SRC-62 (SRC-61), hành vi không đổi |
| 2.2.0 | 2026-11-07 | HoaNguyen | Approved revision of 2.1.0 (minor): đổi trích dẫn SRC-62 sang SRC-78 (SRC-62 superseded); màu accent #c93f1a thành #b8380f theo SRC-149#L40; review skipped: chỉ đổi trích dẫn SRC-62 sang SRC-78; màu accent theo SRC-149#L40 |
| 3.0.0 | 2026-11-08 | Claude | Major: admin dùng shell chung với Mail, Calendar, Drive (rail "Quản trị", menu bảy mục), /admin chuyển tới /admin/accounts thay ba thẻ (T-01, T-02, T-09, R-01, R-12, AC-01..AC-03, AC-23, AC-40, AC-57, AC-58); thêm tạo admin, cấp hoặc thu hồi vai trò admin, bước tạo alias và thử lại (R-13..R-15, F-06..F-08); thêm tắt, bật hub, sửa sức chứa, kiểm delegation (R-09, R-16..R-18, F-09, AC-29); thêm trang Nâng cấp alias, Chuyển nhân viên thành alias, Thông báo, Đối soát (R-19..R-23, F-10..F-13); chữ VI và EN (R-07, R-24, mục 12); quy tắc chung (R-25); thêm T-07..T-09, DF-03..DF-08, S-13..S-44, X-22..X-70, P-04..P-14, AC-57..AC-126, ASM-09..ASM-27, R-26, S-45, X-71, X-72, UI-57..UI-63 (sau review specs/review/SPEC-6-3.0.0.md: sửa Hướng B, trích nguồn đối soát và sức chứa, "Không nhận alias mới" theo SPEC-2/R-11, trạng thái chưa có lượt đối soát, mã job trong địa chỉ trang, ánh xạ lỗi R-15, R-16, token tối; các lựa chọn chưa có nguồn thành ASM-11..ASM-27); sửa R-03, R-06, ASM-01..ASM-04, N-01, N-02 và mục ngoài phạm vi; theo SRC-80#L17, SRC-80#L21, SRC-80#L23, SRC-80#L27 |
| 3.0.0 | 2026-11-08 | HoaNguyen | Approved revision of 2.2.0 (major): Admin dùng shell chung và đủ màn hình (SRC-80) |
| 3.1.0 | 2026-11-08 | HoaNguyen | Approved revision of 3.0.0 (minor): rail của admin hiện bốn icon, Hộp thư/Lịch/Drive mờ (SRC-82) |
| 3.2.0 | 2026-11-10 | HoaNguyen | Revision of 3.1.0 (minor): SRC-85: thêm R-27 nút và hộp thoại "Xóa hẳn hub" cho hub đã tắt (quy tắc xóa hẳn hub rỗng của SPEC-2), UI-24, UI-65 tới UI-67, AC-129 tới AC-131 |
| 3.2.0 | 2026-12-01 | Claude | Chỉ đổi trích dẫn, giá trị giữ nguyên: SRC-78 superseded bởi SRC-149 (SRC-148) nên trích SRC-149 cho các dòng giá trị không đổi; bố cục cột icon 72px, cột menu 256px và ngăn kéo trích lại quyết định gốc SRC-72 (T-02, T-09, R-01); bố cục mới theo SRC-149 làm ở bản 3.3.0 |
| 3.2.0 | 2026-12-01 | HoaNguyen | Approved revision of 3.1.0 (minor): SRC-85: thêm thao tác Xóa hẳn hub rỗng (hub đã tắt, không còn alias); SRC-137, SRC-138: bề rộng và thẻ của trang quản trị; review skipped: chỉ đổi trích dẫn SRC-78 sang SRC-149, giá trị giữ nguyên; bố cục cột icon trích lại SRC-72 |
