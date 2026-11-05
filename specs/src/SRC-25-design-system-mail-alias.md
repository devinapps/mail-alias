---
id: SRC-25
title: Design system Mail Alias
version: 1.0.0
status: superseded
owner: HoaNguyen
kind: design-system
received: 2026-11-01
from: Claude
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-01
approved_hash: sha256:c99fc3456693f4d34d990a08
---
Design system cho web Mail Alias, hướng A (Hộp thư sáng) do owner chọn (SRC-26#L16). Dòng nào chưa có nguồn là [CLARIFY].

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
- surface: #ffffff (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- text: #0f172a (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- muted: #475569 (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- accent: #2563eb (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- danger: #dc2626 (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- border: #e4ecfc (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- font: Plus Jakarta Sans, system-ui (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- scale: 12, 14, 16, 20, 24 (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- body-min: 14 (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- spacing: 4, 8, 12, 16, 24 (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- gutter: 16 (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- radius: 8 (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- nav w375: bottom bar năm view, nút Soạn thư nổi (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- nav w1280: sidebar năm view, ô tìm kiếm trên cùng (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- loading: skeleton 5 dòng thư (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- empty: câu giải thích ngắn theo view, không nút (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- error: banner trên danh sách, giữ dữ liệu đã tải, có nút Thử lại (SRC-26#L16; đề xuất: UI UX Pro Max, Flat Design)
- long: tiêu đề và snippet cắt một dòng, tên người gửi tối đa ba rồi "+N" (SPEC-3/R-07)

Quyết định đã chốt:
- theme: chỉ chế độ sáng, không có chế độ tối (SRC-26#L18)
- font-source: tải từ Google Fonts (SRC-26#L18)
- font-subset-check: css2 của Plus Jakarta Sans có khối vietnamese phủ U+1EA0-1EF9 (đề xuất: kiểm bằng lệnh curl tới fonts.googleapis.com ngày 2026-11-01, khối "vietnamese")
