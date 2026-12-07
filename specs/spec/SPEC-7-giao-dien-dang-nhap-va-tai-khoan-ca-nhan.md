---
id: SPEC-7
title: Giao diện đăng nhập và tài khoản cá nhân
version: 1.2.0
status: approved
owner: HoaNguyen
flow: feature
depth: full
risk: high
review:
parent: []
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-07
approved_hash: sha256:7b1f0f9147d7c9a527bc6920
---

# SPEC-7: Giao diện đăng nhập và tài khoản cá nhân

<!-- Skyline SPEC (feature flow, full). Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). -->

## 1. Scope

Owner yêu cầu làm tiếp phần giao diện còn lại của MVP (SRC-32#L16), theo design system 1.5 hướng B "Thân thiện" (SRC-158#L15, SRC-157#L18). SPEC này nói giao diện của bốn màn hình dùng chung cho alias và admin: đăng nhập, đổi mật khẩu, lịch sử bảo mật và khối thông báo đặt lại mật khẩu. Hành vi giữ theo SPEC-1; SPEC này không đổi API, quyền hay chữ thông báo đã có.

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | Thẻ biểu mẫu | Khối có viền, bóng nhẹ và bo góc 16px chứa tiêu đề và biểu mẫu của trang đăng nhập hoặc đổi mật khẩu | SRC-158#L34, SRC-158#L56, SRC-158#L60 |
| T-02 | Danh sách yêu cầu mật khẩu | Danh sách bảy yêu cầu của mật khẩu mới, mỗi dòng có dấu ✓ khi đạt và ✗ khi chưa đạt | SRC-32#L16 |
| T-03 | Thông báo đặt lại mật khẩu | Khối dưới thanh trên (shell, thanh phiên) liệt kê các lần admin đặt lại mật khẩu trong 30 ngày, không có nút đóng | SRC-32#L16, SRC-158#L64 |
| T-04 | Skeleton, banner lỗi | Năm dòng giả khi tải; dải lỗi có nút Thử lại, như ở các màn hình khác | SRC-158#L67, SRC-158#L69 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | Dòng lịch sử bảo mật.người thực hiện | text | yes | dài thì xuống dòng, không làm trang cuộn ngang (R-06) | SRC-158#L70, SRC-158#L19 |

## 4. States

| Code | Machine | State | Kind |
| --- | --- | --- | --- |
| S-01 | Lịch sử bảo mật | đang tải | initial |
| S-02 | Lịch sử bảo mật | có bản ghi | terminal |
| S-03 | Lịch sử bảo mật | rỗng | terminal |
| S-04 | Lịch sử bảo mật | lỗi | normal |

| Code | From | Event | Guard | To | Rules |
| --- | --- | --- | --- | --- | --- |
| X-01 | S-01 | tải xong | entries > 0 | S-02 | R-04 |
| X-02 | S-01 | tải xong | entries = 0 | S-03 | R-04 |
| X-03 | S-01 | tải lỗi | | S-04 | R-04 |
| X-04 | S-04 | bấm Thử lại | | S-01 | R-04 |

Các ô còn lại của lưới bị từ chối vì màn hình không có điều khiển đó: trạng thái đang tải và rỗng không có Thử lại; trạng thái có bản ghi và rỗng không có nút Xem thêm trừ khi đủ 50 bản ghi (R-04); không có bộ lọc nên không có chuyển trạng thái lọc.

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Trang đăng nhập nằm giữa trang trong một thẻ biểu mẫu rộng tối đa 400px, bo góc 16px có viền và bóng nhẹ, không có thanh trên của shell (thanh phiên), gồm tiêu đề "Đăng nhập", hai ô (địa chỉ, mật khẩu) bo góc 10px cao 42px, nút chính "Đăng nhập" dạng pill (bo 999px) cao 38px rộng bằng thẻ và dòng "Quên mật khẩu? Liên hệ admin" | SRC-32#L16, SRC-158#L34, SRC-158#L55, SRC-158#L56, SRC-158#L57, SRC-158#L60, SRC-158#L63, SRC-158#L64 |
| R-02 | Lỗi đăng nhập hiện bằng banner lỗi (nền #f9ebe8, chữ #8f2a1f, viền #b4483b) dưới các ô; câu "Mật khẩu đã được cập nhật. Hãy đăng nhập lại bằng mật khẩu mới." hiện bằng khối thông báo màu #a84627; khi đang gửi nút "Đăng nhập" bị khóa và hiện "Đang đăng nhập…" | SRC-158#L40, SRC-158#L44, SRC-32#L16, SRC-61#L26 |
| R-03 | Trang đổi mật khẩu là thẻ biểu mẫu có ba ô (Mật khẩu hiện tại, Mật khẩu mới, Nhập lại mật khẩu mới), danh sách yêu cầu mật khẩu và nút chính "Đổi mật khẩu"; yêu cầu đạt có dấu ✓ màu #a84627, chưa đạt có dấu ✗ màu #b4483b; lỗi hiện bằng banner lỗi và ô có lỗi theo trường có viền #b4483b; thẻ bo góc 16px, ô nhập bo góc 10px cao 42px, nút chính dạng pill cao 38px | SRC-158#L40, SRC-158#L44, SRC-158#L56, SRC-158#L57, SRC-158#L63, SRC-32#L16, SRC-61#L26 |
| R-04 | Trang Lịch sử bảo mật hiện đúng một trong bốn trạng thái: skeleton năm dòng khi đang tải; "Chưa có hoạt động nào." khi rỗng; banner lỗi "Không tải được lịch sử bảo mật. Hãy thử lại." có nút "Thử lại" khi lỗi; bảng bốn cột (Loại, Người thực hiện, Thời điểm, Địa chỉ nguồn) khi có bản ghi, ở 375 mỗi bản ghi là một thẻ; hàng bảng cao 56px ở 1280; từ bản ghi thứ 50 trở đi có nút "Xem thêm" ở cuối | SRC-158#L67, SRC-158#L68, SRC-158#L69, SRC-158#L19, SRC-158#L57 |
| R-05 | Khối thông báo đặt lại mật khẩu nằm ngay dưới thanh trên (shell, thanh phiên) ở bề rộng từ 768; dưới 768 hàng chọn view hay thanh thao tác của khung đọc đứng ngay dưới thanh trên (SPEC-5/R-22, SPEC-5/R-15), do đó khối thông báo nằm ngay dưới hàng chọn view khi hàng chọn view hiện, và ngay dưới thanh thao tác khi đang đọc thư (SRC-153#L18); mỗi lần đặt lại là một dòng trong khối nền #f6efe7 viền #eadfd3, không có nút đóng; phiên chỉ mang các lần đặt lại alias chưa được báo theo SPEC-1/R-15 (mỗi lần đặt lại báo 1 lần), phiên không có thông báo nào thì không có khối | SRC-158#L36, SRC-158#L47, SRC-158#L64, SRC-32#L16, SRC-59#L26, SRC-61#L26, SRC-153#L18 |
| R-06 | Mỗi trang trong SPEC này dùng được ở bề rộng 375 và 1280 mà không phải cuộn ngang trang | SRC-158#L19 |
| R-07 | Chữ nút, nhãn và thông báo của các màn hình này giữ nguyên như hiện có; chỉ cách trình bày đổi | SRC-32#L16 |
| R-08 | Ở chế độ Tối bốn màn hình này dùng bộ màu "Chế độ tối" của SRC-158: nền trang #191614, thẻ #232019, viền #3b352d, chữ #f1ebe4, nút chính nền #b9795a chữ #1c120d, banner lỗi nền danger-soft #38221f chữ #e3aaa1, dấu ✗ màu danger #d9867b, dấu ✓ và khối thông báo thành công màu accent #dcb8a4 | SRC-158#L79, SRC-158#L81, SRC-158#L82, SRC-158#L84, SRC-158#L86, SRC-158#L87, SRC-158#L88, SRC-158#L92, SRC-157#L27 |

<!-- decision: R-04 -->
| C: Lần tải đã xong | C: Lần tải lỗi | C: Số bản ghi đã tải > 0 | A: Danh sách hiện |
| --- | --- | --- | --- |
| N | - | - | skeleton năm dòng |
| Y | Y | - | banner lỗi và nút Thử lại, không có bảng |
| Y | N | N | câu giải thích, không có nút |
| Y | N | Y | bảng bản ghi |

## 6. Permissions

| Code | Action | BRIEF-1/A-01 Alias user | BRIEF-1/A-02 Admin |
| --- | --- | --- | --- |
| P-01 | Thấy trang đổi mật khẩu và lịch sử bảo mật của chính mình | Y | Y |

## 7. Flows

### F-01 Đăng nhập

1. Người dùng mở trang và thấy thẻ đăng nhập (R-01).
2. Nhập sai thì hiện banner lỗi, ô mật khẩu được xóa (R-02).
3. Nhập đúng thì vào khu của vai trò mình.

### F-02 Đổi mật khẩu

1. Người dùng mở trang đổi mật khẩu và gõ mật khẩu mới; danh sách yêu cầu đổi dấu theo từng ký tự (R-03).
2. Nhập lại không khớp hoặc máy chủ từ chối thì hiện banner lỗi (R-03).
3. Đổi xong thì về trang đăng nhập với khối thông báo thành công (R-02).

### F-03 Xem lịch sử bảo mật

1. Người dùng mở menu tài khoản ở thanh trên (avatar, SRC-158#L64) và bấm "Lịch sử bảo mật" (SPEC-5/R-09); danh sách hiện skeleton (S-01, R-04).
2. Có bản ghi thì hiện bảng hoặc thẻ (X-01); không có thì hiện câu giải thích (X-02); lỗi thì hiện banner, bấm Thử lại (X-03, X-04).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |
| AC-01 | Chưa đăng nhập, màn hình rộng 1280, chế độ Sáng | Mở /login | Thẻ đăng nhập nằm giữa trang, rộng không quá 400px; có tiêu đề "Đăng nhập", ô "Địa chỉ email", ô "Mật khẩu", nút "Đăng nhập" nền #bd5230 chữ #ffffff dạng pill cao 38px rộng bằng thẻ và dòng "Quên mật khẩu? Liên hệ admin"; thẻ bo góc 16px có viền #eadfd3 và bóng nhẹ, ô bo góc 10px cao 42px; không có thanh trên của shell | R-01, F-01 |
| AC-02 | Chưa đăng nhập, màn hình rộng 375 | Mở /login | Thẻ rộng bằng vùng nội dung trừ hai lề 16px; trang không cuộn ngang; nút "Đăng nhập" rộng bằng thẻ | R-01, R-06 |
| AC-03 | Chế độ Sáng; API đăng nhập trả mã INVALID_CREDENTIALS | Nhập an@example.test và mật khẩu sai rồi bấm "Đăng nhập" | Banner "Địa chỉ hoặc mật khẩu không đúng." nền #f9ebe8 chữ #8f2a1f viền #b4483b dưới các ô; ô mật khẩu trống; ô địa chỉ vẫn là an@example.test | R-02, R-07, F-01 |
| AC-04 | API đăng nhập trả lời chậm | Bấm "Đăng nhập" | Nút hiện "Đang đăng nhập…" và bị khóa cho tới khi API trả lời | R-02 |
| AC-05 | Chế độ Sáng; vừa đổi mật khẩu thành công | Mở /login | Khối thông báo "Mật khẩu đã được cập nhật. Hãy đăng nhập lại bằng mật khẩu mới." viền và chữ màu #a84627 nằm trên các ô | R-02, F-02 |
| AC-06 | Đã đăng nhập, màn hình rộng 1280, chế độ Sáng | Mở /change-password | Thẻ có ba ô, danh sách bảy yêu cầu và nút "Đổi mật khẩu" nền #bd5230 dạng pill; thanh trên của shell ở đầu trang | R-03, P-01, F-02 |
| AC-07 | Trang đổi mật khẩu, chế độ Sáng | Gõ "Abcdef1" vào ô Mật khẩu mới | "Có ít nhất 8 ký tự" và "Có ký tự đặc biệt" có dấu ✗ màu #b4483b; năm yêu cầu còn lại có dấu ✓ màu #a84627 | R-03 |
| AC-08 | Trang đổi mật khẩu, chế độ Sáng | Gõ "Abcdef1!" vào ô Mật khẩu mới | Cả bảy yêu cầu có dấu ✓ màu #a84627 (biên: đúng 8 ký tự) | R-03 |
| AC-09 | Chế độ Sáng; mật khẩu mới "Abcdef1!" và ô nhập lại "Abcdef1?" | Bấm "Đổi mật khẩu" | Banner "Mật khẩu nhập lại không khớp với mật khẩu mới." nền #f9ebe8 chữ #8f2a1f viền #b4483b; ô nhập lại có viền #b4483b; 0 request được gửi | R-03, R-07 |
| AC-10 | API đổi mật khẩu trả PASSWORD_POLICY với hai yêu cầu vi phạm | Bấm "Đổi mật khẩu" | Banner "Mật khẩu mới chưa đạt các yêu cầu sau:" kèm đúng hai dòng yêu cầu | R-03, R-07 |
| AC-11 | Trang đổi mật khẩu, màn hình rộng 375 | Mở /change-password | Thẻ và ba ô rộng bằng vùng nội dung; trang không cuộn ngang | R-03, R-06 |
| AC-12 | API lịch sử trả lời chậm, có 3 bản ghi | Mở /security-history | Hiện đúng 5 dòng skeleton, rồi 3 bản ghi | R-04, X-01, F-03 |
| AC-13 | 0 bản ghi | Mở /security-history | Hiện "Chưa có hoạt động nào." không có bảng, không có nút | R-04, X-02 |
| AC-14 | API lịch sử trả lỗi, rồi hồi phục với 3 bản ghi | Mở /security-history rồi bấm "Thử lại" | Trước: banner "Không tải được lịch sử bảo mật. Hãy thử lại." có nút "Thử lại"; sau: skeleton rồi 3 bản ghi | R-04, X-03, X-04 |
| AC-15 | API trả đủ 50 bản ghi ở trang đầu | Mở /security-history rồi bấm "Xem thêm" | Có 50 dòng và "Xem thêm" ở cuối; sau khi bấm và API trả 2 bản ghi, có 52 dòng và nút biến mất | R-04 |
| AC-16 | 4 bản ghi, màn hình rộng 375 | Mở /security-history | Mỗi bản ghi là một thẻ có đủ bốn trường; trang không cuộn ngang | R-04, R-06 |
| AC-17 | Chế độ Sáng; phiên có 2 thông báo đặt lại mật khẩu, màn hình rộng 1280 rồi 375 | Mở /inbox | Ở 1280 khối thông báo nằm ngay dưới thanh trên (top bằng đáy thanh trên, sai lệch tối đa 1px); ở 375 khối thông báo nằm ngay dưới hàng chọn view (top bằng đáy hàng chọn view, sai lệch tối đa 1px) và thanh trên vẫn ở trên cùng; ở cả hai bề rộng nền #f6efe7, viền #eadfd3, đúng 2 dòng và không có nút đóng | R-05 |
| AC-19 | Phiên không có thông báo đặt lại mật khẩu (mọi lần đặt lại đã được báo 1 lần) | Mở /inbox | Không có khối thông báo dưới thanh trên | R-05 |
| AC-20 | Chế độ Sáng; phiên có 2 thông báo đặt lại mật khẩu, màn hình rộng 375, đang đọc một hội thoại | Mở /inbox rồi bấm một hội thoại | Hàng chọn view không hiện; thanh thao tác cao 56px nằm ngay dưới thanh trên; khối thông báo nằm ngay dưới thanh thao tác (top bằng đáy thanh thao tác, sai lệch tối đa 1px), nền #f6efe7, viền #eadfd3, đúng 2 dòng và không có nút đóng | R-05 |
| AC-18 | Chưa đăng nhập | Mở /change-password | Bị từ chối: trang chuyển về /login; không có form đổi mật khẩu | P-01 |
| AC-21 | Chế độ Tối, màn hình rộng 1280; API đăng nhập trả mã INVALID_CREDENTIALS; lần khác mật khẩu mới đang gõ ở /change-password | Mở /login, nhập sai rồi bấm "Đăng nhập"; lần khác gõ "Abcdef1" vào ô Mật khẩu mới | Nền trang #191614, thẻ nền #232019 viền #3b352d, nút "Đăng nhập" nền #b9795a chữ #1c120d; banner "Địa chỉ hoặc mật khẩu không đúng." nền #38221f chữ #e3aaa1; ở lần sau dấu ✗ màu #d9867b và dấu ✓ màu #dcb8a4 | R-08, R-02, R-03 |

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Bề rộng | bề rộng màn hình phải chụp và kiểm | 375 và 1280 pixel | SRC-158#L19 |
| N-02 | Tương phản | tỷ lệ tương phản chữ và nền | không thấp hơn 4.5:1 | SRC-158#L20 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |
| ASM-01 | Giao diện không đổi API, quyền hay chữ thông báo đã duyệt của SPEC-1 | review diff của các task: chỉ đổi tệp giao diện và test |
| ASM-02 | Bốn màn hình này là phần đầu tiên của "phần tiếp theo"; soạn thư, tìm kiếm và hai hộp thoại admin làm ở vòng sau | owner xác nhận khi duyệt |

## 11. Out of scope

- Soạn thư, tìm kiếm, tải tệp lên, và hai hộp thoại AdminRoleDialog, TemporaryPasswordDialog: làm ở vòng sau (SRC-32#L16).
- Màn hình bắt buộc đổi mật khẩu lần đầu dùng chính trang đổi mật khẩu của SPEC này, không có thiết kế riêng.

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-11-01 | Claude | Bản nháp full từ SRC-32 và SRC-25 |
| 0.1.0 | 2026-11-01 | HoaNguyen | Approved |
| 0.2.0 | 2026-11-05 | HoaNguyen | Approved revision of 0.1.0 (minor): trích SRC-62 thay SRC-25; đổi màu viền và nền nhạt theo SRC-62 (SRC-38); review skipped: SPEC-6 chỉ đổi trích dẫn SRC-25 sang SRC-62 |
| 0.2.1 | 2026-11-05 | Claude | Patch: F-03 bước 1 mở menu tài khoản rồi bấm Lịch sử bảo mật, theo SPEC-5 1.0.0 (SRC-54#L20) |
| 0.2.1 | 2026-11-05 | HoaNguyen | Approved revision of 0.2.0 (patch): F-03 theo menu tài khoản của SPEC-5 1.0.0 (SRC-54#L20) |
| 0.3.0 | 2026-11-06 | HoaNguyen | Approved revision of 0.2.1 (minor): R-05, AC-17 theo SPEC-1/R-15 mới: thông báo chỉ hiện 1 lần mỗi lần đặt lại (SRC-59) |
| 0.4.0 | 2026-11-06 | HoaNguyen | Approved revision of 0.3.0 (minor): màu theo logo InApps, Hướng B của SRC-62 (SRC-61#L26); review skipped: chỉ đổi mã màu và trích dẫn sang SRC-62 (SRC-61), hành vi không đổi |
| 0.5.0 | 2026-11-07 | HoaNguyen | Approved revision of 0.4.0 (minor): đổi trích dẫn SRC-62 sang SRC-78 (SRC-62 superseded); màu accent #b8380f thành #b8380f theo SRC-78#L40; review skipped: chỉ đổi trích dẫn SRC-62 sang SRC-78; màu accent theo SRC-78#L40 |
| 0.6.0 | 2026-12-01 | Claude | Design system 1.4 hướng A: đổi trích dẫn SRC-78 sang SRC-149; bo góc thẻ 8px, ô và nút 6px (R-01, R-03, T-01, AC-01); hàng bảng 44px (R-04); thanh phiên thành thanh trên của shell (T-03, R-05, F-03, AC-06, AC-17, AC-19); hành vi và chữ không đổi (SRC-149#L68) |
| 0.6.0 | 2026-12-01 | HoaNguyen | Approved revision of 0.5.0 (minor): Giao diện theo design system 1.4 hướng A (SRC-149, SRC-148) |
| 0.7.0 | 2026-12-01 | Claude | Ở bề rộng 375 khối thông báo đặt lại mật khẩu nằm ngay dưới hàng chọn view, hoặc ngay dưới thanh thao tác khi đọc thư, vì chúng đứng ngay dưới thanh trên (R-05, AC-17, AC-20 mới); bề rộng 1280 không đổi; owner chọn thứ tự này (SRC-153#L18), khớp SPEC-5/R-22 |
| 0.7.0 | 2026-12-01 | HoaNguyen | Approved revision of 0.6.0 (minor): Ở w375 khối thông báo đặt lại mật khẩu nằm dưới hàng chọn view hay thanh thao tác (SRC-153#L18); R-05 và AC-17 nêu rõ điều kiện bề rộng |
| 1.0.0 | 2026-12-07 | Claude | Design system 1.5 hướng B: đổi mọi trích dẫn design system 1.4 sang SRC-158, theo lựa chọn của owner (SRC-157#L18, SRC-158#L15); thẻ bo 16px có viền và bóng nhẹ, ô 10px cao 42px, nút chính pill cao 38px (R-01, R-03, T-01, AC-01); màu nút #bd5230, nhấn #a84627, lỗi #b4483b (R-02, R-03, AC-01, AC-03, AC-05, AC-06, AC-07, AC-08, AC-09); khối thông báo nền #f6efe7 viền #eadfd3 (R-05, AC-17, AC-20); hàng bảng 56px (R-04); hành vi, chữ, dữ liệu và quyền không đổi; PWA không thuộc change này (SRC-158#L15); sửa theo review: thanh thao tác w375 cao 56px (AC-20), AC đo màu ghi rõ chế độ Sáng (AC-01, AC-03, AC-05 đến AC-09, AC-17, AC-20), bỏ loại trừ chế độ tối khỏi Out of scope, thêm R-08 và AC-21 cho chế độ Tối theo SRC-158 |
| 1.0.0 | 2026-12-07 | HoaNguyen | Approved revision of 0.7.0 (major): design 1.5 hướng B: thay design system 1.4 bằng SRC-158 (SRC-157#L18); đổi giá trị giao diện; review skipped: SPEC-8/9, DSN-2/4 chỉ đổi theo design system 1.5, nội dung hành vi không đổi |
| 1.1.0 | 2026-12-07 | Claude | Minor: sửa cách ghi màu banner lỗi dùng chung: nền #f9ebe8, chữ #8f2a1f, viền #b4483b theo SPEC-5/R-02 và SRC-158#L45, thay cách ghi chữ #b4483b của 1.0.0 (R-02, AC-03); chỉ đổi cách ghi màu banner, không đổi hành vi; owner HoaNguyen duyệt |
| 1.1.0 | 2026-12-07 | HoaNguyen | Approved revision of 1.0.0 (minor): banner lỗi: chữ #8f2a1f nền #f9ebe8 viền #b4483b theo SPEC-5/R-02 và SRC-158#L45, thay cách ghi chữ #b4483b của 1.0.0; review skipped: chỉ sửa cách ghi màu banner lỗi cho khớp SPEC-5/R-02 và SRC-158, CSS đã đúng, hành vi không đổi |
| 1.2.0 | 2026-12-07 | HoaNguyen | Approved revision of 1.1.0 (minor): AC-09: banner không khớp mật khẩu nền #f9ebe8 chữ #8f2a1f viền #b4483b theo SPEC-7/R-02 và SRC-158#L45, cùng cách sửa với AC-03 ở 1.1.0; review skipped: chỉ sửa màu banner AC-09 cho khớp SPEC-7/R-02 và SRC-158#L45, CSS đã đúng |
