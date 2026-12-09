---
id: SRC-162
title: Owner answers 2026-12-08 PWA bac 1 cai vao man hinh chinh
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-12-08
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-09
approved_hash: sha256:1cb6a50fa58d457f62c375a4
---
Owner answers 2026-12-08 PWA bậc 1, cài vào màn hình chính (owner: HoaNguyen)

Q0 (flow, SRC-157 A7: "Xác nhận, bắt đầu (flow change, risk high, PWA tách riêng)"): Flow nào cho PWA? Repo chưa có manifest, service worker hay SPEC nào nhắc PWA.
A0: change theo SRC-157/A7 (Recommended): một change risk high.

Q1 (phạm vi PWA): Phạm vi PWA lần này đến đâu? Bậc 1 cài vào màn hình chính; bậc 2 thêm vỏ app offline; bậc 3 thêm đọc thư offline; bậc 4 thêm thông báo đẩy. Mỗi bậc gồm bậc trước.
A1: 1. Cài vào màn hình chính (Recommended): manifest, icon, theme-color, chế độ standalone. Chưa có service worker, nên không cache gì và không có rủi ro dữ liệu.

Q2 (artifact): PWA bậc 1 nằm trong artifact nào? DSN-1 0.10.0, SPEC-2 và SPEC-6 đang có revision chờ duyệt ở checkout chính; revise SPEC-4 kéo theo revise DSN-1.
A2: SPEC mới, domain nen-tang (Recommended): SPEC-12 "PWA cài vào màn hình chính", risk high, PLAN pin thẳng SPEC; chủ dự án thêm SPEC-12 vào domain nen-tang trong .skyline/config.json.

Q3 (icon): Icon ứng dụng lấy từ đâu? Manifest cần PNG 192 và 512, cùng một bản maskable 512; logo hiện là ảnh tải từ inapps.net (SPEC-5/AC-44).
A3: Tôi xuất từ logo InApps (Recommended): Claude tải logo ở URL của SPEC-5/AC-44, đặt trên nền surface #ffffff, không đảo màu; gửi ảnh cho owner xem trước khi đưa vào repo.

Q4 (giá trị manifest): name "Mail Alias" (khớp title hiện tại), lang vi, display standalone, start_url "/", theme_color #ffffff (nền thanh trên, SRC-158 shell), background_color #fbf7f2 (nền page, SRC-158). Không đăng ký service worker, không dùng viewport-fit=cover nên thanh điều hướng dưới không phải xử lý safe-area.
A4: Đồng ý đề xuất (Recommended): chế độ tối dùng thẻ meta theme-color theo prefers-color-scheme để thanh trạng thái đổi theo nền tối; manifest chỉ có một màu nên theme_color lấy bản sáng.

Q5 (nhánh): Tách nhánh PWA từ đâu? Màu icon, theme_color và background_color lấy từ SRC-158, mà SRC-158 hiện chỉ có trên nhánh change/ui-1-5-huong-b (PR #28).
A5: Từ change/ui-1-5-huong-b (Recommended): worktree mailAlias-pwa, nhánh change/pwa-cai-dat đặt chồng lên PR #28; phải merge PR #28 trước, nếu PR #28 đổi thì rebase.
