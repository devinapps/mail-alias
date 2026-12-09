---
id: PLAN-11
title: PWA cài vào màn hình chính (SPEC-12)
version: 0.1.0
status: draft
owner: HoaNguyen
parent: [SPEC-12@0.1.1]
supersedes:
approved_by:
approved_at:
approved_hash:
---

# PLAN-11: PWA cài vào màn hình chính (SPEC-12)

<!-- Skyline PLAN: how and in which order. A working document: never approved, edit it freely as the work evolves. The checker still requires an RZ row for every rule and a DM row for every data field of the SPEC (unless a DSN holds them), a task for every acceptance criterion, and the owner's words (SRC) behind every decision. -->

## 1. Scope

Hiện thực SPEC-12 bậc 1: manifest, bốn icon PNG, các thẻ `<link>` và `<meta name="theme-color">` ở `index.html`, và không đăng ký service worker. Chỉ chạm `apps/web` và `e2e`; không đổi Caddy vì Caddy đã phục vụ tệp tĩnh có sẵn và chỉ rơi về `/index.html` khi tệp không có (infra/caddy/Caddyfile, `try_files {path} /index.html`; SPEC-12/ASM-05).

## 2. Components

| Code | Component | Change | Path |
| --- | --- | --- | --- |
| CMP-01 | Bốn icon PNG: `icon-192.png`, `icon-512.png`, `icon-512-maskable.png`, `apple-touch-icon.png` (180×180) | thêm | apps/web/public/icons/ |
| CMP-02 | Manifest | thêm | apps/web/public/manifest.webmanifest |
| CMP-03 | Thẻ `<link rel="manifest">`, `<link rel="apple-touch-icon">` và `<meta name="theme-color">` tĩnh #fbf7f2 | sửa | apps/web/index.html |
| CMP-04 | Bộ cập nhật theme-color: tính giá trị từ giao diện đang áp dụng và route, nghe `preferencesStore`, `matchMedia` và điều hướng | thêm | apps/web/src/ui/theme-color.ts |
| CMP-05 | Nối CMP-04 vào router của app | sửa | apps/web/src/App.tsx |

## 3. Data mapping

| Code | Spec field | Storage | Notes |
| --- | --- | --- | --- |
| DM-01 | SPEC-12/DF-01 | CMP-02, khóa `name` | "Mail Alias" |
| DM-02 | SPEC-12/DF-02 | CMP-02, khóa `short_name` | "Mail Alias" |
| DM-03 | SPEC-12/DF-03 | CMP-02, khóa `lang` | "vi" |
| DM-04 | SPEC-12/DF-04 | CMP-02, khóa `display` | "standalone" |
| DM-05 | SPEC-12/DF-05 | CMP-02, khóa `start_url` | "/" |
| DM-06 | SPEC-12/DF-06 | CMP-02, khóa `theme_color` | "#ffffff" |
| DM-07 | SPEC-12/DF-07 | CMP-02, khóa `background_color` | "#fbf7f2" |
| DM-08 | SPEC-12/DF-08 | CMP-02, khóa `icons` (trỏ tới CMP-01) | ba mục: 192 any, 512 any, 512 maskable |

## 4. Interfaces

Không có API backend. Các tệp tĩnh công khai:

| Code | Operation | Input | Output | Errors | Covers |
| --- | --- | --- | --- | --- | --- |
| API-01 | GET /manifest.webmanifest | không cần phiên | 200, JSON manifest (CMP-02) | không có tệp thì Caddy trả index.html, SPEC-12/AC-02 bắt (SPEC-12/R-06) | SPEC-12/AC-02 |
| API-02 | GET /icons/icon-192.png, /icons/icon-512.png, /icons/icon-512-maskable.png | không cần phiên | 200 image/png | như API-01 | SPEC-12/AC-03 |
| API-03 | GET /icons/apple-touch-icon.png | không cần phiên | 200 image/png 180×180 | như API-01 | SPEC-12/AC-04 |

## 5. Rule realization

| Code | Spec rule | Component | Enforcement |
| --- | --- | --- | --- |
| RZ-01 | SPEC-12/R-01 | CMP-02, CMP-03 | manifest ở `public/`, Vite chép nguyên vào gốc build; `index.html` có đúng một `<link rel="manifest" href="/manifest.webmanifest">` |
| RZ-02 | SPEC-12/R-02 | CMP-01 | PNG tĩnh dưới `public/icons/`, xuất từ logo InApps trên nền #ffffff không đảo màu, bản maskable có logo trong vòng tròn đường kính 80%; owner xem ảnh trước khi commit (SPEC-12/ASM-03) |
| RZ-03 | SPEC-12/R-03 | CMP-01, CMP-03 | `<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">` trỏ tới PNG 180×180 |
| RZ-04 | SPEC-12/R-04 | CMP-03, CMP-04, CMP-05 | thẻ tĩnh #fbf7f2 trong `index.html`; CMP-04 ghi đè `content` theo giao diện đang áp dụng (đọc `data-theme` hoặc `prefers-color-scheme` khi Theo hệ thống) và route: /login lấy màu page (#fbf7f2 Sáng, #191614 Tối), route khác lấy surface (#ffffff Sáng, #232019 Tối); cập nhật khi `preferencesStore` đổi, khi `matchMedia('(prefers-color-scheme: dark)')` đổi và khi router điều hướng |
| RZ-05 | SPEC-12/R-05 | không có mã | không thêm `navigator.serviceWorker.register` và không dùng Cache Storage; SPEC-12/AC-10 canh giữ |
| RZ-06 | SPEC-12/R-06 | CMP-01, CMP-02 | tệp nằm trong `public/` của web, không đi qua `/api`; Caddy `try_files {path}` phục vụ tệp có sẵn trước khi rơi về `/index.html` |

## 6. Decisions

| Code | Question | Options | Chosen | Source |
| --- | --- | --- | --- | --- |
| DEC-01 | Icon lấy từ đâu | tự vẽ; xuất từ logo InApps trên nền #ffffff; owner đưa file | Claude tải logo ở URL của SPEC-5/AC-44, đặt trên nền #ffffff không đảo màu, gửi ảnh cho owner xem trước khi vào repo | SRC-162#L27 |
| DEC-02 | Logo trong icon | chỉ hình tròn của logo (72% ô, 60% ở bản maskable); cả logo ngang | Phương án A: chỉ hình tròn | SRC-164#L19 |

## 7. Tasks

| Done | Code | Task | Covers | Files | Depends |
| --- | --- | --- | --- | --- | --- |
| [x] | TK-01 | Xuất bốn icon PNG từ logo InApps (192, 512, 512 maskable, 180) rồi gửi owner xem; chỉ commit sau khi owner đồng ý ảnh (SPEC-12/ASM-03) | CMP-01 | apps/web/public/icons/icon-192.png, apps/web/public/icons/icon-512.png, apps/web/public/icons/icon-512-maskable.png, apps/web/public/icons/apple-touch-icon.png | |
| [x] | TK-02 | Test e2e đỏ trước, rồi thêm manifest và hai thẻ `<link>`: manifest và icon lấy được không cần phiên, đúng kiểu và kích thước, `<head>` có đúng một thẻ mỗi loại ở /login và /; chạy cả Chromium, WebKit, Firefox | SPEC-12/AC-01, SPEC-12/AC-02, SPEC-12/AC-03, SPEC-12/AC-04 | e2e/pwa-manifest.spec.ts, apps/web/public/manifest.webmanifest, apps/web/index.html | TK-01 |
| [x] | TK-03 | Test đỏ trước (unit cho CMP-04, e2e theo AC), rồi thêm thẻ theme-color tĩnh và bộ cập nhật theo giao diện đang áp dụng và route | SPEC-12/AC-05, SPEC-12/AC-06, SPEC-12/AC-07, SPEC-12/AC-08, SPEC-12/AC-09, SPEC-12/AC-11, SPEC-12/AC-12 | e2e/pwa-theme-color.spec.ts, apps/web/src/ui/theme-color.test.ts, apps/web/src/ui/theme-color.ts, apps/web/src/App.tsx, apps/web/index.html | TK-02 |
| [x] | TK-04 | Test e2e canh giữ SPEC-12/R-05: hồ sơ sạch, đăng nhập rồi mở /inbox, /calendar, /drive; không có service worker, không controller, `caches.keys()` rỗng | SPEC-12/AC-10 | e2e/pwa-no-service-worker.spec.ts | TK-02 |

## 8. Notes

- TK-04 là test canh giữ: SPEC-12/R-05 hiện đã đúng vì app chưa đăng ký service worker, nên test này xanh ngay từ đầu, không có bước đỏ trước. Test chỉ có giá trị chặn lỗi sau này.
- TK-02 và TK-03 cùng sửa `apps/web/index.html`, nên Depends ghi thứ tự thật chứ không chỉ nhu cầu test; TK-04 chỉ cần TK-02 (đã có app chạy được) nên chạy song song với TK-03.
- Icon (TK-01): owner chọn phương án A, chỉ hình tròn của logo InApps chiếm 72% ô vuông (60% ở bản maskable) trên nền #ffffff; không dùng logo ngang vì chữ quá nhỏ ở 192 và 180. Lựa chọn của owner ghi ở SRC-164#L19 (draft, chờ owner duyệt).
- TK-02: SPEC-12/AC-01 chạy xanh ở Chromium và WebKit (w1280, w375, webkit-w1280); Firefox không khởi động được trên máy dev này: firefox-1555 của Playwright 1.64.1 thoát ngay với "Could not find profile folder" trên macOS 27.2.1, đã cài lại bằng `playwright install --force firefox` và chạy ở terminal của owner, kết quả giống nhau, nên không phải do sandbox của phiên Claude. SPEC-12/AC-01 chưa chạy ở Firefox (SPEC-12/AC-02, SPEC-12/AC-03, SPEC-12/AC-04 xanh ở Firefox vì chỉ gọi HTTP). Owner giữ tick TK-02 và để CI chứng minh: job `e2e` trong .github/workflows/ci.yml cài Chromium, WebKit, Firefox và chạy `pnpm test:e2e` với `E2E_ALL_BROWSERS=1`. SPEC-12/AC-01 chỉ được coi là đạt ở Firefox khi job đó xanh trên pull request; đỏ hoặc không chạy thì mở lại TK-02 trước khi merge main.
- TK-03: e2e theme-color xanh ở w1280, w375 và webkit-w1280 (SPEC-12/AC-06 bỏ qua ở w375 vì kiểm menu tài khoản ở 1280); chưa chạy ở Firefox (xem ghi chú TK-02). SPEC-12/AC-11 đăng nhập bằng form trên cùng một trang rồi chuyển /inbox và /change-password trong app, không tải lại (router thật); SPEC-12/AC-11 cũng bỏ qua ở w375. Chưa có e2e cho chuyển SPA từ /inbox đăng xuất về /login (điểm review SPEC-12 còn mở); unit test theme-color.test.ts có ca đổi route không tải lại. Theo review code: /login/ (gạch cuối) và /Login cũng lấy màu page, khớp với router (matchPath); SPEC-12/R-04 chỉ nói "/login", biên này chưa có AC riêng, được giữ trong test tên theo SPEC-12/AC-11. Cảnh báo T13 ở e2e/pwa-theme-color.spec.ts là báo nhầm: `expect` nằm trong hàm trợ giúp `expectColor`; cảnh báo CC09 là `test.skip` có chủ đích cho w375.
- TK-04: SPEC-12/AC-10 xanh ở w1280, w375 và webkit-w1280; chưa chạy ở Firefox. Đã kiểm test có bắt được lỗi: thêm tạm một Cache Storage `app-shell` thì test đỏ (tệp thử đã xóa).
- Không khai `lanes` nên PLAN một luồng.
- Chưa phủ bằng task, theo SPEC-12/§11: kiểm tay SPEC-12/N-01 trên Chrome Android và Safari iPhone thật (spike SPEC-12/ASM-09). Kết quả ghi thành SRC kind spike; nếu iOS bỏ qua theme-color thì phải revise SPEC-12 (SPEC-12/R-04, SPEC-12/F-01 bước 4) rồi sửa PLAN này.
- Theo phạm vi test của runner: mỗi task chỉ chạy test của nó; toàn bộ e2e chỉ chạy một lần khi merge vào main. SPEC-12/AC-01 cần `E2E_ALL_BROWSERS=1` để có WebKit và Firefox.
- Phụ thuộc ngoài PLAN: nhánh `change/pwa-cai-dat` chồng lên PR #28; màu SRC-158 chỉ có từ nhánh đó.
