---
id: SRC-47
title: Yêu cầu nút icon và tách phần cuối thư
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-05
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-05
approved_hash: sha256:03927adb0c10c357fd3dceab
---
<!-- Paste the source verbatim below this comment. Do not summarize, translate or fix it. Cite it as SRC-47#L<line>. Once approved it never changes; add a new SRC with supersedes: to replace it. -->
Yêu cầu của owner, 2026-11-05 (HoaNguyen), nguyên văn, khi chọn thanh nút "Mark unread", "Chuyển vào Trash" của màn hội thoại, nút "Chuyển vào Trash" trên dòng thư, và hàng nút "Reply", "Reply all", "Forward" ở cuối thư:
"nên thay bằng icon.
có khoảng cách / phân biệt với nội dung"

Câu hỏi 1 Claude gửi owner (nguyên văn): "Những nút nào đổi sang icon?" Lựa chọn: "Thanh trên và dòng thư (Recommended)" ("Mark unread", "Chuyển vào Trash" ở thanh trên hội thoại và "Chuyển vào Trash" (cùng Restore, Not spam…) trên dòng thư thành nút icon; di chuột hiện tên, trình đọc màn hình đọc tên. Reply, Reply all, Forward giữ chữ.); "Tất cả, cả Reply/Forward".
Owner chọn, nguyên văn: "Thanh trên và dòng thư (Recommended)"

Câu hỏi 2 Claude gửi owner (nguyên văn): "Phân biệt phần cuối thư (đính kèm, Reply) với nội dung thế nào?" Lựa chọn: "Đường kẻ và khoảng trống (Recommended)" (một đường kẻ mảnh #e2e8f0 và khoảng trống 24px tách nội dung thư với phần đính kèm; khoảng trống 16px giữa đính kèm và hàng nút Reply; ba nút cách nhau 8px.); "Nền xám cho phần cuối".
Owner chọn, nguyên văn: "Đường kẻ và khoảng trống (Recommended)"

Câu hỏi 3 Claude gửi owner (nguyên văn): "Icon lấy từ đâu?" Lựa chọn: "SVG nội tuyến, không thêm thư viện (Recommended)" (vẽ vài icon cần dùng (thư chưa đọc, thùng rác, khôi phục, không phải spam, về Inbox) bằng SVG nội tuyến theo nét của Lucide (giấy phép ISC), nét 2px, cỡ 18px, màu theo chữ. Không thêm dependency vào apps/web.); "Thêm thư viện lucide-react".
Owner chọn, nguyên văn: "SVG nội tuyến, không thêm thư viện (Recommended)"
