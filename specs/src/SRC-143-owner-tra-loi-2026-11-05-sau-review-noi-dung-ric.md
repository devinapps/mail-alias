---
id: SRC-143
title: Owner trả lời 2026-11-05 sau review nội dung rich (chép từ SRC-45 nhánh change/rich-content)
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-30
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-30
approved_hash: sha256:68c477a8b2f1df1c1d57f1f9
---
<!-- Paste the source verbatim below this comment. Do not summarize, translate or fix it. Cite it as SRC-45#L<line>. Once approved it never changes; add a new SRC with supersedes: to replace it. -->
Câu hỏi Claude gửi owner sau review SPEC-3 1.0.0, kèm lựa chọn (nguyên văn):
1. "Thư có phần HTML chỉ gồm ảnh từ ngoài hoặc script (làm sạch xong không còn chữ nào), cùng phần văn bản thuần có chữ. App hiện gì?" Lựa chọn: "Hiện văn bản thuần (Recommended)" (HTML sau khi làm sạch không còn chữ thì coi như không có HTML, app hiện bản văn bản thuần; cả hai đều rỗng thì hiện snippet); "Vẫn hiện HTML" (hiện bản HTML dù sau khi làm sạch không còn chữ; người dùng thấy nội dung trắng).
Owner chọn, nguyên văn: "Vẫn hiện HTML"
2. "Ảnh tải từ máy chủ ngoài bị gỡ khỏi nội dung. Ở chỗ ảnh, app hiện gì?" Lựa chọn: "Không hiện gì (Recommended)"; "Hiện chữ alt của ảnh" (thay ảnh bằng chữ mô tả (alt) nếu người gửi có đặt; cần sửa bộ làm sạch).
Owner chọn, nguyên văn: "Hiện chữ alt của ảnh"
3. "Thư có nhiều phần HTML (ví dụ thư forward lồng nhau), app hiện phần nào?" Lựa chọn: "Phần đầu tiên (Recommended)" (hiện phần HTML đầu tiên có nội dung, giống cách đang làm với văn bản thuần); "Ghép tất cả".
Owner chọn, nguyên văn: "Phần đầu tiên (Recommended)"

Câu hỏi Claude gửi owner sau lượt kiểm lại (nguyên văn): "Thư có nhiều phần HTML, phần đầu tiên làm sạch xong không còn chữ (ví dụ chỉ có ảnh ngoài không alt), phần sau có "Thư gốc". App hiện gì?" Lựa chọn: "Phần đầu còn chữ (Recommended)" (bỏ qua các phần HTML không còn chữ sau khi làm sạch, hiện phần HTML đầu tiên còn chữ ("Thư gốc"). Nếu mọi phần HTML đều không còn chữ thì vẫn hiện phần HTML đầu tiên (trắng), đúng lựa chọn "Vẫn hiện HTML". Văn bản thuần cũng lấy phần đầu tiên có chữ.); "Luôn phần đầu tiên".
Owner chọn, nguyên văn: "Phần đầu còn chữ (Recommended)"
