---
id: SPEC-12
title: PWA cài vào màn hình chính
version: 0.1.1
status: approved
owner: HoaNguyen
flow: feature
depth: full
risk: high
review: specs/review/SPEC-12-0.1.1.md
parent: [BRIEF-1@1.1.0]
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-09
approved_hash: sha256:025b295b0215cce3df4d85ab
---

# SPEC-12: PWA cài vào màn hình chính

<!-- Skyline SPEC (feature flow, full). Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). -->

## 1. Scope

Owner yêu cầu tách PWA thành một change riêng sau bản làm mới màu 1.5 (SRC-157#L35, SRC-157#L36) và chốt phạm vi bậc 1: cài web app vào màn hình chính bằng manifest, icon, theme-color và chế độ standalone, chưa có service worker nên không cache gì (SRC-162#L21); owner chọn SPEC mới thuộc domain nen-tang (SRC-162#L24). SPEC này nói manifest, ba icon cộng icon của iOS, các thẻ ở `index.html` và việc không đăng ký service worker; hành vi đăng nhập, mail, lịch và Drive giữ nguyên theo SPEC-1, SPEC-3, SPEC-5, SPEC-8 và SPEC-9. Risk high theo SRC-157#L36; lý do thêm của Claude: SPEC thêm một bề mặt tệp tĩnh công khai và mở đường cho service worker ở các bậc sau.

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | Manifest | Tệp JSON mô tả tên, màu, chế độ hiển thị và icon của web app cho trình duyệt khi cài vào màn hình chính | SRC-162#L21, SRC-162#L29 |
| T-02 | Chế độ standalone | Web app mở trong cửa sổ riêng không có thanh địa chỉ của trình duyệt, khi người dùng mở từ biểu tượng ở màn hình chính | SRC-162#L21, SRC-162#L29 |
| T-03 | Icon ứng dụng | Ảnh PNG vuông của logo InApps đặt trên nền #ffffff, không đảo màu, dùng làm biểu tượng ở màn hình chính | SRC-162#L27, SRC-158#L34 |
| T-04 | Icon maskable | Icon 512 mà toàn bộ logo nằm trong hình tròn đường kính 80% ở giữa, để hệ điều hành cắt bo tròn mà không mất logo (80% là vùng an toàn chuẩn của W3C; đề xuất: Claude, ASM-07) | SRC-162#L27 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | Manifest.name | text | yes | đúng "Mail Alias" | SRC-162#L29, SRC-162#L30 |
| DF-02 | Manifest.short_name | text | yes | đúng "Mail Alias" (đề xuất: Claude, ASM-07) | SRC-162#L29, SRC-162#L30 |
| DF-03 | Manifest.lang | text | yes | đúng "vi" | SRC-162#L29, SRC-162#L30 |
| DF-04 | Manifest.display | text | yes | đúng "standalone" | SRC-162#L29, SRC-162#L30 |
| DF-05 | Manifest.start_url | text | yes | đúng "/" | SRC-162#L29, SRC-162#L30 |
| DF-06 | Manifest.theme_color | color | yes | đúng #ffffff (nền surface bản Sáng) | SRC-162#L29, SRC-162#L30, SRC-158#L34 |
| DF-07 | Manifest.background_color | color | yes | đúng #fbf7f2 (nền page bản Sáng) | SRC-162#L29, SRC-162#L30, SRC-158#L35 |
| DF-08 | Manifest.icons | list | yes | đúng ba mục: 192×192 PNG purpose any, 512×512 PNG purpose any, 512×512 PNG purpose maskable | SRC-162#L26, SRC-162#L27 |

## 4. States

Không có máy trạng thái: manifest và icon là tệp tĩnh cố định, không đổi theo phiên hay dữ liệu (SRC-162#L21).

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Web app phục vụ manifest tại `/manifest.webmanifest` với các trường DF-01 tới DF-08, và `index.html` có `<link rel="manifest" href="/manifest.webmanifest">` (đường dẫn là lựa chọn của Claude, ASM-07) | SRC-162#L21, SRC-162#L29 |
| R-02 | Ba icon của DF-08 là tệp PNG tĩnh cùng nguồn gốc với app, dưới `/icons/` (`icon-192.png`, `icon-512.png`, `icon-512-maskable.png`; tên là lựa chọn của Claude, ASM-07); ảnh là logo InApps ở URL của SPEC-5/AC-44, đặt trên nền #ffffff, không đảo màu, và bản maskable theo T-04; owner xem ảnh trước khi vào repo (ASM-03) | SRC-162#L27, SRC-158#L95 |
| R-03 | `index.html` có `<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">` trỏ tới PNG 180×180 cùng ảnh với R-02, vì Safari trên iPhone dùng icon này cho biểu tượng ở màn hình chính (đề xuất: Claude, ASM-01) | SRC-162#L21, SRC-1#L247 |
| R-04 | Thẻ `<meta name="theme-color">` của trang có giá trị theo giao diện đang áp dụng (SPEC-5/R-18): #ffffff khi Sáng, #232019 khi Tối, kể cả khi lựa chọn trong app khác với hệ thống, và đổi ngay khi giao diện đang áp dụng đổi (kể cả máy đổi Sáng/Tối lúc app đang mở ở chế độ Theo hệ thống); vì manifest chỉ có một màu, DF-06 là bản Sáng (đề xuất: Claude, mở rộng SRC-162#L30 "theo prefers-color-scheme", ASM-02). Riêng /login, màn duy nhất không có thanh trên (SPEC-7/AC-01; /change-password có thanh trên của shell, vì vậy theo giá trị #ffffff / #232019 ở trên, SPEC-7/AC-06, SPEC-5/R-17), giá trị là màu page: #fbf7f2 khi Sáng, #191614 khi Tối (owner chọn màu page) | SRC-162#L30, SRC-158#L74, SRC-158#L81, SRC-158#L82, SRC-163#L19 |
| R-05 | Web app không đăng ký service worker và không tạo kho Cache Storage nào | SRC-162#L21 |
| R-06 | Manifest và các icon là tệp công khai trong gói web: tải được không cần phiên, không đi qua `/api`, và đường dẫn của chúng trả đúng tệp, không bị thay bằng `index.html` | SRC-162#L21 |

## 6. Permissions

| Code | Action | BRIEF-1/A-01 Alias user | BRIEF-1/A-02 Admin |
| --- | --- | --- | --- |
| P-01 | Lấy manifest và icon (không cần phiên; người chưa đăng nhập cũng lấy được, BRIEF-1 không có actor riêng cho họ) | Y | Y |

## 7. Flows

### F-01 Cài vào màn hình chính

1. Người dùng mở web app bằng Chrome hoặc Safari trên điện thoại (SPEC-4/R-20); trình duyệt đọc `index.html` và thấy `<link rel="manifest">` và `<link rel="apple-touch-icon">` (R-01, R-03).
2. Trình duyệt tải manifest và icon không cần phiên (R-01, R-02, R-06).
3. Người dùng chọn "Thêm vào màn hình chính" ở trình duyệt; biểu tượng ở màn hình chính là icon của R-02 (Chrome) hoặc R-03 (Safari iPhone).
4. Người dùng mở từ biểu tượng; web app chạy ở chế độ standalone với nền khởi động #fbf7f2 (R-01) và thanh trạng thái theo R-04.
5. Đăng nhập chạy như SPEC-1: chưa đăng nhập hay phiên hết hạn thì thấy /login; SPEC này không thêm rule về trang đích khi mở start_url "/" (đích theo SPEC-1 và SPEC-5 như khi mở bằng trình duyệt); web app không đăng ký service worker (R-05).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |
| AC-01 | Chạy trên Chromium, WebKit và Firefox (SPEC-4/R-20); lần một chưa đăng nhập, lần hai alias đã đăng nhập | Mở /login, rồi mở / | Mỗi lần `<head>` có đúng một `<link rel="manifest">` với href `/manifest.webmanifest` và một `<link rel="apple-touch-icon">` với href `/icons/apple-touch-icon.png` | F-01, R-01, R-03 |
| AC-02 | Không có cookie phiên | GET /manifest.webmanifest | Trạng thái 200; thân là JSON hợp lệ với name "Mail Alias", short_name "Mail Alias", lang "vi", display "standalone", start_url "/", theme_color "#ffffff", background_color "#fbf7f2"; không phải HTML | F-01, P-01, R-01, R-06, DF-01, DF-02, DF-03, DF-04, DF-05, DF-06, DF-07 |
| AC-03 | Không có cookie phiên; manifest của AC-02 | GET từng icon trong manifest.icons | Mỗi icon trả 200 kiểu image/png, không phải HTML; `icons` có đúng ba mục: 192×192 purpose any, 512×512 purpose any, 512×512 purpose maskable; kích thước thật của ảnh khớp khai báo | R-02, R-06, DF-08 |
| AC-04 | Không có cookie phiên | GET /icons/apple-touch-icon.png | 200 kiểu image/png, ảnh 180×180 | R-03, R-06 |
| AC-05 | Alias đăng nhập, máy Sáng, giao diện "Theo hệ thống" | Mở /inbox | Giá trị của thẻ `<meta name="theme-color">` là #ffffff | R-04 |
| AC-06 | Alias đăng nhập, máy Sáng | Chọn giao diện Tối trong app, rồi chọn lại Sáng | Thẻ theme-color là #232019 sau khi chọn Tối, rồi #ffffff sau khi chọn lại Sáng, không tải lại trang | R-04 |
| AC-07 | Alias đăng nhập, máy Tối, giao diện đã lưu là Sáng | Mở /inbox | Thẻ theme-color là #ffffff | R-04 |
| AC-08 | Alias đăng nhập, máy Tối, giao diện "Theo hệ thống" | Mở /inbox | Thẻ theme-color là #232019 | R-04 |
| AC-09 | Alias đăng nhập đang mở /inbox, giao diện "Theo hệ thống", máy đang Sáng | Máy đổi sang Tối, rồi đổi lại Sáng, không tải lại trang | Thẻ theme-color là #232019 sau khi máy đổi sang Tối, rồi #ffffff sau khi đổi lại | R-04 |
| AC-11 | Chưa đăng nhập, máy Sáng, giao diện "Theo hệ thống" | Mở /login; rồi đăng nhập và mở /change-password; rồi mở /inbox | Thẻ theme-color là #fbf7f2 ở /login, rồi #ffffff ở /change-password và ở /inbox | R-04 |
| AC-12 | Chưa đăng nhập, máy Tối, giao diện "Theo hệ thống" | Mở /login | Thẻ theme-color là #191614 | R-04 |
| AC-10 | Trình duyệt hồ sơ sạch (chưa có service worker hay Cache Storage); alias chưa đăng nhập rồi đăng nhập | Mở /login, đăng nhập, rồi mở /inbox, /calendar, /drive | Ở mỗi trang danh sách đăng ký service worker rỗng, trang không có controller và `caches.keys()` trả danh sách rỗng | R-05 |

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Cài được | số lỗi manifest trong bảng Manifest của Chrome DevTools, và số trình duyệt thêm được vào màn hình chính rồi mở ở standalone (Chrome Android, Safari iPhone) | 0 lỗi và 2 trình duyệt | SRC-162#L21, SRC-1#L247, SRC-163#L34 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |
| ASM-01 | Icon 180×180 cho iOS (R-03) thuộc phạm vi dù owner chỉ nêu ba icon 192, 512 và maskable (SRC-162#L26), vì Safari iPhone không lấy icon từ manifest | owner chấp nhận đề xuất (SRC-163#L25); chờ SRC-163 được duyệt |
| ASM-02 | Thẻ theme-color theo giao diện đang áp dụng, kể cả lựa chọn trong app (R-04), thay vì chỉ theo prefers-color-scheme như SRC-162#L30 | owner chấp nhận đề xuất (SRC-163#L25); chờ SRC-163 được duyệt |
| ASM-03 | Ảnh icon xuất từ logo InApps được owner xem trước khi vào repo (SRC-162#L27); AC không đo nội dung ảnh, chỉ đo định dạng và kích thước | owner xem bốn ảnh trước khi duyệt task |
| ASM-04 | Không có nút "Cài ứng dụng" riêng trong app; người dùng cài bằng menu của trình duyệt | owner chấp nhận đề xuất (SRC-163#L25); chờ SRC-163 được duyệt |
| ASM-05 | Máy chủ web phục vụ manifest và icon như tệp tĩnh có sẵn và chỉ rơi về trang chính của app khi tệp không có, nên không cần đổi cấu hình máy chủ | AC-02, AC-03, AC-04 chạy trên bản build |
| ASM-06 | Logo ở URL của SPEC-5/AC-44 là ảnh SVG tải một lần lúc xuất icon; app không cần URL đó lúc chạy cho PWA | review diff: icon là tệp PNG trong repo |
| ASM-07 | `short_name`, vùng an toàn 80% của icon maskable, đường dẫn `/manifest.webmanifest` và `/icons/` cùng tên tệp icon là lựa chọn của Claude, không có trong SRC-162 | owner xác nhận khi duyệt |
| ASM-08 | /login lấy màu page #fbf7f2 (Tối #191614, SRC-158#L81) cho theme-color vì không có thanh trên (SRC-163#L19; owner chọn màu page). Giá trị ban đầu trong `index.html` trước khi JS chạy là #fbf7f2 (SRC-163#L28). Owner chấp nhận chớp màu sáng ngắn khi mở nguội trước khi JS đặt đúng giá trị (SRC-163#L28); không có AC đo khoảng chớp | review diff: thẻ tĩnh trong `index.html` |
| ASM-10 | Mở app từ biểu tượng khi máy mất mạng hoặc máy chủ lỗi, người dùng thấy trang lỗi của trình duyệt vì bậc 1 không có service worker; owner chấp nhận ở bậc 1 (SRC-163#L31) | không có AC; vỏ app offline làm ở bậc 2 |
| ASM-11 | N-01 là cổng nghiệm thu thật, kiểm tay sau spike ASM-09 trên Chrome Android và Safari iPhone thật; Chrome trên iPhone không thuộc phạm vi (SRC-163#L34). Bản trình duyệt cụ thể và checklist tay do SRC spike ghi (đề xuất: Claude) | SRC spike của ASM-09 có kết quả N-01 |
| ASM-09 | Làm spike trên máy thật (Chrome Android, Safari iPhone) trước khi duyệt SPEC để biết standalone khi không có service worker và thanh trạng thái iOS có theo theme-color không (SRC-163#L22); kết quả ghi thành SRC kind spike | spike chạy xong và SRC spike được ghi; nếu kết quả trái R-04 hay F-01 thì sửa SPEC trước khi duyệt |

## 11. Out of scope

- Service worker, vỏ app offline, đọc thư offline và thông báo đẩy: các bậc 2, 3, 4 của PWA, làm ở change sau (SRC-162#L20, SRC-162#L21).
- Trang riêng khi mở app lúc offline hoặc máy chủ lỗi: người dùng thấy trang lỗi của trình duyệt (SRC-163#L31, ASM-10).
- Nút hay biểu ngữ "Cài ứng dụng" trong app (không có trong SRC-162; ASM-04).
- Ảnh chụp màn hình (`screenshots`) và `shortcuts` trong manifest (không có trong SRC-162#L29).
- Dùng `viewport-fit=cover` và xử lý safe-area của thanh điều hướng dưới (SRC-162#L29).
- Chứng minh trên máy thật (standalone, màu thanh trạng thái, phiên và lựa chọn giao diện có còn khi mở từ biểu tượng trên iPhone, mở file Google ở SPEC-11 trong cửa sổ standalone): kiểm tay theo N-01, không có AC tự động (SRC-162#L21).

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-12-08 | Claude | Bản nháp theo SRC-162 (bậc 1: cài vào màn hình chính), sửa theo review (specs/review/SPEC-12-0.1.0.md) |
| 0.1.1 | 2026-12-09 | Claude | Theo SRC-163: ASM-08 chốt màu page #fbf7f2 cho /login và /change-password (R-04, thêm AC-11, AC-12); ASM-09 chốt làm spike máy thật; các đề xuất còn lại được owner chấp nhận (SRC-163#L25); sửa theo review: /change-password có thanh trên nên chỉ /login dùng màu page, bỏ trích sai SPEC-5/AC-44 ở F-01 bước 5, thêm ASM-10, ASM-11; owner trả lời ASM-08 (chấp nhận chớp màu), ASM-10 (chấp nhận trang lỗi trình duyệt), ASM-11 (N-01 là cổng kiểm tay sau spike) theo SRC-163#L28, L31, L34 |
| 0.1.1 | 2026-12-09 | HoaNguyen | Approved |
