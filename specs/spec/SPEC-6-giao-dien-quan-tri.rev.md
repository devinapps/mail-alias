---
id: SPEC-6
title: Giao diện quản trị
version: 1.0.0
status: draft
owner: HoaNguyen
flow: feature
depth: full
risk: high
review:
parent: []
supersedes:
approved_by:
approved_at:
approved_hash:
revises: 0.1.1
revision_reason: thêm trang Hub (danh sách hub và thêm hub) vào phạm vi MVP theo SRC-33#L18 và SRC-33#L21; đổi R-01, AC-01..AC-03 (ba liên kết) và mục ngoài phạm vi
---

# SPEC-6: Giao diện quản trị

<!-- Skyline SPEC (feature flow, full). Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). -->

## 1. Scope

Owner yêu cầu xem và làm giao diện phần admin (SRC-30#L16), theo design system hướng A đã duyệt (SRC-25#L15). SPEC này nói giao diện của trang chủ admin, trang Tài khoản (danh sách, lọc, phân trang, tạo alias, chi tiết, xóa, tắt hoặc bật login), trang Hub (danh sách hub với tải và sức chứa, thêm hub; theo yêu cầu của owner ở SRC-33#L18 và SRC-33#L21) và trang Nhật ký audit. Trang Hub chỉ có danh sách và thêm hub; tắt, bật lại và sửa sức chứa hub chưa nằm trong SPEC này (SRC-33#L20). Hành vi của các màn hình giữ theo SPEC-1 và SPEC-2; SPEC này không đổi API, quyền hay chữ thông báo đã có.

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | Trang quản trị | Một trong bốn trang của admin: trang chủ /admin, Tài khoản /admin/accounts, Hub /admin/hubs, Nhật ký audit /admin/audit | SRC-30#L16, SRC-33#L18 |
| T-02 | Điều hướng quản trị | Thanh ba liên kết "Tài khoản", "Hub" và "Nhật ký audit", theo thứ tự đó, trên mọi trang quản trị | SRC-30#L16, SRC-33#L18 |
| T-03 | Huy hiệu trạng thái | Chữ trạng thái của tài khoản hoặc hub đặt trong khung nhỏ, tô màu theo token | SRC-25#L34, SRC-25#L37, SRC-25#L38 |
| T-04 | Hộp thoại | Lớp phủ giữa màn hình dùng cho hộp thoại xóa và hộp thoại chi tiết tài khoản | SRC-30#L16, SRC-31#L16 |
| T-05 | Skeleton, banner lỗi | Năm dòng giả khi tải; dải lỗi có nút Thử lại, như ở giao diện mail | SRC-25#L48, SRC-25#L50 |
| T-06 | Hub | Hộp thư Workspace mà app mạo danh để giữ alias; có địa chỉ, trạng thái bật hoặc tắt, sức chứa và tải | SRC-33#L18 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | Tài khoản.địa chỉ | text | yes | dài thì xuống dòng hoặc bị cắt, không làm trang cuộn ngang (R-06) | SRC-25#L51, SRC-25#L19 |
| DF-02 | Hub.địa chỉ | text | yes | dài thì xuống dòng hoặc bị cắt, không làm trang cuộn ngang (R-06) | SRC-25#L19 |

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
| X-19 | S-10 | thêm hub thành công | | S-10 | R-10 |
| X-20 | S-11 | thêm hub thành công | | S-10 | R-10 |
| X-21 | S-12 | thêm hub thành công | | S-09 | R-10 |

Các ô còn lại của lưới bị từ chối vì màn hình không có điều khiển đó: trạng thái đang tải không có Thử lại hay lọc; trạng thái rỗng và lỗi không có phân trang; trạng thái có dữ liệu và rỗng không có Thử lại. Ở danh sách hub, trạng thái đang tải không có form thêm hub; trạng thái đang tải, rỗng và có hub không có Thử lại; danh sách hub không có lọc, phân trang hay nút nào ở từng hàng; thêm hub bị API từ chối giữ nguyên trạng thái hiện tại và chỉ hiện banner.

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Mọi trang quản trị có thanh phiên ở đầu, tiêu đề trang và điều hướng quản trị với ba liên kết "Tài khoản", "Hub" và "Nhật ký audit"; liên kết của trang đang mở được đánh dấu là trang hiện tại; trang chủ /admin hiện ba liên kết dạng thẻ lớn | SRC-30#L16, SRC-33#L18, SRC-25#L34 |
| R-02 | Danh sách tài khoản hiện đúng một trong bốn trạng thái: skeleton năm dòng khi đang tải; câu "Không có tài khoản nào." không có nút khi rỗng; banner lỗi "Không tải được danh sách tài khoản. Hãy thử lại." có nút "Thử lại" khi lỗi; bảng khi có tài khoản | SRC-25#L48, SRC-25#L49, SRC-25#L50 |
| R-03 | Ở bề rộng 1280 danh sách tài khoản là bảng sáu cột (Địa chỉ, Tên hiển thị, Hub, Vai trò, Trạng thái, Thao tác); ở bề rộng 375 mỗi tài khoản là một thẻ xếp dọc có đủ các trường và nút Chi tiết, Tắt hoặc Bật login, Xóa; trạng thái hiện bằng huy hiệu chữ: "Đang bật" màu #2563eb, "Đang chờ dọn" màu #dc2626, các trạng thái còn lại màu #475569 | SRC-25#L19, SRC-25#L37, SRC-25#L38, SRC-25#L36 |
| R-04 | Form tạo alias, hộp thoại chi tiết tài khoản và hộp thoại xóa dùng token hướng A và Button chung; chi tiết tài khoản hiện dạng popup giữa màn hình trên lớp phủ như hộp thoại xóa (SRC-31#L16); nút gửi của form là nút chính (nền #2563eb, chữ #ffffff); hộp thoại xóa nằm giữa màn hình trên lớp phủ, nêu địa chỉ cần xóa, nút "Xác nhận xóa" màu #dc2626 và nút "Hủy"; ở bề rộng 375 hộp thoại không vượt khung nhìn | SRC-25#L34, SRC-25#L37, SRC-25#L38, SRC-25#L19 |
| R-05 | Trang Nhật ký audit có bộ lọc ba trường và bốn trạng thái như R-02: skeleton, "Không có bản ghi nào.", banner lỗi "Không tải được nhật ký audit. Hãy thử lại." có nút "Thử lại", bảng; từ bản ghi thứ 50 trở đi có nút "Xem thêm" ở cuối; ở 375 mỗi bản ghi là một thẻ | SRC-25#L48, SRC-25#L49, SRC-25#L50, SRC-25#L19 |
| R-06 | Mỗi trang quản trị dùng được ở bề rộng 375 và 1280 mà không phải cuộn ngang trang | SRC-25#L19 |
| R-07 | Chữ nút, nhãn và thông báo của các màn hình quản trị đã có trước bản 1.0.0 (trang chủ, Tài khoản, Nhật ký audit) giữ nguyên như hiện có; chỉ cách trình bày đổi. Chữ của trang Hub là chữ mới, theo ASM-03 | SRC-30#L16 |
| R-08 | Danh sách tài khoản mỗi trang 50 tài khoản, có nút "Trang trước" và "Trang sau" cùng dòng "Trang N (T tài khoản)" ở cuối bảng; "Trang trước" khóa ở trang 1 và "Trang sau" khóa ở trang cuối | SRC-25#L29, SRC-30#L16 |
| R-09 | Danh sách hub hiện đúng một trong bốn trạng thái như R-02: skeleton năm dòng khi đang tải; câu "Chưa có hub nào." không có nút khi rỗng; banner lỗi "Không tải được danh sách hub." có nút "Thử lại" khi lỗi; bảng khi có hub. Mọi hub đều có trong danh sách, kể cả hub đã tắt. Ở bề rộng 1280 bảng có ba cột (Địa chỉ, Trạng thái, Tải); cột Tải ghi "tải/sức chứa" với tải là số địa chỉ Google đang chuyển về hub (ví dụ 10/30); ở bề rộng 375 mỗi hub là một thẻ xếp dọc có đủ ba trường. Trạng thái hiện bằng huy hiệu chữ: "Đang bật" màu #2563eb, "Đã tắt" màu #475569 | SRC-33#L18, SRC-33#L20, SRC-25#L48, SRC-25#L49, SRC-25#L50, SRC-25#L19, SRC-25#L37, SRC-25#L38, SRC-25#L36 |
| R-10 | Trang Hub có form thêm hub một ô "Địa chỉ hub" và nút chính "Thêm hub" (nền #2563eb, chữ #ffffff); form hiện ở trạng thái có hub, rỗng và lỗi, không hiện khi đang tải. Nút "Thêm hub" bị khóa khi ô trống hoặc chỉ có dấu cách, và khi đang gửi. Thêm thành công thì ô được xóa, danh sách tải lại và hub mới hiện "Đang bật"; lúc tải lại ở trạng thái có hub hay rỗng danh sách giữ nguyên hiển thị (không về skeleton), ở trạng thái lỗi danh sách về skeleton. API từ chối vì app chưa mạo danh được hộp thư thì banner hiện nguyên văn lời giải thích mà API trả; mọi lỗi khác hiện banner "Không thêm được hub. Hãy kiểm tra địa chỉ rồi thử lại."; không hub nào được thêm khi bị từ chối và nội dung ô giữ nguyên | SRC-33#L18, SRC-33#L20, SRC-25#L37, SRC-25#L38 |

<!-- decision: R-02 -->
| C: Lần tải đầu đã xong | C: Lần tải đầu lỗi | C: Số tài khoản đã tải > 0 | A: Danh sách hiện |
| --- | --- | --- | --- |
| N | - | - | skeleton năm dòng |
| Y | Y | - | banner lỗi và nút Thử lại, không có bảng |
| Y | N | N | câu giải thích, không có nút |
| Y | N | Y | bảng tài khoản |

<!-- decision: R-09 -->
| C: Lần tải đầu đã xong | C: Lần tải đầu lỗi | C: Số hub đã tải > 0 | A: Danh sách hub hiện |
| --- | --- | --- | --- |
| N | - | - | skeleton năm dòng, không có form thêm hub |
| Y | Y | - | banner lỗi và nút Thử lại, có form thêm hub, không có bảng |
| Y | N | N | câu giải thích, có form thêm hub |
| Y | N | Y | bảng hub, có form thêm hub |

## 6. Permissions

| Code | Action | BRIEF-1/A-01 Alias user | BRIEF-1/A-02 Admin |
| --- | --- | --- | --- |
| P-01 | Thấy các trang quản trị | N | Y |
| P-02 | Thấy danh sách hub và thêm hub trên trang Hub (hành vi theo SPEC-2/R-13) | N | Y |

## 7. Flows

### F-01 Xem danh sách tài khoản

1. Admin mở /admin và thấy tiêu đề, ba thẻ điều hướng (R-01).
2. Admin bấm "Tài khoản"; danh sách hiện skeleton (S-01, R-02).
3. Có tài khoản thì hiện bảng hoặc thẻ (X-01, R-03); không có thì hiện câu giải thích (X-02).
4. Tải lỗi thì hiện banner lỗi, admin bấm Thử lại (X-03, X-04).
5. Admin lọc hoặc đổi trang thì quay về bước 2 (X-05, X-06, X-07, R-08).

### F-02 Tạo và xóa tài khoản

1. Admin bấm "Tạo alias"; form hiện ra (R-04).
2. Admin bấm "Xóa" ở một tài khoản; hộp thoại xóa hiện, nêu địa chỉ (R-04).
3. Bấm "Hủy" thì đóng và không gọi API; bấm "Xác nhận xóa" thì tài khoản bị xóa theo SPEC-2.

### F-03 Xem nhật ký audit

1. Admin bấm "Nhật ký audit"; danh sách hiện skeleton (S-05, R-05).
2. Có bản ghi thì hiện bảng hoặc thẻ (X-08); không có thì hiện "Không có bản ghi nào." (X-09).
3. Tải lỗi thì hiện banner lỗi, bấm Thử lại (X-10, X-11); lọc thì quay về bước 1 (X-12, X-13, X-14).

### F-04 Xem và thêm hub

1. Admin bấm "Hub"; danh sách hiện skeleton (S-09, R-09).
2. Có hub thì hiện bảng hoặc thẻ (X-15); không có thì hiện "Chưa có hub nào." (X-16); tải lỗi thì hiện banner, bấm Thử lại (X-17, X-18).
3. Admin nhập địa chỉ hub và bấm "Thêm hub"; thành công thì hub mới hiện trong danh sách (X-19, X-20, X-21, R-10); bị từ chối thì hiện banner và danh sách không đổi (R-10).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |
| AC-01 | Admin, màn hình rộng 1280 | Mở /admin | Có thanh phiên, tiêu đề "Quản trị" và ba thẻ lớn "Tài khoản", "Hub" và "Nhật ký audit" theo thứ tự đó | R-01, P-01, F-01 |
| AC-02 | Admin, màn hình rộng 375 | Mở /admin | Ba thẻ xếp dọc, mỗi thẻ rộng bằng vùng nội dung; trang không cuộn ngang | R-01, R-06 |
| AC-03 | Admin | Mở /admin/accounts | Điều hướng quản trị có "Tài khoản" đang là trang hiện tại, "Hub" và "Nhật ký audit" | R-01 |
| AC-04 | API trả lời chậm, có 3 tài khoản | Mở /admin/accounts | Hiện đúng 5 dòng skeleton, rồi 3 tài khoản; skeleton biến mất | R-02, X-01, F-01 |
| AC-05 | 0 tài khoản | Mở /admin/accounts | Hiện "Không có tài khoản nào." và không có bảng, không có nút nào trong vùng danh sách | R-02, X-02 |
| AC-06 | API trả lỗi ở lần tải đầu | Mở /admin/accounts | Hiện banner "Không tải được danh sách tài khoản. Hãy thử lại." có nút "Thử lại", không có bảng | R-02, X-03 |
| AC-07 | Đang ở trạng thái của AC-06, API đã hồi phục với 3 tài khoản | Bấm "Thử lại" | Hiện 5 dòng skeleton rồi 3 tài khoản; banner biến mất | R-02, X-04, F-01 |
| AC-08 | 3 tài khoản với trạng thái Đang bật, Đang chờ dọn, Đã tắt; màn hình rộng 1280 | Mở /admin/accounts | Bảng sáu cột đúng thứ tự; huy hiệu "Đang bật" màu #2563eb, "Đang chờ dọn" màu #dc2626, "Đã tắt" màu #475569 | R-03 |
| AC-09 | Một tài khoản có địa chỉ 80 ký tự; màn hình rộng 375 | Mở /admin/accounts | Mỗi tài khoản là một thẻ; địa chỉ không làm trang cuộn ngang; nút "Chi tiết", "Tắt login" và "Xóa" nằm trong khung nhìn và bấm được | R-03, R-06 |
| AC-10 | 51 tài khoản | Mở /admin/accounts rồi bấm "Trang sau" | Trang 1 có 50 tài khoản, dòng "Trang 1 (51 tài khoản)", "Trang trước" khóa và "Trang sau" bật; sau khi bấm có 1 tài khoản, "Trang sau" khóa | R-08, X-05 |
| AC-11 | 50 tài khoản | Mở /admin/accounts | Có 50 tài khoản, cả "Trang trước" và "Trang sau" đều khóa | R-08 |
| AC-12 | Danh sách có tài khoản | Bấm "Tạo alias" | Form hiện bốn trường (Địa chỉ alias, Tên hiển thị, Mật khẩu, Hub) với nút "Tạo alias" nền #2563eb chữ #ffffff và nút "Hủy" | R-04, F-02 |
| AC-13 | Form tạo alias, API trả mã ACCOUNT_ADDRESS_EXISTS | Bấm "Tạo alias" | Hiện dòng "Địa chỉ này đã có tài khoản." màu #dc2626 và form vẫn giữ nội dung đã nhập | R-04, R-07 |
| AC-14 | Danh sách có tài khoản "lan0@example.test" | Bấm "Xóa" ở tài khoản đó | Hộp thoại nằm giữa màn hình trên lớp phủ, nêu "lan0@example.test", nút "Xác nhận xóa" nền #dc2626 và nút "Hủy" | R-04, F-02 |
| AC-15 | Hộp thoại xóa đang mở, màn hình rộng 375 | Bấm "Hủy" | Hộp thoại đóng, 0 lời gọi API xóa; lúc mở, chiều rộng hộp thoại không vượt chiều rộng khung nhìn | R-04, R-06, F-02 |
| AC-16 | Danh sách có tài khoản | Bấm "Chi tiết" | Popup nằm giữa màn hình trên lớp phủ, hiện địa chỉ, tên hiển thị, vai trò, hub (nếu có), trạng thái và nút "Đóng"; bấm "Đóng" thì popup đóng; ở bề rộng 375 popup không vượt khung nhìn | R-04, R-06 |
| AC-17 | API tắt login trả mã LAST_ADMIN | Bấm "Tắt login" ở admin cuối | Hiện "Không thực hiện được: đây là admin đang bật cuối cùng." màu #dc2626 gần bảng; trạng thái tài khoản không đổi | R-07 |
| AC-18 | API audit trả lời chậm, có 3 bản ghi | Mở /admin/audit | Hiện đúng 5 dòng skeleton, rồi 3 bản ghi | R-05, X-08, F-03 |
| AC-19 | 0 bản ghi | Mở /admin/audit | Hiện "Không có bản ghi nào." và không có bảng | R-05, X-09 |
| AC-20 | API audit trả lỗi | Mở /admin/audit rồi bấm "Thử lại" khi API hồi phục | Trước: banner "Không tải được nhật ký audit. Hãy thử lại." có nút "Thử lại"; sau: skeleton rồi 3 bản ghi | R-05, X-10, X-11, F-03 |
| AC-21 | API audit trả đủ 50 bản ghi ở trang đầu | Mở /admin/audit rồi bấm "Xem thêm" | Có 50 dòng và nút "Xem thêm" ở cuối; sau khi bấm và API trả 2 bản ghi nữa, có 52 dòng và nút biến mất | R-05 |
| AC-22 | 14 bản ghi, màn hình rộng 375 | Mở /admin/audit | Mỗi bản ghi là một thẻ có đủ sáu trường; trang không cuộn ngang | R-05, R-06 |
| AC-23 | Phiên alias | Mở /admin | Bị từ chối: trang chuyển về /inbox; không có điều hướng quản trị | P-01 |
| AC-24 | Danh sách tài khoản đang ở trạng thái rỗng (S-03), rồi ở trạng thái lỗi (S-04) | Nhập "lan" và bấm "Lọc" | Mỗi lần đều hiện 5 dòng skeleton rồi kết quả mới; banner lỗi của lần trước biến mất | R-02, X-06, X-07 |
| AC-25 | Nhật ký audit đang có 14 bản ghi, rồi rỗng, rồi lỗi | Nhập tài khoản "lan0@example.test" và bấm "Lọc" | Mỗi lần đều hiện 5 dòng skeleton rồi kết quả mới | R-05, X-12, X-13, X-14 |
| AC-26 | API hub trả lời chậm, có 3 hub | Mở /admin/hubs | Hiện đúng 5 dòng skeleton và chưa có form thêm hub, rồi 3 hub và form thêm hub; skeleton biến mất | R-09, R-10, X-15, F-04 |
| AC-27 | 0 hub | Mở /admin/hubs | Hiện "Chưa có hub nào." và không có bảng, không có nút "Thử lại"; form thêm hub vẫn có | R-09, R-10, X-16 |
| AC-28 | API hub trả lỗi ở lần tải đầu, rồi hồi phục với 3 hub | Mở /admin/hubs rồi bấm "Thử lại" | Trước: banner "Không tải được danh sách hub." có nút "Thử lại", có form thêm hub, không có bảng; sau: 5 dòng skeleton rồi 3 hub, banner biến mất | R-09, X-17, X-18 |
| AC-29 | hub-1 bật có tải Google 10 và sức chứa 30; hub-2 tắt có tải Google 0 và sức chứa 30; màn hình rộng 1280 | Mở /admin/hubs | Bảng ba cột (Địa chỉ, Trạng thái, Tải); hub-1 ghi "Đang bật" màu #2563eb và "10/30"; hub-2 vẫn trong danh sách, ghi "Đã tắt" màu #475569 và "0/30"; hàng nào cũng không có nút | R-09 |
| AC-30 | Một hub có địa chỉ 80 ký tự; màn hình rộng 375 | Mở /admin/hubs | Mỗi hub là một thẻ có đủ ba trường; địa chỉ không làm trang cuộn ngang | R-09, R-06 |
| AC-31 | Danh sách có 3 hub; API cho phép thêm hub6 | Nhập địa chỉ hub6 và bấm "Thêm hub" | Danh sách có 4 hub không qua skeleton; hub6 ghi "Đang bật"; ô địa chỉ trống; nút "Thêm hub" nền #2563eb chữ #ffffff | R-10, X-19, F-04 |
| AC-32 | 0 hub; API cho phép thêm hub6 | Nhập địa chỉ hub6 và bấm "Thêm hub" | "Chưa có hub nào." biến mất; bảng có 1 hub là hub6 ghi "Đang bật" | R-10, X-20 |
| AC-33 | Danh sách đang ở trạng thái lỗi; API đã hồi phục và cho phép thêm hub6 | Nhập địa chỉ hub6 và bấm "Thêm hub" | Hiện 5 dòng skeleton rồi bảng có hub6; banner lỗi biến mất | R-10, X-21 |
| AC-34 | API thêm hub hub7 từ chối vì chưa mạo danh được, kèm lời giải thích "Delegation chưa được ủy quyền cho hộp thư này." | Nhập địa chỉ hub7 và bấm "Thêm hub" | Banner màu #dc2626 hiện đúng câu "Delegation chưa được ủy quyền cho hộp thư này."; danh sách không có hub7; ô địa chỉ vẫn là hub7 | R-10 |
| AC-35 | API thêm hub từ chối vì địa chỉ đã là hub | Nhập địa chỉ hub-1 và bấm "Thêm hub" | Banner màu #dc2626 "Không thêm được hub. Hãy kiểm tra địa chỉ rồi thử lại."; danh sách không đổi | R-10 |
| AC-36 | Ô địa chỉ hub trống | Mở /admin/hubs, rồi nhập "   " (ba dấu cách) | Nút "Thêm hub" khóa ở cả hai lúc; 0 lời gọi thêm hub | R-10 |
| AC-37 | API thêm hub trả lời chậm | Nhập hub6 và bấm "Thêm hub" | Nút khóa cho tới khi API trả lời; chỉ có 1 lời gọi thêm hub dù bấm lần hai | R-10 |
| AC-38 | Admin | Mở /admin/hubs | Điều hướng quản trị theo thứ tự "Tài khoản", "Hub", "Nhật ký audit"; "Hub" là trang hiện tại, "Tài khoản" không phải | R-01, T-02 |
| AC-39 | Phiên alias | Mở /admin/hubs | Bị từ chối: trang chuyển về /inbox; không có điều hướng quản trị và 0 lời gọi API hub | P-01, P-02 |

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Bề rộng | bề rộng màn hình phải chụp và kiểm | 375 và 1280 pixel | SRC-25#L19 |
| N-02 | Tương phản | tỷ lệ tương phản chữ và nền | không thấp hơn 4.5:1 | SRC-25#L20 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |
| ASM-01 | Giao diện không đổi API, quyền hay chữ thông báo đã duyệt của SPEC-1 và SPEC-2 | review diff của các task: chỉ đổi tệp giao diện và test |
| ASM-02 | Màn hình đổi mật khẩu tạm, đổi vai trò admin và lịch sử bảo mật chưa nằm trong SPEC này | owner xác nhận khi duyệt |
| ASM-03 | Chữ, thứ tự điều hướng (Tài khoản, Hub, Nhật ký audit), tên cột và bố cục của trang Hub (R-09, R-10, AC-26 tới AC-39) là đề xuất của Claude vì chưa có chữ nào được duyệt cho màn hình này; SPEC-2 nêu hành vi nhưng không nêu chữ | owner xác nhận khi duyệt |
| ASM-04 | Phạm vi trang Hub chọn theo đề xuất (a) ở SRC-33#L20: danh sách và thêm hub; tắt, bật lại, sửa sức chứa, hub đang ngừng và hub không truy cập được chưa có điều khiển hay dấu riêng, và "lịch sử" của hub (SPEC-2/AC-44) chưa có chỗ xem riêng trên trang này | owner xác nhận khi duyệt |
| ASM-05 | Cột Tải dùng tải đọc từ Google (SPEC-2/R-12); khi API đọc tải của một hub lỗi thì cả danh sách hub ở trạng thái lỗi, vì API hiện trả danh sách hub trong một lần gọi | owner xác nhận khi duyệt |

## 11. Out of scope

- Các hộp thoại AdminRoleDialog và TemporaryPasswordDialog, màn hình đăng nhập, đổi mật khẩu và lịch sử bảo mật: làm ở vòng sau (SRC-30#L16).
- Tắt hub, bật lại hub, sửa sức chứa hub, chuyển hub, retire hub, đối soát hub, nhập hộp thư và thông báo toàn hệ thống: thuộc phần nâng cao đã hoãn (SRC-30#L16, SRC-33#L20). Danh sách hub và thêm hub nằm trong SPEC này (SRC-33#L18, SRC-33#L21).
- Chế độ tối (SRC-26#L18).

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-11-01 | Claude | Bản nháp full từ SRC-30 và SRC-25 |
| 0.1.0 | 2026-11-01 | HoaNguyen | Approved |
| 0.1.1 | 2026-11-01 | Claude | Chi tiết tài khoản dạng popup (T-04, R-04, AC-16) theo SRC-31 |
| 0.1.1 | 2026-11-01 | HoaNguyen | Approved revision of 0.1.0 (patch): chi tiết tài khoản hiện dạng popup theo yêu cầu của owner |
| 1.0.0 | 2026-11-02 | Claude | Major: thêm trang Hub gồm danh sách và thêm hub (T-06, DF-02, S-09..S-12, X-15..X-21, R-09, R-10, P-02, F-04, AC-26..AC-39); đổi R-01, R-07, T-01, T-02, AC-01..AC-03 từ hai thành ba liên kết; thu hẹp mục ngoài phạm vi, theo SRC-33#L18 và SRC-33#L21 |
