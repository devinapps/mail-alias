---
id: SPEC-6
title: Giao diện quản trị
version: 2.2.0
status: approved
owner: HoaNguyen
flow: feature
depth: full
risk: high
review:
parent: []
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-07
approved_hash: sha256:7cff1847727793806d777093
---

# SPEC-6: Giao diện quản trị

<!-- Skyline SPEC (feature flow, full). Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). -->

## 1. Scope

Owner yêu cầu xem và làm giao diện phần admin (SRC-30#L16), theo design system hướng A đã duyệt (SRC-78#L15). SPEC này nói giao diện của trang chủ admin, trang Tài khoản (danh sách, lọc, phân trang, tạo alias, chi tiết, xóa, tắt hoặc bật login, đặt lại mật khẩu theo SRC-36#L17), trang Hub (danh sách hub với tải và sức chứa, thêm hub; theo yêu cầu của owner ở SRC-33#L18 và phạm vi owner chọn ở SRC-33#L24 và SRC-33#L25) và trang Nhật ký audit. Trang Hub chỉ có danh sách và thêm hub; tắt, bật lại và sửa sức chứa hub chưa nằm trong SPEC này (SRC-33#L24). Hành vi của các màn hình giữ theo SPEC-1 và SPEC-2; SPEC này không đổi API, quyền hay chữ thông báo đã có.

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | Trang quản trị | Một trong bốn trang của admin: trang chủ /admin, Tài khoản /admin/accounts, Hub /admin/hubs, Nhật ký audit /admin/audit | SRC-30#L16, SRC-33#L18 |
| T-02 | Điều hướng quản trị | Thanh ba liên kết "Tài khoản", "Hub" và "Nhật ký audit", theo thứ tự đó, trên mọi trang quản trị | SRC-30#L16, SRC-33#L18 |
| T-03 | Huy hiệu trạng thái | Chữ trạng thái của tài khoản hoặc hub đặt trong khung nhỏ, tô màu theo token | SRC-78#L34, SRC-78#L40, SRC-78#L43 |
| T-04 | Hộp thoại | Lớp phủ giữa màn hình dùng cho hộp thoại xóa, hộp thoại chi tiết tài khoản và form tạo alias | SRC-30#L16, SRC-31#L16, SRC-34#L17 |
| T-05 | Skeleton, banner lỗi | Năm dòng giả khi tải; dải lỗi có nút Thử lại, như ở giao diện mail | SRC-78#L59, SRC-78#L61 |
| T-06 | Hub | Hộp thư Workspace mà app mạo danh để giữ alias; có địa chỉ, trạng thái bật hoặc tắt, sức chứa và tải | SRC-33#L24, SRC-33#L25 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | Tài khoản.địa chỉ | text | yes | dài thì xuống dòng hoặc bị cắt, không làm trang cuộn ngang (R-06) | SRC-78#L62, SRC-78#L19 |
| DF-02 | Hub.địa chỉ | text | yes | dài thì không làm trang cuộn ngang và không đè lên cột khác (R-06) | SRC-78#L19 |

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
| X-19 | S-10 | API thêm hub trả thành công | | S-09 | R-10 |
| X-20 | S-11 | API thêm hub trả thành công | | S-09 | R-10 |
| X-21 | S-12 | API thêm hub trả thành công | | S-09 | R-10 |

Các ô còn lại của lưới bị từ chối vì màn hình không có điều khiển đó: trạng thái đang tải không có Thử lại hay lọc; trạng thái rỗng và lỗi không có phân trang; trạng thái có dữ liệu và rỗng không có Thử lại. Ở danh sách hub, trạng thái đang tải không có form thêm hub; trạng thái đang tải, rỗng và có hub không có Thử lại; danh sách hub không có lọc, phân trang hay nút nào ở từng hàng. Thêm hub bị API từ chối giữ nguyên trạng thái hiện tại, chỉ hiện banner của form (R-10).

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Mọi trang quản trị có thanh phiên ở đầu, tiêu đề trang và điều hướng quản trị với ba liên kết "Tài khoản", "Hub" và "Nhật ký audit"; liên kết của trang đang mở được đánh dấu là trang hiện tại; trang chủ /admin hiện ba liên kết dạng thẻ lớn | SRC-30#L16, SRC-33#L18, SRC-78#L34 |
| R-02 | Danh sách tài khoản hiện đúng một trong bốn trạng thái: skeleton năm dòng khi đang tải; câu "Không có tài khoản nào." không có nút khi rỗng; banner lỗi "Không tải được danh sách tài khoản. Hãy thử lại." có nút "Thử lại" khi lỗi; bảng khi có tài khoản | SRC-78#L59, SRC-78#L60, SRC-78#L61 |
| R-03 | Ở bề rộng 1280 danh sách tài khoản là bảng sáu cột (Địa chỉ, Tên hiển thị, Hub, Vai trò, Trạng thái, Thao tác); ở bề rộng 375 mỗi tài khoản là một thẻ xếp dọc có đủ các trường và nút; nút thao tác là "Đặt lại mật khẩu", Tắt hoặc Bật login, Xóa, không có nút "Chi tiết" (SRC-36#L17, SRC-37#L17, SRC-37#L22); dòng hay thẻ của chính tài khoản đang đăng nhập không có nút "Đặt lại mật khẩu" (SRC-37#L21); địa chỉ tài khoản ở bảng và thẻ là một nút (ASM-08), bấm được bằng chuột và bàn phím, có kiểu chữ liên kết màu #b8380f, và mở popup chi tiết (SRC-36#L17, SRC-37#L22); trạng thái hiện bằng huy hiệu chữ: "Đang bật" màu #b8380f, "Đang chờ dọn" màu #b91c1c, các trạng thái còn lại màu #5c5d5d | SRC-78#L19, SRC-78#L40, SRC-78#L43, SRC-78#L38, SRC-36#L17, SRC-37#L17, SRC-37#L21, SRC-37#L22, SRC-37#L25, SRC-61#L26 |
| R-04 | Form tạo alias, hộp thoại chi tiết tài khoản và hộp thoại xóa dùng token của SRC-78 và Button chung; chi tiết tài khoản hiện dạng popup giữa màn hình trên lớp phủ như hộp thoại xóa (SRC-31#L16); form tạo alias cũng hiện dạng popup giữa màn hình trên lớp phủ, tạo xong thì popup đóng (SRC-34#L17); popup tạo alias chỉ đóng bằng nút "Hủy" hoặc khi tạo xong, bấm ra lớp phủ hay nhấn Esc không đóng (SRC-35#L17); tạo lỗi thì popup vẫn mở, hiện dòng lỗi màu #b91c1c bên trong và giữ nội dung đã nhập (SRC-35#L18); tạo xong thì danh sách tải lại ở đúng trang và bộ lọc đang xem, không có thông báo thêm (SRC-35#L19); trong lúc chờ API nút "Tạo alias" bị khóa và hiện "Đang tạo…", chữ đã có của nút (SRC-35#L20, R-07); mỗi lần mở, form trống kể cả trường mật khẩu (SRC-35#L21); ở bề rộng 375 popup không vượt khung nhìn và nút "Tạo alias", "Hủy" bấm được (SRC-78#L19); nút gửi của form là nút chính (nền #3f4040, chữ #ffffff); hộp thoại xóa nằm giữa màn hình trên lớp phủ, nêu địa chỉ cần xóa, nút "Xác nhận xóa" màu #b91c1c và nút "Hủy"; ở bề rộng 375 hộp thoại không vượt khung nhìn | SRC-78#L34, SRC-78#L40, SRC-78#L43, SRC-78#L19, SRC-34#L17, SRC-35#L17, SRC-35#L18, SRC-35#L19, SRC-35#L20, SRC-35#L21, SRC-35#L25, SRC-61#L26 |
| R-05 | Trang Nhật ký audit có bộ lọc ba trường và bốn trạng thái như R-02: skeleton, "Không có bản ghi nào.", banner lỗi "Không tải được nhật ký audit. Hãy thử lại." có nút "Thử lại", bảng; từ bản ghi thứ 50 trở đi có nút "Xem thêm" ở cuối; ở 375 mỗi bản ghi là một thẻ | SRC-78#L59, SRC-78#L60, SRC-78#L61, SRC-78#L19 |
| R-06 | Mỗi trang quản trị dùng được ở bề rộng 375 và 1280 mà không phải cuộn ngang trang | SRC-78#L19 |
| R-07 | Chữ nút, nhãn và thông báo của các màn hình quản trị đã có trước bản 1.0.0 (trang chủ, Tài khoản, Nhật ký audit) giữ nguyên như hiện có; chỉ cách trình bày đổi; ngoại lệ: nút "Chi tiết" bị bỏ và nút "Đặt lại mật khẩu" được thêm theo R-03 (SRC-36#L17). Chữ của trang Hub là chữ mới, theo ASM-03; chữ của popup đặt lại mật khẩu là chữ mới, theo ASM-08 | SRC-30#L16, SRC-36#L17 |
| R-08 | Danh sách tài khoản mỗi trang 50 tài khoản, có nút "Trang trước" và "Trang sau" cùng dòng "Trang N (T tài khoản)" ở cuối bảng; "Trang trước" khóa ở trang 1 và "Trang sau" khóa ở trang cuối | SRC-78#L29, SRC-30#L16 |
| R-09 | Danh sách hub hiện đúng một trong bốn trạng thái như R-02: skeleton năm dòng khi đang tải; câu "Chưa có hub nào." không có nút khi rỗng; banner lỗi "Không tải được danh sách hub." có nút "Thử lại" khi lỗi; bảng khi có hub. Mọi hub đều có trong danh sách, kể cả hub đã tắt (hành vi theo SPEC-2/R-13), xếp theo thứ tự thêm (hub thêm trước đứng trước), không phân trang. Ở bề rộng 1280 bảng có ba cột (Địa chỉ, Trạng thái, Tải); cột Tải ghi "tải/sức chứa" với tải là số địa chỉ Google đang chuyển về hub (ví dụ 10/30); ở bề rộng 375 mỗi hub là một thẻ xếp dọc có đủ ba trường. Trạng thái hiện bằng huy hiệu chữ: "Đang bật" màu #b8380f, "Đã tắt" màu #5c5d5d. Mọi hàng không có nút | SRC-33#L24, SRC-33#L25, SRC-78#L59, SRC-78#L60, SRC-78#L61, SRC-78#L19, SRC-78#L40, SRC-78#L43, SRC-78#L38, SRC-61#L26 |
| R-10 | Trang Hub có form thêm hub một ô "Địa chỉ hub" và nút chính "Thêm hub" (nền #3f4040, chữ #ffffff); form hiện ở trạng thái có hub, rỗng và lỗi, không hiện khi đang tải. Nút "Thêm hub" bị khóa khi ô trống hoặc chỉ có dấu cách, và khi đang gửi. Địa chỉ gửi đi đã bỏ dấu cách đầu và cuối; form không kiểm định dạng email, danh sách hiện địa chỉ theo giá trị API trả. API trả thành công thì ô được xóa và danh sách quay về skeleton rồi hiện lại, hub mới đứng cuối với huy hiệu "Đang bật". Bị từ chối thì không hub nào được thêm, danh sách và nội dung ô giữ nguyên, và banner lỗi màu #b91c1c hiện ngay dưới form, trên danh sách; banner biến mất khi admin gõ vào ô, gửi lại hoặc thêm thành công, và có thể cùng lúc với banner lỗi tải danh sách. Chữ của banner theo lỗi: app chưa mạo danh được hộp thư thì nguyên văn lời giải thích mà API trả (xuống dòng mọi chuỗi dài, không làm trang cuộn ngang); thiếu lời giải thích thì "Không thêm được hub. Hãy kiểm tra địa chỉ rồi thử lại."; địa chỉ đã là hub thì "Địa chỉ này đã là hub."; là quản trị viên directory thì "Địa chỉ này là quản trị viên directory, không thể làm hub."; không phải người dùng Workspace có licence thì "Địa chỉ này không phải người dùng Workspace có licence."; lỗi máy chủ (mã 500 trở lên) hoặc lỗi mạng thì "Không thêm được hub. Hãy thử lại."; mọi lỗi 4xx khác thì "Không thêm được hub. Hãy kiểm tra địa chỉ rồi thử lại." Thứ tự xét: các mã lỗi đã nêu trước, rồi lỗi máy chủ hoặc mạng, rồi mọi lỗi 4xx khác; lỗi 401 kết thúc phiên theo SPEC-1 và không hiện banner thêm hub | SRC-33#L24, SRC-33#L25, SRC-78#L40, SRC-78#L43, SRC-78#L61, SRC-61#L26 |
| R-11 | "Đặt lại mật khẩu" mở popup giữa màn hình trên lớp phủ như hộp thoại xóa, nêu địa chỉ tài khoản, có một ô "Mật khẩu tạm" do admin nhập, ô che ký tự như ô Mật khẩu của form tạo alias (ASM-08), mỗi lần mở popup ô trống và không có dòng lỗi, ô rỗng hoàn toàn thì nút chính bị khóa (ASM-08), mật khẩu được gửi nguyên văn, không cắt dấu cách (SPEC-1/R-04), nút chính "Đặt lại mật khẩu" (nền #3f4040, chữ #ffffff) và nút "Hủy" (SRC-37#L18); đặt lại xong (theo SPEC-1/R-14) thì popup thay nội dung bằng dòng "Đã đặt mật khẩu tạm cho <địa chỉ>. Người dùng phải đổi mật khẩu ở lần đăng nhập sau." và nút "Đóng" (SRC-37#L19); lỗi thì popup vẫn mở, hiện dòng lỗi màu #b91c1c bên trong và ô giữ nội dung, mật khẩu không đạt chính sách (SPEC-1/R-04) thì mỗi luật vi phạm một dòng như form tạo alias; lỗi khác (tài khoản không còn, bị từ chối, lỗi mạng hay máy chủ) hiện một dòng "Không đặt lại được mật khẩu. Hãy thử lại." theo ASM-08; phiên hết hạn thì về trang đăng nhập như các thao tác quản trị khác; đặt lại xong danh sách không tải lại (ASM-08); trong lúc chờ API nút chính bị khóa và hiện "Đang đặt lại…"; popup chỉ đóng bằng "Hủy" hoặc "Đóng", bấm lớp phủ hay nhấn Esc không đóng (SRC-37#L20); ở bề rộng 375 popup không vượt khung nhìn (SRC-78#L19) | SRC-37#L18, SRC-37#L19, SRC-30#L16, SRC-37#L20, SRC-37#L25, SRC-78#L19, SRC-78#L40, SRC-61#L26 |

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

## 6. Permissions

| Code | Action | BRIEF-1/A-01 Alias user | BRIEF-1/A-02 Admin |
| --- | --- | --- | --- |
| P-01 | Thấy các trang quản trị | N | Y |
| P-02 | Thấy danh sách hub và thêm hub trên trang Hub (hành vi theo SPEC-2/R-13 và SPEC-2/P-05) | N | Y |
| P-03 | Đặt lại mật khẩu (mật khẩu tạm) cho tài khoản khác trên trang Tài khoản (hành vi theo SPEC-1/R-14 và SPEC-1/P-04) | N | Y |

## 7. Flows

### F-01 Xem danh sách tài khoản

1. Admin mở /admin và thấy tiêu đề, ba thẻ điều hướng (R-01).
2. Admin bấm "Tài khoản"; danh sách hiện skeleton (S-01, R-02).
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

1. Admin bấm "Nhật ký audit"; danh sách hiện skeleton (S-05, R-05).
2. Có bản ghi thì hiện bảng hoặc thẻ (X-08); không có thì hiện "Không có bản ghi nào." (X-09).
3. Tải lỗi thì hiện banner lỗi, bấm Thử lại (X-10, X-11); lọc thì quay về bước 1 (X-12, X-13, X-14).

### F-04 Xem và thêm hub

1. Admin bấm "Hub"; danh sách hiện skeleton (S-09, R-09).
2. Có hub thì hiện bảng hoặc thẻ (X-15); không có thì hiện "Chưa có hub nào." (X-16); tải lỗi thì hiện banner, bấm Thử lại (X-17, X-18).
3. Admin nhập địa chỉ hub và bấm "Thêm hub"; API trả thành công thì danh sách quay về skeleton rồi hiện lại có hub mới (X-19, X-20, X-21, R-10); bị từ chối thì hiện banner dưới form và danh sách không đổi (R-10).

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
| AC-23 | Phiên alias | Mở /admin | Bị từ chối: trang chuyển về /inbox; không có điều hướng quản trị | P-01 |
| AC-24 | Danh sách tài khoản đang ở trạng thái rỗng (S-03), rồi ở trạng thái lỗi (S-04) | Nhập "lan" và bấm "Lọc" | Mỗi lần đều hiện 5 dòng skeleton rồi kết quả mới; banner lỗi của lần trước biến mất | R-02, X-06, X-07 |
| AC-25 | Nhật ký audit đang có 14 bản ghi, rồi rỗng, rồi lỗi | Nhập tài khoản "lan0@example.test" và bấm "Lọc" | Mỗi lần đều hiện 5 dòng skeleton rồi kết quả mới | R-05, X-12, X-13, X-14 |
| AC-26 | API hub trả lời chậm, có 3 hub theo thứ tự thêm hub-1, hub-2, hub-3 | Mở /admin/hubs | Hiện đúng 5 dòng skeleton và chưa có form thêm hub, rồi 3 hub theo thứ tự hub-1, hub-2, hub-3 và form thêm hub; skeleton biến mất | R-09, R-10, X-15, F-04 |
| AC-27 | 0 hub | Mở /admin/hubs | Hiện "Chưa có hub nào." và không có bảng, không có nút "Thử lại"; form thêm hub vẫn có | R-09, R-10, X-16 |
| AC-28 | API hub trả lỗi ở lần tải đầu, rồi hồi phục với 3 hub | Mở /admin/hubs rồi bấm "Thử lại" | Trước: banner "Không tải được danh sách hub." có nút "Thử lại", có form thêm hub, không có bảng; sau: 5 dòng skeleton rồi 3 hub, banner biến mất | R-09, X-17, X-18 |
| AC-29 | hub-1 bật có tải Google 10 và sức chứa 30; hub-2 tắt có tải Google 0 và sức chứa 30; màn hình rộng 1280 | Mở /admin/hubs | Bảng ba cột (Địa chỉ, Trạng thái, Tải); hàng 1 là hub-1 ghi "Đang bật" màu #b8380f và "10/30"; hàng 2 là hub-2 ghi "Đã tắt" màu #5c5d5d và "0/30"; hàng nào cũng không có nút | R-09 |
| AC-30 | Một hub có địa chỉ 80 ký tự không có dấu cách | Mở /admin/hubs ở bề rộng 1280 rồi ở bề rộng 375 | Cả hai bề rộng trang không cuộn ngang; ở 1280 địa chỉ không đè lên cột Trạng thái và Tải; ở 375 mỗi hub là một thẻ có đủ ba trường | R-09, R-06 |
| AC-31 | Danh sách có 3 hub; API thêm hub chấp nhận hub6 và tải lại chậm | Nhập " hub6@example.test " (có dấu cách hai đầu) và bấm "Thêm hub" | Lời gọi thêm hub mang địa chỉ "hub6@example.test"; hiện 5 dòng skeleton và form thêm hub biến mất; rồi bảng có 4 hub, hàng cuối là hub6 ghi "Đang bật" và "0/30", ô địa chỉ trống; nút "Thêm hub" nền #3f4040 chữ #ffffff | R-10, X-19, F-04 |
| AC-32 | 0 hub; API thêm hub chấp nhận hub6 | Nhập địa chỉ hub6 và bấm "Thêm hub" | Hiện skeleton rồi bảng có đúng 1 hub là hub6 ghi "Đang bật"; "Chưa có hub nào." biến mất | R-10, X-20 |
| AC-33 | Danh sách đang ở trạng thái lỗi; API đã hồi phục và chấp nhận hub6 | Nhập địa chỉ hub6 và bấm "Thêm hub" | Hiện skeleton rồi bảng có hub6; banner "Không tải được danh sách hub." biến mất | R-10, X-21 |
| AC-34 | API thêm hub trả mã HUB_IMPERSONATION_FAILED kèm lời giải thích dài "Các scope sau chưa được ủy quyền cho delegation: https://www.googleapis.com/auth/gmail.modify,https://www.googleapis.com/auth/gmail.settings.sharing,https://www.googleapis.com/auth/calendar. Hãy ủy quyền rồi chạy lại health check."; màn hình rộng 375 | Nhập hub7 và bấm "Thêm hub" | Banner màu #b91c1c ngay dưới form hiện đúng nguyên văn lời giải thích; trang không cuộn ngang; danh sách không có hub7; ô địa chỉ vẫn là hub7 | R-10, R-06 |
| AC-35 | API thêm hub trả lần lượt HUB_ALREADY_EXISTS, HUB_IS_DIRECTORY_ADMIN, HUB_NOT_LICENSED_USER | Bấm "Thêm hub" ba lần | Banner lần lượt "Địa chỉ này đã là hub.", "Địa chỉ này là quản trị viên directory, không thể làm hub.", "Địa chỉ này không phải người dùng Workspace có licence."; mỗi lần danh sách không đổi | R-10 |
| AC-36 | API thêm hub trả lần lượt HUB_IMPERSONATION_FAILED không kèm lời giải thích, mã 400 INVALID_HUB_INPUT, mã 500, và mất kết nối | Bấm "Thêm hub" bốn lần | Hai lần đầu banner "Không thêm được hub. Hãy kiểm tra địa chỉ rồi thử lại."; hai lần sau banner "Không thêm được hub. Hãy thử lại."; danh sách không đổi | R-10 |
| AC-37 | Banner lỗi thêm hub đang hiện | Gõ một ký tự vào ô địa chỉ | Banner biến mất; danh sách không đổi | R-10 |
| AC-38 | Ô địa chỉ hub trống | Mở /admin/hubs, rồi nhập "   " (ba dấu cách) | Nút "Thêm hub" khóa ở cả hai lúc; 0 lời gọi thêm hub | R-10 |
| AC-39 | API thêm hub trả lời chậm | Nhập hub6 và bấm "Thêm hub" hai lần | Nút khóa cho tới khi API trả lời; chỉ có 1 lời gọi thêm hub | R-10 |
| AC-40 | Admin, màn hình rộng 1280 rồi 375 | Mở /admin/hubs | Điều hướng quản trị theo thứ tự "Tài khoản", "Hub", "Nhật ký audit" nằm trong khung nhìn ở cả hai bề rộng; "Hub" là trang hiện tại, "Tài khoản" không phải | R-01, R-06 |
| AC-41 | Phiên alias | Mở /admin/hubs | Bị từ chối: trang chuyển về /inbox; không có điều hướng quản trị và 0 lời gọi API hub | P-01, P-02 |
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

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Bề rộng | bề rộng màn hình phải chụp và kiểm | 375 và 1280 pixel | SRC-78#L19 |
| N-02 | Tương phản | tỷ lệ tương phản chữ và nền | không thấp hơn 4.5:1 | SRC-78#L20 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |
| ASM-01 | Giao diện không đổi API, quyền hay chữ thông báo đã duyệt của SPEC-1 và SPEC-2 | review diff của các task: chỉ đổi tệp giao diện và test |
| ASM-02 | Màn hình đổi mật khẩu tạm, đổi vai trò admin và lịch sử bảo mật chưa nằm trong SPEC này | owner xác nhận khi duyệt |
| ASM-03 | Chữ, thứ tự điều hướng (Tài khoản, Hub, Nhật ký audit), tên cột và bố cục của trang Hub (R-09, R-10, AC-26 tới AC-41) là đề xuất của Claude vì chưa có chữ nào được duyệt cho màn hình này; SPEC-2 nêu hành vi nhưng không nêu chữ; owner trả lời "theo đề xuất" ở SRC-33#L25 cho phạm vi và các lựa chọn hành vi liệt kê ở SRC-33#L24, không cho từng chữ | owner xác nhận khi duyệt |
| ASM-04 | Phạm vi trang Hub là danh sách và thêm hub (SRC-33#L24, SRC-33#L25): tắt, bật lại, sửa sức chứa, hub đang ngừng và hub không truy cập được chưa có điều khiển hay dấu riêng ("Đang bật" hiện cả cho hub đang ngừng), và "lịch sử" của hub (SPEC-2/AC-44) chưa có chỗ xem riêng trên trang này | owner xác nhận khi duyệt |
| ASM-05 | Cột Tải dùng tải đọc từ Google (SPEC-2/R-12); khi API đọc tải của một hub lỗi thì cả danh sách hub ở trạng thái lỗi, vì API hiện trả danh sách hub trong một lần gọi; hub đã tắt cũng bị đọc tải, nên một hub tắt có hộp thư bị xóa hay delegation bị gỡ làm trang Hub lỗi cho tới khi hub đó được sửa hoặc gỡ, và nút Thử lại không vượt qua; ô chọn hub khi tạo alias dùng tải Google cộng chỗ giữ (SPEC-2/R-11) nên có thể ra số khác cột Tải | owner xác nhận khi duyệt |
| ASM-06 | Thêm hub ghi một sự kiện audit mà trang Nhật ký audit hiện bằng nhãn "Sự kiện khác" ở MVP (SRC-33#L24); R-05 và R-07 không đổi; sự kiện được ghi cả khi thêm hub bị từ chối (SRC-33#L25) | owner xác nhận khi duyệt |
| ASM-07 | Hai admin thêm cùng một hub cùng lúc: người sau nhận "Địa chỉ này đã là hub." và danh sách của họ chỉ cập nhật khi tải lại trang hoặc khi thêm hub khác thành công. Sau lỗi mạng hoặc lỗi máy chủ giao diện không biết hub đã được thêm hay chưa: banner "Hãy thử lại" có thể được theo sau bởi "Địa chỉ này đã là hub." khi thử lại, và danh sách chỉ có hub đó sau khi tải lại trang | owner xác nhận khi duyệt |
| ASM-08 | Chữ "Đang đặt lại…", "Không đặt lại được mật khẩu. Hãy thử lại." và cách nêu từng luật mật khẩu trong popup đặt lại mật khẩu là đề xuất của Claude theo khuôn của form tạo alias (SRC-37#L20 chỉ nói "chữ đang gửi"); popup nêu địa chỉ theo khuôn hộp thoại xóa (R-04), không có trong SRC-37#L18; ô rỗng hoàn toàn thì khóa nút (ô chỉ có dấu cách vẫn gửi, vì SPEC-1/R-04 cho dùng dấu cách); ô che ký tự như ô Mật khẩu của form tạo alias; đặt lại xong danh sách không tải lại vì SPEC-1/R-14 không đổi trạng thái tài khoản; địa chỉ ở R-03 là nút (Enter và Space) thay vì liên kết | owner xác nhận khi duyệt |

## 11. Out of scope

- Hộp thoại AdminRoleDialog, màn hình đăng nhập, đổi mật khẩu và lịch sử bảo mật: làm ở vòng sau (SRC-30#L16). Popup đặt lại mật khẩu (TemporaryPasswordDialog) nằm trong SPEC này từ 2.0.0 (SRC-36#L17).
- Tắt hub, bật lại hub, sửa sức chứa hub, chuyển hub, retire hub, đối soát hub, nhập hộp thư và thông báo toàn hệ thống: hoãn (SRC-33#L24, SRC-33#L25). Danh sách hub và thêm hub nằm trong SPEC này (SRC-33#L18, SRC-33#L25).
- Chế độ tối (SRC-26#L18).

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
| 2.2.0 | 2026-11-07 | HoaNguyen | Approved revision of 2.1.0 (minor): đổi trích dẫn SRC-62 sang SRC-78 (SRC-62 superseded); màu accent #c93f1a thành #b8380f theo SRC-78#L40; review skipped: chỉ đổi trích dẫn SRC-62 sang SRC-78; màu accent theo SRC-78#L40 |
