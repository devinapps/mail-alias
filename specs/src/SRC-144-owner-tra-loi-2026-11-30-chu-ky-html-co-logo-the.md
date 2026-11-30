---
id: SRC-144
title: Owner trả lời 2026-11-30 chữ ký HTML có logo theo alias (chép từ SRC-136 nhánh change/alias-signature)
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-30
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-30
approved_hash: sha256:a57d1035a2c9d5352fd2315e
---
Owner (HoaNguyen), chat ngày 2026-11-30, về chữ ký cá nhân của thư.

Yêu cầu:
"làm phần chữ kí cá nhân ( footer ) của mỗi account"

Owner trả lời câu hỏi đầu:
"chữ kí nghĩa là dấu ấn cá nhân : tên, phone, công ty , slogan.... thường tự add ở footer của mỗi email. ( có HTML + logo ). mỗi alias một chữ kí."

Claude hỏi, kèm đề xuất:
1. Ai sửa chữ ký: alias tự sửa trong "Cài đặt → Chữ ký"; admin không sửa thay (SPEC-3/R-29: admin không dùng chức năng mail).
2. Soạn chữ ký: ô soạn đơn giản có đậm, nghiêng, màu chữ, link, chèn ảnh logo, cho dán từ Gmail hay Outlook; HTML lọc theo danh sách cho phép của SPEC-3/R-22, chỉ mở thêm ảnh logo đã tải lên app; không cho nhập HTML thô.
3. Logo: tải lên app, PNG hoặc JPG, tối đa 200 KB; khi gửi nhúng inline vào thư để người nhận thấy ngay.
4. Khi nào chèn: tự chèn khi soạn mới, trả lời, chuyển tiếp; ở trả lời và chuyển tiếp nằm trên phần trích thư gốc; sửa hoặc xoá được trong từng thư; có công tắc "Tự chèn chữ ký".
5. Ô soạn: chỉ khối chữ ký hiện dạng xem trước (không sửa trực tiếp, có nút "Sửa" mở cài đặt); thân thư vẫn văn bản thuần như SPEC-3/R-10.

Owner trả lời:
"đồng ý"

Owner chọn nhánh, khi Claude báo SPEC-3 có 0.4.0 ở main và 1.0.0 ở change/rich-content:
"Từ change/rich-content"

Claude hỏi: cờ "Tự chèn chữ ký" mặc định bật hay tắt?
Owner trả lời:
"Mặc định bật"

Claude báo kết quả review SPEC-3 1.1.0, kèm đề xuất:
5. Trả lời hoặc chuyển tiếp có chữ ký: phần HTML gửi đi chứa cả phần trích thư gốc; thân và phần trích dạng văn bản được escape nguyên văn.
6. "Sửa được trong từng thư": sửa riêng cho thư đó, hay chỉ gỡ được cho thư đó còn sửa thì đổi cho mọi thư (spec hiện hiểu theo cách sau)?
7. Khi app mở thư có chữ ký: hiện logo inline, giữ màu #rrggbb, không liệt kê logo vào danh sách đính kèm.
8. Lối vào "Cài đặt → Chữ ký": thêm mục "Chữ ký" vào menu tài khoản ở thanh phiên.
Điểm nhỏ Claude sẽ tự đề xuất: logo có tính vào 25 MB mỗi thư; cho link tel:; độ dài tối đa của chữ ký; câu báo lỗi logo sai; giữ bản soạn khi bấm "Sửa"; chèn lại chữ ký đã gỡ; không ghi nội dung chữ ký vào log; server kiểm định dạng logo bằng nội dung tệp; chữ ký thuộc BRIEF-1/C-15.

Owner trả lời:
"đồng ý hết các đề xuất"

Claude hỏi: BRIEF-1/K-31 chỉ cho app lưu đăng nhập, phiên và chỉ mục; chữ ký và logo lưu ở Google (chữ ký send-as của hub, logo trong Drive của alias) hay lưu trong app (cần revise BRIEF-1)?
Owner trả lời:
"Lưu trong app"

Claude hỏi: "sửa được trong từng thư" là sửa riêng chữ ký cho một thư, hay chỉ gỡ được cho thư đó còn sửa thì đổi chữ ký chung?
Owner trả lời:
"Chỉ gỡ, sửa là chung"
