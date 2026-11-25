---
id: SRC-112
title: Owner trả lời 2026-11-25 hai mươi câu hỏi sau review SPEC-10 và SPEC-11
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-25
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-25
approved_hash: sha256:1c2a193032c38e367b603ac6
---
<!-- Paste the source verbatim below this comment. Do not summarize, translate or fix it. Cite it as SRC-112#L<line>. Once approved it never changes; add a new SRC with supersedes: to replace it. -->
Owner (HoaNguyen), chat ngày 2026-11-25, sau review SPEC-10 0.1.0 và SPEC-11 0.1.0 (specs/review/SPEC-10-0.1.0.md, specs/review/SPEC-11-0.1.0.md).

Claude đề xuất:
SPEC-10 (danh tính)
1. Danh tính được tạo sau khi alias đồng ý cho lộ địa chỉ (để không mất hạn mức khi alias từ chối). Danh tính đã ghi nhưng không còn ở Google: báo lỗi và báo vận hành, không tự tạo lại.
2. Hai lần mở đầu cùng lúc: cả hai đều mở được file. Hai alias tranh suất hạn mức cuối: alias thua thấy thông báo "chạm hạn mức".
3. Dấu của app cũ chỉ được tính với danh tính đã nhận lại qua R-07. Danh tính cũ bị bỏ qua thì báo "bị chiếm", để người mới không thừa hưởng quyền file của người cũ.
4. Danh tính cũ đang giữ licence trả phí: bỏ qua và ghi vào báo cáo, không tự gỡ licence.
5. Lệnh chép danh tính chạy trước khi mở đăng nhập. Alias đang dọn dở hoặc bị tắt thì bỏ qua và báo cáo. Ghi lại giờ nhận lại. Lệnh lỗi giữa chừng thì chạy lại được. Việc nhận lại có ghi audit.
6. Gỡ danh tính là một bước dọn của SPEC-2/R-09, không phải máy trạng thái riêng.
7. "Tự tạo file" gồm cả tạo bản sao, tải lên và tạo thư mục. Cả ba đều bị chặn.
8. Không suy ra được địa chỉ danh tính: báo "không mở được trong Google" và đề nghị dùng trình xem trong app. Alias có phần trước @ kết thúc bằng .doc: cần sửa SPEC-2 để từ chối tạo alias như vậy, việc này sẽ làm bằng một revision riêng.
SPEC-11 (đăng nhập Google, mở file)
9. Ngưỡng 60 giây so tới mili giây, không làm tròn.
10. Verifier sai trả invalid_grant, không giới hạn số lần thử vì mã chỉ sống 60 giây.
11. Không gắn ticket với trình duyệt. Rủi ro đã được giới hạn bằng hạn 60 giây và dùng một lần.
12. Hủy ticket, phiên SSO và mã theo mọi sự kiện ở SPEC-1/R-10: tắt tài khoản, đổi vai trò, đổi hub, đặt mật khẩu tạm.
13. Bằng chứng file được chia sẻ: cho tới khi có SPEC "Shared with me", chỉ nhận quyền Drive ghi trực tiếp cho alias.
14. File của chính alias: danh tính nhận quyền writer.
15. Thu hồi quyền của danh tính khi alias mất quyền trên file. Bạn cần chốt thời điểm thu hồi: ngay lúc mất quyền, hay ở lần mở kế tiếp.
16. Mở thư mục: không cấp quyền trên cả thư mục, vì có thể lộ file của alias khác cùng hub.
17. Cấp quyền lỗi vì lý do khác: dùng chung thông báo của R-17.
18. Trình duyệt chặn mở tab mới: hiện link để người dùng tự bấm.
19. Doc mới: dùng tên mặc định, nằm trong thư mục gốc của alias. Chạm hạn mức thì dùng thông báo của SPEC-9/R-08.
20. Lỗi hiển thị bằng hộp thoại ngay tại nút đã bấm, tên dài cắt theo SRC-78, trang lỗi SSO có nút "Về app". Nút mở lại được khi người dùng từ chối đồng ý. Khi xoay khóa và khi cắt chuyển: công bố khóa mới trước rồi chờ hết thời gian cache JWKS mới ký bằng khóa đó. Issuer và path giữ như app cũ (/oidc/*, /.well-known/openid-configuration). Chạy thử trên staging trước khi cắt chuyển.

Owner trả lời:
"Theo đề xuất"
