---
id: SRC-39
title: Design system Mail Alias 1.1 làm mới phần nhìn
version: 1.0.0
status: superseded
owner: HoaNguyen
kind: design-system
received: 2026-11-05
from: Claude
supersedes: SRC-25
approved_by: HoaNguyen
approved_at: 2026-11-05
approved_hash: sha256:6d3eaa574ccda8427cf77b4f
---
Design system cho web Mail Alias, hướng A (Hộp thư sáng) do owner chọn (SRC-26#L16), làm mới phần nhìn theo SRC-38#L19-L22, không đổi chức năng (SRC-38#L22). Dòng nào chưa có nguồn là [CLARIFY].

## Cấu hình
- lang: vi (code:apps/web/index.html#L2)
- widths: w375, w1280 (BRIEF-1/C-83: chạy trên máy tính và điện thoại)
- contrast: 4.5 (đề xuất: UI UX Pro Max, Flat Design requires contrast-text-4.5)
- font-subset: cần ký tự tiếng Việt (BRIEF-1/C-83)
- time-format: "vừa xong", "N phút trước", "N giờ trước", rồi dd/mm hoặc dd/mm/yyyy (SPEC-3/R-07)
- component RecipientField: apps/web/src/mail/RecipientField.tsx (code:apps/web/src/mail/RecipientField.tsx#L1)
- component ThreadRow: apps/web/src/mail/ThreadRow.tsx (code:apps/web/src/mail/ThreadRow.tsx#L1)
- component MessageCard: apps/web/src/mail/MessageCard.tsx (code:apps/web/src/mail/MessageCard.tsx#L1)
- component UndoBar: apps/web/src/mail/UndoBar.tsx, hiện 10 giây (code:apps/web/src/mail/UndoBar.tsx#L12)
- component UploadList: apps/web/src/mail/UploadList.tsx (code:apps/web/src/mail/UploadList.tsx#L1)
- component SafeText, SafeLink, SafeHtml: apps/web/src/security (code:apps/web/src/security/SafeText.tsx#L1)
- paging: 20 mỗi trang, nút Load more (SPEC-3/R-07)
- component Button: đề xuất (đề xuất: UI UX Pro Max, Pre-Delivery Checklist)
- component EmptyState: đề xuất (đề xuất: UI UX Pro Max, Pre-Delivery Checklist)


## Hướng A: Hộp thư sáng
- surface: #ffffff, màu của thẻ, bảng, popup (SRC-26#L16; SRC-38#L19-L20)
- page: #f8fafc, nền trang sau thẻ (SRC-38#L19-L20; đề xuất: mẫu so sánh 2026-11-05)
- surface-muted: #f1f5f9, nền sidebar, tiêu đề cột, hover (SRC-38#L19-L20; đề xuất: mẫu so sánh 2026-11-05)
- text: #0f172a (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- muted: #475569 (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- accent: #2563eb, hover #1d4ed8 (SRC-26#L16; SRC-38#L19-L20)
- accent-soft: #eff6ff nền, #1d4ed8 chữ (SRC-38#L19-L20; đề xuất: mẫu so sánh 2026-11-05)
- danger: #dc2626 (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- danger-soft: #fef2f2 nền, #b91c1c chữ (SRC-38#L19-L20; đề xuất: mẫu so sánh 2026-11-05)
- border: #e2e8f0 (SRC-38#L19-L20; đề xuất: mẫu so sánh 2026-11-05)
- font: Plus Jakarta Sans, system-ui (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- scale: 12, 14, 16, 20, 24 (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- body-min: 14 (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- spacing: 4, 8, 12, 16, 24 (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- gutter: 16 (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- radius: 8 cho nút và ô nhập, 12 cho thẻ, 999 cho badge (SRC-38#L19-L20; đề xuất: mẫu so sánh 2026-11-05)
- shadow: thẻ 0 1px 2px rgb(15 23 42 / 6%); popup 0 10px 30px rgb(15 23 42 / 15%) (SRC-38#L19-L20)
- focus: viền accent kèm vòng 0 0 0 3px rgb(37 99 235 / 20%) (SRC-38#L19-L20)
- transition: 150ms cho nền và bóng của nút, ô nhập, dòng bảng (SRC-38#L19-L20; đề xuất: mẫu so sánh 2026-11-05)
- card: nội dung chính (bảng, danh sách) nằm trong thẻ surface trên nền page (SRC-38#L19-L20)
- badge: dạng pill, nền soft, chữ đậm màu, chấm tròn 6px trước chữ; trung tính dùng surface-muted và muted (SRC-38#L19-L20)
- table: tiêu đề cột nền surface-muted, chữ 12 in hoa; dòng đổi nền surface-muted khi hover (SRC-38#L19-L20)
- button: chính nền accent có bóng nhẹ; phụ dạng ghost, nền trong, hover surface-muted (SRC-38#L19-L20)
- nav w375: bottom bar năm view, nút Soạn thư nổi (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- nav w1280: sidebar năm view nền surface-muted, mỗi mục có icon, mục đang chọn nền accent-soft (SRC-26#L16; SRC-38#L19-L20)
- icon: [CLARIFY: bộ icon nào (ví dụ lucide) và có thêm dependency vào apps/web không]
- loading: skeleton 5 dòng thư (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- empty: câu giải thích ngắn theo view, không nút (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- error: banner trên danh sách, nền danger-soft, giữ dữ liệu đã tải, có nút Thử lại (SRC-26#L16; SRC-38#L19-L20)
- long: tiêu đề và snippet cắt một dòng, tên người gửi tối đa ba rồi "+N" (SPEC-3/R-07)
- scope: chỉ phần nhìn; hành vi, nút, cột và dữ liệu của mọi SPEC giữ nguyên (SRC-38#L22)

Quyết định đã chốt:
- theme: chỉ chế độ sáng, không có chế độ tối (SRC-26#L18)
- font-source: tải từ Google Fonts (SRC-26#L18)
- font-subset-check: css2 của Plus Jakarta Sans có khối vietnamese phủ U+1EA0-1EF9 (đề xuất: kiểm bằng lệnh curl tới fonts.googleapis.com ngày 2026-11-01, khối "vietnamese")
