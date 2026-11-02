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
revision_reason: thêm màn hình hub (danh sách, thêm, tắt/bật, sửa sức chứa) vào phạm vi MVP theo SRC-33#L18; đổi R-01, AC-01..AC-03 (ba liên kết) và mục ngoài phạm vi
---

# SPEC-6: Giao diện quản trị

<!-- Skyline SPEC (feature flow, full). Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). -->

## 1. Scope

Owner yêu cầu xem và làm giao diện phần admin (SRC-30#L16), theo design system hướng A đã duyệt (SRC-25#L15). SPEC này nói giao diện của trang chủ admin, trang Tài khoản (danh sách, lọc, phân trang, tạo alias, chi tiết, xóa, tắt hoặc bật login), trang Hub (danh sách hub với tải và sức chứa, thêm hub, tắt hoặc bật lại, sửa sức chứa; thêm theo yêu cầu của owner ở SRC-33#L18) và trang Nhật ký audit. [CLARIFY: SRC-33#L18 chỉ xác nhận có làm màn hình hub; phạm vi gồm tắt, bật lại và sửa sức chứa hay chỉ danh sách và thêm hub (ghi chú MVP 01/11 chỉ nêu "thêm hub")?] Hành vi của các màn hình giữ theo SPEC-1 và SPEC-2; SPEC này không đổi API, quyền hay chữ thông báo đã có.

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | Trang quản trị | Một trong bốn trang của admin: trang chủ /admin, Tài khoản /admin/accounts, Hub /admin/hubs, Nhật ký audit /admin/audit | SRC-30#L16, SRC-33#L18 |
| T-02 | Điều hướng quản trị | Thanh ba liên kết "Tài khoản", "Hub" và "Nhật ký audit" trên mọi trang quản trị | SRC-30#L16, SRC-33#L18 |
| T-03 | Huy hiệu trạng thái | Chữ trạng thái của tài khoản đặt trong khung nhỏ, tô màu theo token | SRC-25#L34, SRC-25#L37, SRC-25#L38 |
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
| X-19 | S-10 | thêm, tắt, bật lại hoặc sửa sức chứa thành công | | S-09 | R-10, R-11 |
| X-20 | S-11 | thêm hub thành công | | S-09 | R-10 |

Các ô còn lại của lưới bị từ chối vì màn hình không có điều khiển đó: trạng thái đang tải không có Thử lại hay lọc; trạng thái rỗng và lỗi không có phân trang; trạng thái có dữ liệu và rỗng không có Thử lại. Ở danh sách hub, trạng thái đang tải, rỗng và lỗi không có nút tắt, bật lại hay sửa sức chứa vì chưa có hàng nào; trạng thái lỗi không có form thêm hub; thao tác bị API từ chối giữ nguyên trạng thái hiện tại và chỉ hiện banner.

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
| R-09 | Danh sách hub hiện đúng một trong bốn trạng thái như R-02: skeleton năm dòng khi đang tải; câu "Chưa có hub nào." không có nút khi rỗng; banner lỗi "Không tải được danh sách hub." có nút "Thử lại" khi lỗi; bảng khi có hub. Ở bề rộng 1280 bảng có bốn cột (Địa chỉ, Trạng thái, Tải, Thao tác), cột Tải ghi "tải/sức chứa" (ví dụ 10/30) [CLARIFY: "tải" là tải đọc từ Google (SPEC-2/R-12), tải lưu trong app (SPEC-2/DF-04) hay tải Google cộng chỗ giữ?]; ở bề rộng 375 mỗi hub là một thẻ xếp dọc có đủ các trường và các nút. Hub bị tắt vẫn nằm trong danh sách với huy hiệu "Đã tắt" màu #475569, hub bật có huy hiệu "Đang bật" màu #2563eb (hành vi theo SPEC-2/R-13) | SRC-33#L18, SRC-25#L48, SRC-25#L49, SRC-25#L50, SRC-25#L19, SRC-25#L37, SRC-25#L38, SRC-25#L36 |
| R-10 | Trên trang Hub có form thêm hub một ô "Địa chỉ hub" và nút chính "Thêm hub" (nền #2563eb, chữ #ffffff); bấm thì gọi API thêm hub, thành công thì danh sách tải lại, hub mới đang bật và ô được xóa; API từ chối vì app chưa mạo danh được hộp thư thì hiện banner nêu delegation chưa được ủy quyền và cách sửa, không hub nào được thêm; lỗi khác hiện banner chung [CLARIFY: banner mạo danh hiện nguyên văn lời giải thích của API theo SPEC-2/R-16 hay một câu cố định; địa chỉ đã là hub, không phải user có licence, là quản trị viên directory và ô trống có câu riêng hay chung?]; trong lúc gửi nút bị khóa | SRC-33#L18, SRC-25#L37, SRC-25#L38 |
| R-11 | Mỗi hub bật có nút "Tắt hub" và ô số "Sức chứa" kèm nút "Lưu sức chứa"; mỗi hub tắt có nút "Bật lại". Tắt hoặc bật lại thành công thì danh sách tải lại; bị từ chối (hub còn alias, hoặc app không còn mạo danh được hộp thư) thì hiện banner với lý do, trạng thái hub không đổi. Sức chứa hợp lệ là số nguyên từ 1 đến 30: lưu thành công thì cột Tải hiện sức chứa mới; giá trị nhỏ hơn 1 hoặc lớn hơn 30 bị API từ chối và hiện banner "Sức chứa phải từ 1 đến 30.", giá trị cũ giữ nguyên | SRC-33#L18, SRC-25#L37, SRC-25#L38 |

<!-- decision: R-02 -->
| C: Lần tải đầu đã xong | C: Lần tải đầu lỗi | C: Số tài khoản đã tải > 0 | A: Danh sách hiện |
| --- | --- | --- | --- |
| N | - | - | skeleton năm dòng |
| Y | Y | - | banner lỗi và nút Thử lại, không có bảng |
| Y | N | N | câu giải thích, không có nút |
| Y | N | Y | bảng tài khoản |

## 6. Permissions

| Code | Action | BRIEF-1/A-01 Alias user | BRIEF-1/A-02 Admin |
| --- | --- | --- | --- |
| P-01 | Thấy các trang quản trị | N | Y |
| P-02 | Thêm, tắt, bật lại hub và sửa sức chứa hub trên trang Hub | N | Y |

## 7. Flows

### F-01 Xem danh sách tài khoản

1. Admin mở /admin và thấy tiêu đề, hai thẻ điều hướng (R-01).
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

### F-04 Quản lý hub

1. Admin bấm "Hub"; danh sách hiện skeleton (S-09, R-09).
2. Có hub thì hiện bảng hoặc thẻ (X-15); không có thì hiện "Chưa có hub nào." (X-16); tải lỗi thì hiện banner, bấm Thử lại (X-17, X-18).
3. Admin nhập địa chỉ và bấm "Thêm hub"; thành công thì danh sách tải lại (X-19, X-20, R-10).
4. Admin bấm "Tắt hub", "Bật lại" hoặc "Lưu sức chứa" ở một hub; thành công thì danh sách tải lại (X-19, R-11).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |
| AC-01 | Admin, màn hình rộng 1280 | Mở /admin | Có thanh phiên, tiêu đề "Quản trị" và ba thẻ lớn "Tài khoản", "Hub" và "Nhật ký audit" | R-01, P-01, F-01 |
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
| AC-26 | API hub trả lời chậm, có 3 hub | Mở /admin/hubs | Hiện đúng 5 dòng skeleton, rồi 3 hub; skeleton biến mất | R-09, X-15, F-04 |
| AC-27 | 0 hub | Mở /admin/hubs | Hiện "Chưa có hub nào." và không có bảng, không có nút Tắt hub, Bật lại hay Lưu sức chứa; form thêm hub vẫn có | R-09, X-16 |
| AC-28 | API hub trả lỗi ở lần tải đầu, rồi hồi phục với 3 hub | Mở /admin/hubs rồi bấm "Thử lại" | Trước: banner "Không tải được danh sách hub." có nút "Thử lại", không có bảng, không có form thêm hub; sau: 5 dòng skeleton rồi 3 hub, banner biến mất | R-09, X-17, X-18 |
| AC-29 | hub-1 bật có tải 10 và sức chứa 30; hub-2 tắt có tải 0 và sức chứa 30; màn hình rộng 1280 | Mở /admin/hubs | Bảng bốn cột (Địa chỉ, Trạng thái, Tải, Thao tác); hub-1 ghi "Đang bật" màu #2563eb, "10/30", nút "Tắt hub"; hub-2 vẫn trong danh sách, ghi "Đã tắt" màu #475569, "0/30", nút "Bật lại" | R-09, R-11 |
| AC-30 | Một hub có địa chỉ 80 ký tự; màn hình rộng 375 | Mở /admin/hubs | Mỗi hub là một thẻ; địa chỉ không làm trang cuộn ngang; các nút của hub nằm trong khung nhìn và bấm được | R-09, R-06 |
| AC-31 | Danh sách hub đã tải; API cho phép thêm hub6 | Nhập địa chỉ hub6 và bấm "Thêm hub" | Một lời gọi thêm hub với địa chỉ đó; danh sách tải lại và hub6 hiện "Đang bật"; ô địa chỉ trống; nút "Thêm hub" nền #2563eb chữ #ffffff | R-10, X-19, F-04 |
| AC-32 | API thêm hub trả mã HUB_IMPERSONATION_FAILED cho hub7 | Nhập địa chỉ hub7 và bấm "Thêm hub" | Banner màu #dc2626 "Không thêm được hub: app chưa mạo danh được hộp thư này. Hãy ủy quyền delegation cho hộp thư rồi thử lại."; danh sách không có hub7 | R-10 |
| AC-33 | API thêm hub trả lời chậm | Bấm "Thêm hub" | Nút bị khóa cho tới khi API trả lời | R-10 |
| AC-34 | hub-2 bật, 0 alias | Bấm "Tắt hub" ở hub-2 | Một lời gọi tắt hub-2; danh sách tải lại và hub-2 vẫn trong danh sách, ghi "Đã tắt" | R-11, X-19 |
| AC-35 | hub-1 bật còn alias; API tắt hub từ chối | Bấm "Tắt hub" ở hub-1 | Banner màu #dc2626 nêu lý do hub còn alias; hub-1 vẫn ghi "Đang bật" | R-11 |
| AC-36 | hub-2 tắt; API bật lại thành công | Bấm "Bật lại" ở hub-2 | Một lời gọi bật lại hub-2; danh sách tải lại và hub-2 ghi "Đang bật" | R-11, X-19 |
| AC-37 | hub-2 tắt; API bật lại từ chối vì app không còn mạo danh được hộp thư | Bấm "Bật lại" ở hub-2 | Banner màu #dc2626 nêu lý do; hub-2 vẫn ghi "Đã tắt" | R-11 |
| AC-38 | hub-1 sức chứa 30 | Nhập 12 vào ô sức chứa rồi bấm "Lưu sức chứa" | Một lời gọi đặt sức chứa 12; cột Tải của hub-1 hiện "10/12" | R-11, X-19 |
| AC-39 | hub-1 sức chứa 12 | Nhập 30 (biên trên) rồi 1 (biên dưới) và lưu từng lần | Mỗi lần một lời gọi và danh sách tải lại; lần cuối cột Tải hiện "10/1" | R-11 |
| AC-40 | hub-1 sức chứa 12; API từ chối giá trị ngoài 1 đến 30 | Nhập 31 rồi bấm "Lưu sức chứa" | Banner màu #dc2626 "Sức chứa phải từ 1 đến 30."; cột Tải của hub-1 vẫn "10/12" | R-11 |
| AC-41 | Phiên alias | Mở /admin/hubs | Bị từ chối: trang chuyển về /inbox; không có điều hướng quản trị và không có lời gọi API hub nào | P-01, P-02 |
| AC-42 | 0 hub; API cho phép thêm hub6 | Nhập địa chỉ hub6 và bấm "Thêm hub" | Một lời gọi thêm hub với địa chỉ đó; câu "Chưa có hub nào." biến mất, hub6 hiện "Đang bật" trong bảng | R-10, X-20 |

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
| ASM-03 | Chữ, thứ tự điều hướng (Tài khoản, Hub, Nhật ký audit), tên cột và bố cục của trang Hub (R-09 tới R-11, AC-26 tới AC-42) là đề xuất của Claude vì chưa có chữ nào được duyệt cho màn hình này; SPEC-2 nêu hành vi nhưng không nêu chữ | owner xác nhận khi duyệt |
| ASM-04 | "Lịch sử" của hub tắt (SPEC-2/AC-44) xem ở trang Nhật ký audit (hành vi thêm, tắt, bật, sửa sức chứa hub đã được ghi audit), không có cột hay bảng lịch sử riêng trên trang Hub | owner xác nhận khi duyệt |
| ASM-05 | Trang Hub không hiện hub đang ngừng (retiring), không có nút retire, chuyển hub hay đối soát: thuộc phần nâng cao đã hoãn | owner xác nhận khi duyệt |

## 11. Out of scope

- Các hộp thoại AdminRoleDialog và TemporaryPasswordDialog, màn hình đăng nhập, đổi mật khẩu và lịch sử bảo mật: làm ở vòng sau (SRC-30#L16).
- Chuyển hub, retire hub, đối soát hub, nhập hộp thư và thông báo toàn hệ thống: thuộc phần nâng cao đã hoãn (SRC-30#L16). Danh sách hub, thêm hub, tắt hoặc bật lại và sửa sức chứa nằm trong SPEC này (SRC-33#L18).
- Chế độ tối (SRC-26#L18).

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-11-01 | Claude | Bản nháp full từ SRC-30 và SRC-25 |
| 0.1.0 | 2026-11-01 | HoaNguyen | Approved |
| 0.1.1 | 2026-11-01 | Claude | Chi tiết tài khoản dạng popup (T-04, R-04, AC-16) theo SRC-31 |
| 0.1.1 | 2026-11-01 | HoaNguyen | Approved revision of 0.1.0 (patch): chi tiết tài khoản hiện dạng popup theo yêu cầu của owner |
| 1.0.0 | 2026-11-02 | Claude | Major: thêm trang Hub (T-06, DF-02, S-09..S-12, X-15..X-20, R-09..R-11, P-02, F-04, AC-26..AC-42); đổi R-01, T-01, T-02, AC-01..AC-03 từ hai thành ba liên kết; thu hẹp mục ngoài phạm vi, theo SRC-33#L18 |
