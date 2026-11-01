---
id: SPEC-6
title: Giao diện quản trị
version: 0.1.1
status: approved
owner: HoaNguyen
flow: feature
depth: full
risk: normal
review:
parent: []
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-01
approved_hash: sha256:9433b51a64ac6c0c686c9d2f
---

# SPEC-6: Giao diện quản trị

<!-- Skyline SPEC (feature flow, full). Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). -->

## 1. Scope

Owner yêu cầu xem và làm giao diện phần admin (SRC-30#L16), theo design system hướng A đã duyệt (SRC-25#L15). SPEC này nói giao diện của trang chủ admin, trang Tài khoản (danh sách, lọc, phân trang, tạo alias, chi tiết, xóa, tắt hoặc bật login) và trang Nhật ký audit. Hành vi của các màn hình giữ theo SPEC-1 và SPEC-2; SPEC này không đổi API, quyền hay chữ thông báo đã có.

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | Trang quản trị | Một trong ba trang của admin: trang chủ /admin, Tài khoản /admin/accounts, Nhật ký audit /admin/audit | SRC-30#L16 |
| T-02 | Điều hướng quản trị | Thanh hai liên kết "Tài khoản" và "Nhật ký audit" trên mọi trang quản trị | SRC-30#L16 |
| T-03 | Huy hiệu trạng thái | Chữ trạng thái của tài khoản đặt trong khung nhỏ, tô màu theo token | SRC-25#L34, SRC-25#L37, SRC-25#L38 |
| T-04 | Hộp thoại | Lớp phủ giữa màn hình dùng cho hộp thoại xóa và hộp thoại chi tiết tài khoản | SRC-30#L16, SRC-31#L16 |
| T-05 | Skeleton, banner lỗi | Năm dòng giả khi tải; dải lỗi có nút Thử lại, như ở giao diện mail | SRC-25#L48, SRC-25#L50 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | Tài khoản.địa chỉ | text | yes | dài thì xuống dòng hoặc bị cắt, không làm trang cuộn ngang (R-06) | SRC-25#L51, SRC-25#L19 |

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

Các ô còn lại của lưới bị từ chối vì màn hình không có điều khiển đó: trạng thái đang tải không có Thử lại hay lọc; trạng thái rỗng và lỗi không có phân trang; trạng thái có dữ liệu và rỗng không có Thử lại.

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Mọi trang quản trị có thanh phiên ở đầu, tiêu đề trang và điều hướng quản trị với hai liên kết "Tài khoản" và "Nhật ký audit"; liên kết của trang đang mở được đánh dấu là trang hiện tại; trang chủ /admin hiện hai liên kết dạng thẻ lớn | SRC-30#L16, SRC-25#L34 |
| R-02 | Danh sách tài khoản hiện đúng một trong bốn trạng thái: skeleton năm dòng khi đang tải; câu "Không có tài khoản nào." không có nút khi rỗng; banner lỗi "Không tải được danh sách tài khoản. Hãy thử lại." có nút "Thử lại" khi lỗi; bảng khi có tài khoản | SRC-25#L48, SRC-25#L49, SRC-25#L50 |
| R-03 | Ở bề rộng 1280 danh sách tài khoản là bảng sáu cột (Địa chỉ, Tên hiển thị, Hub, Vai trò, Trạng thái, Thao tác); ở bề rộng 375 mỗi tài khoản là một thẻ xếp dọc có đủ các trường và nút Chi tiết, Tắt hoặc Bật login, Xóa; trạng thái hiện bằng huy hiệu chữ: "Đang bật" màu #2563eb, "Đang chờ dọn" màu #dc2626, các trạng thái còn lại màu #475569 | SRC-25#L19, SRC-25#L37, SRC-25#L38, SRC-25#L36 |
| R-04 | Form tạo alias, hộp thoại chi tiết tài khoản và hộp thoại xóa dùng token hướng A và Button chung; chi tiết tài khoản hiện dạng popup giữa màn hình trên lớp phủ như hộp thoại xóa (SRC-31#L16); nút gửi của form là nút chính (nền #2563eb, chữ #ffffff); hộp thoại xóa nằm giữa màn hình trên lớp phủ, nêu địa chỉ cần xóa, nút "Xác nhận xóa" màu #dc2626 và nút "Hủy"; ở bề rộng 375 hộp thoại không vượt khung nhìn | SRC-25#L34, SRC-25#L37, SRC-25#L38, SRC-25#L19 |
| R-05 | Trang Nhật ký audit có bộ lọc ba trường và bốn trạng thái như R-02: skeleton, "Không có bản ghi nào.", banner lỗi "Không tải được nhật ký audit. Hãy thử lại." có nút "Thử lại", bảng; từ bản ghi thứ 50 trở đi có nút "Xem thêm" ở cuối; ở 375 mỗi bản ghi là một thẻ | SRC-25#L48, SRC-25#L49, SRC-25#L50, SRC-25#L19 |
| R-06 | Mỗi trang quản trị dùng được ở bề rộng 375 và 1280 mà không phải cuộn ngang trang | SRC-25#L19 |
| R-07 | Chữ nút, nhãn và thông báo của các màn hình quản trị giữ nguyên như hiện có; chỉ cách trình bày đổi | SRC-30#L16 |
| R-08 | Danh sách tài khoản mỗi trang 50 tài khoản, có nút "Trang trước" và "Trang sau" cùng dòng "Trang N (T tài khoản)" ở cuối bảng; "Trang trước" khóa ở trang 1 và "Trang sau" khóa ở trang cuối | SRC-25#L29, SRC-30#L16 |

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

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |
| AC-01 | Admin, màn hình rộng 1280 | Mở /admin | Có thanh phiên, tiêu đề "Quản trị" và hai thẻ lớn "Tài khoản" và "Nhật ký audit" | R-01, P-01, F-01 |
| AC-02 | Admin, màn hình rộng 375 | Mở /admin | Hai thẻ xếp dọc, mỗi thẻ rộng bằng vùng nội dung; trang không cuộn ngang | R-01, R-06 |
| AC-03 | Admin | Mở /admin/accounts | Điều hướng quản trị có "Tài khoản" đang là trang hiện tại và "Nhật ký audit" | R-01 |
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

## 11. Out of scope

- Các hộp thoại AdminRoleDialog và TemporaryPasswordDialog, màn hình đăng nhập, đổi mật khẩu và lịch sử bảo mật: làm ở vòng sau (SRC-30#L16).
- Hub, chuyển hub, nhập hộp thư và thông báo toàn hệ thống: thuộc phần nâng cao đã hoãn (SRC-30#L16).
- Chế độ tối (SRC-26#L18).

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-11-01 | Claude | Bản nháp full từ SRC-30 và SRC-25 |
| 0.1.0 | 2026-11-01 | HoaNguyen | Approved |
| 0.1.1 | 2026-11-01 | Claude | Chi tiết tài khoản dạng popup (T-04, R-04, AC-16) theo SRC-31 |
| 0.1.1 | 2026-11-01 | HoaNguyen | Approved revision of 0.1.0 (patch): chi tiết tài khoản hiện dạng popup theo yêu cầu của owner |
