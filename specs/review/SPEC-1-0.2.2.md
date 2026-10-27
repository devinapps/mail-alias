---
review_of: SPEC-1
version: 0.2.2
reviewed_hash: sha256:ff169b0af142e55927f2fb5d
---

# Review SPEC-1 0.2.2

- Reviewer: subagent mới (read-only, không lịch sử hội thoại), điều phối bởi skyline-guard:review
- Ngày: 2026-10-27
- Phạm vi: các mục đã đổi (R-06, AC-10, AC-110..AC-112, change log 0.2.2); reviewer vẫn được yêu cầu soát mâu thuẫn với phần còn lại của SPEC
- Verdict: pass with non-blocking (không có phát hiện blocking; phát hiện 1 thành blocking nếu owner không xác nhận ghi đè SRC-1)

## Tệp đã đọc

- specs/spec/SPEC-1-dang-nhap-phien-mat-khau-va-vai-tro.rev.md (các dòng 1-18, 33-37, 81-82, 94-108, 185, 205-304, 311-336) và kết quả `skyline diff SPEC-1`
- specs/src/SRC-18-owner-answers-2026-10-27-dsn-1-round-5.md (10-35)
- specs/src/SRC-1-alias-mail-app-product-requirements-v2-google-sh.md (253, 316 và liên quan)
- specs/src/SRC-7-*.md (18-24, 45)
- Một phần specs/design/DSN-1-kien-truc-alias-mail-app.md, specs/spec/SPEC-4-nen-tang-va-van-hanh.md
- Không đọc đầy đủ spec-logic.md và BRIEF-1

Nhận định chung: SRC-18#L19 và SRC-18#L27 ("theo đề xuất", Q1) chống đỡ đúng nội dung thêm hai endpoint vào danh sách công khai.

## Phát hiện

| # | Mục | Loại | Phát hiện | Tình huống bác bỏ | Câu hỏi cho owner | Mức |
|---|-----|------|-----------|-------------------|-------------------|-----|
| 1 | R-06 (rev.md:97) | 3 Contradiction / 1 Unsupported một phần | R-06 vẫn trích SRC-1#L253 (allow-list chỉ SSO) và SRC-1#L316 (endpoint mang xác thực riêng); health không thuộc loại nào, Gmail push không phải SSO. Chỉ SRC-18#L19/L27 chống đỡ hai mục mới | Người audit truy R-06 về ACC-004 thấy allow-list "chỉ SSO" bị mở rộng | SRC-18 Q1 có phải ngoại lệ chủ ý so với SRC-1 ACC-004/OPS-016, hay health cần xác thực riêng? (inference: spec nên ghi SRC-18 ghi đè) | Non-blocking nếu owner xác nhận; blocking nếu không |
| 2 | R-06, AC-110 (:97, :302) | 2 Missing path / 5 Ambiguity | Chỉ nêu nhánh 200; DSN-1 API-90 trả 503 kèm reference ID khi DB lỗi, mâu thuẫn "không trường nào khác"; giá trị trạng thái "ví dụ ok" chưa cố định; log, method sai chưa nêu | DB chết, monitor gọi, thân 503 có reference ID; AC-110 không bắt | Khi lỗi trả mã gì, thân gồm trường nào, giá trị trạng thái chính xác là gì? | Non-blocking |
| 3 | R-06, AC-111 (:97, :303) | 2 Missing path / 6 Weak AC | "Token OIDC hợp lệ" chưa định nghĩa (audience, service account người ký, hết hạn); thiếu ca token hết hạn, chữ ký đúng nhưng sai người ký, header sai, replay/trùng thông điệp, body sai, mã của nhánh "được nhận" | Kẻ tấn công dùng token Google hợp lệ của tài khoản khác | Điều kiện token hợp lệ gồm gì? Gọi lặp, body sai thì sao? | Non-blocking (inference về mức độ) |
| 4 | R-06 (:97) | 7 Layer leak | "Pub/Sub", "OIDC" là tên công nghệ, nhưng nguồn owner dùng chính từ đó và là ràng buộc bên thứ ba; đường dẫn đúng chỗ ở DSN | - | Chấp nhận Pub/Sub và OIDC là ràng buộc nghiệp vụ trong SPEC? | Non-blocking |
| 5 | R-06, toàn SPEC | 4 Hidden decision / 2 Missing path | Gmail push chỉ có ở SPEC-1 R-06/AC-10/AC-111/AC-112 và DSN; không SPEC nào định nghĩa tính năng nhận push (watch, hub, hết hạn) | Người đọc SPEC-3 không thấy Gmail push | Gmail push thuộc SPEC nào, ai chịu AC xử lý nội dung? | Non-blocking, nên chốt trước duyệt |
| 6 | R-06, R-09 (:97, :100) | 5 Ambiguity | Một ô trộn public list, đăng xuất, mặc định bảo vệ; tập endpoint SSO không liệt kê; "được review" không nêu ai/cơ chế | Thêm endpoint SSO mới không qua review, AC-112 vẫn pass | Ai review danh sách và bằng cơ chế nào? Liệt kê cố định SSO? | Non-blocking |
| 7 | AC-10 (:206) | 6 Weak AC | Premise "mọi endpoint" không giá trị cụ thể; 401 so với 403/404 chưa phân; không có ca method sai trên endpoint công khai | - | Liệt kê endpoint đại diện mỗi nhóm? | Non-blocking |
| 8 | AC-112 (:304) | 6 Weak AC | Premise không kiểm được; trùng AC-10; không bắt ca endpoint công khai bị gỡ khỏi danh sách | Xóa health khỏi danh sách | Gộp vào AC-10 và thêm ca gỡ endpoint? | Non-blocking |
| 9 | R-06, R-12, R-03 | 2 Missing path | Không rate limit, không log từ chối cho endpoint công khai; không nói log token OIDC | Gọi Gmail push 10.000 lần/giây với token sai (inference) | Có giới hạn tần suất hoặc log 401 của Gmail push không? | Non-blocking |
| 10 | change log, AC order (:302-305, :336) | 5 Ambiguity | Thứ tự mã AC-110..112 đứng trước AC-109; SPEC chưa phân biệt endpoint SSO khởi tạo (cần phiên, AC-31) và callback công khai | - | Phân biệt endpoint SSO công khai và cần phiên thế nào? | Non-blocking |

Kiểm chéo: DSN-1 RZ-06, API-81 khớp ở mức 200/401, lệch ở 503 (mục 2); không mâu thuẫn mới với R-07, R-12, R-17, S/X/P.

## Ba điểm hàng đầu

1. Mục 1: R-06 trích SRC-1#L253/L316 cho danh sách mà hai dòng đó không cho phép; cần ghi SRC-18 là ghi đè hoặc cho health xác thực riêng.
2. Mục 3: AC-111 không định nghĩa token OIDC hợp lệ và thiếu ca sai người ký, replay, body sai.
3. Mục 5 và 2: Gmail push chưa có tính năng nào trong SPEC; nhánh lỗi 503 của health chưa có trong R-06/AC-110.

## Cách giải quyết

Chưa giải quyết (SPEC không được sửa trong lượt này); chuyển cho owner ở bước duyệt.
