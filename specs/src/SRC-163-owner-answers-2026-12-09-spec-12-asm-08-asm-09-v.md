---
id: SRC-163
title: Owner answers 2026-12-09 SPEC-12 ASM-08 ASM-09 va chap nhan de xuat
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-12-09
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-09
approved_hash: sha256:831a4658a3f764460673ddbe
---
<!-- Paste the source verbatim below this comment. Do not summarize, translate or fix it. Cite it as SRC-163#L<line>. Once approved it never changes; add a new SRC with supersedes: to replace it. -->
Owner answers 2026-12-09 SPEC-12 ASM-08, ASM-09 và các giả định còn lại (owner: HoaNguyen)

Q1 (ASM-08): màu theme-color trên màn không có thanh trên (/login, /change-password; SPEC-7/AC-01) lấy surface #ffffff (Tối #232019) như R-04 hay màu page #fbf7f2 (Tối #191614)? Giá trị trước khi JS chạy có chấp nhận chớp màu không?
A1: ASM-08 : #fbf7f2

Q2 (ASM-09): bản Chrome Android và Safari iPhone đang hỗ trợ có mở standalone khi không có service worker không, và thanh trạng thái iOS có theo theme-color không? Có làm spike trên máy thật trước khi duyệt không?
A2: ASM-09:có

Q3 (ASM-01, ASM-02, ASM-04, ASM-07 và các đề xuất còn lại của SPEC-12 0.1.0): xác nhận khi duyệt.
A3: theo đề xuất

Q4 (ASM-08, chớp màu): khi mở nguội, thanh trạng thái có thể chớp màu sáng ngắn trước khi JS đặt đúng theme-color (máy Tối hoặc màn có thanh trên #ffffff). Chấp nhận không?
A4: Chấp nhận chớp (Recommended): giữ một thẻ tĩnh #fbf7f2 trong index.html, JS đổi sau; không thêm AC đo khoảng chớp.

Q5 (ASM-10, offline): mở app từ biểu tượng khi mất mạng hoặc máy chủ lỗi thì người dùng chỉ thấy trang lỗi của trình duyệt (bậc 1 chưa có service worker). Xử lý thế nào?
A5: Chấp nhận ở bậc 1 (Recommended): ghi vào SPEC là hành vi chấp nhận; vỏ app offline thuộc bậc 2.

Q6 (ASM-11, nghiệm thu): N-01 (0 lỗi manifest, thêm được và mở standalone) có là cổng nghiệm thu thật không?
A6: Có, kiểm tay sau spike (Recommended): spike ASM-09 chạy trên Chrome Android và Safari iPhone thật, ghi SRC spike; kết quả đó là bằng chứng cho N-01. Chrome trên iPhone không thuộc phạm vi.
