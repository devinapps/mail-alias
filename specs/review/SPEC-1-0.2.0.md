---
review_of: SPEC-1
version: 0.2.0
reviewed_hash: sha256:8a9a0b01c8e5cae1f425ab8d
---

# Review SPEC-1 0.2.0

- Reviewer: subagent độc lập (general-purpose, chỉ đọc tệp)
- Ngày: 2026-10-27
- Artifact: specs/spec/SPEC-1-dang-nhap-phien-mat-khau-va-vai-tro.rev.md (0.2.0, risk high)
- Đã đọc: artifact; BRIEF-1 (G-06, C-83, C-87, C-88, ASM-01); SRC-1 (L107–120, L251–258, L316–335, L353), SRC-4#L24, SRC-6, SRC-7, SRC-8, SRC-9; reference/spec-logic.md

Nhìn chung các rule bám đúng nguồn. R-12 khớp SRC-7#L17–19 và SRC-8#L25–26. Các biên thời gian ở AC-08, AC-23, AC-47, AC-67 và AC-92 đều đúng.

## Phát hiện

| # | Mục | Dòng | Loại | Chặn? | Phát hiện | Tình huống bác bỏ | Cách giải quyết |
|---|---|---|---|---|---|---|---|
| 1 | AC-12, AC-14 (R-08) | :207, :209 | 3 Contradiction | BLOCKING | Hai AC dựng tiền đề "admin tắt hub còn alias", nhưng SRC-8#L39 (đã duyệt tại L80) cấm tắt hub còn alias. Vì vậy đường 401 cùng cảnh báo toàn vẹn của R-08 không có AC nào dựng được. | Lệnh tắt hub bị từ chối, nên test không tới được bước kiểm 401. | Hỏi owner: alias "không có hub dùng được" phát sinh thế nào? Thay tiền đề cho dựng được. |
| 2 | R-14/R-15, thông báo đặt lại | :105, :106 | 5 Ambiguity + 2 Missing path | BLOCKING | "Từ lần đăng nhập trước" có thể tính cả lần admin đăng nhập bằng mật khẩu tạm. Khi đó lần đặt lại mà admin dùng để vào hộp thư sẽ không hiện trong thông báo cho alias, trái G-06 và C-87 (inference). | Đặt lại 09:00, admin đăng nhập 09:01, đặt lại lần nữa 10:00, alias đăng nhập: thông báo chỉ nêu lần 10:00. Không AC nào thử. | Hỏi owner: chỉ tính lần đăng nhập của chính alias? Thêm AC. |
| 3 | R-08, gộp cảnh báo | :99, :273, :289 | 2 + 5 | non | Không rõ "1 email/giờ" là cửa sổ trượt hay theo giờ đồng hồ, và lần gửi lỗi có chiếm hạn mức không. | Gửi lúc 10:59 rồi 11:01; hoặc lần gửi đầu lỗi nuốt mọi cảnh báo trong một giờ. | Hỏi owner |
| 4 | Bảng R-01, S-03/S-04 | :115-122, :63-77 | 5 | non | Bảng không có khóa theo IP và input rỗng, mâu thuẫn với F-01 bước 2 và AC-48. | IP bị khóa, mật khẩu đúng: theo bảng là "mở phiên", còn AC-48 đòi 429. | Bổ sung hàng cho bảng |
| 5 | P-08 Admin=Y | :149, :106 | 1 Unsupported | non | SRC-7#L23 chỉ nói alias. | — | Hỏi owner |
| 6 | R-14, ngoại lệ khi phải đổi mật khẩu | :105 | 4 Hidden decision | non | Lúc phải đổi mật khẩu vẫn cho xem lịch sử và đăng xuất (AC-60), trong khi SRC-1#L115 nói "before anything else". | — | Owner xác nhận |
| 7 | R-14/P-04, admin đặt lại mật khẩu admin khác | :105, :145 | 2 | non | Admin A có thể chiếm login của admin B. Không có AC. | — | Hỏi owner |
| 8 | R-04, đếm 8–128 ký tự | :95, :259-260 | 5 | non | Không nói đếm sau NFC hay code point, trong khi SPEC-2 dùng NFC. | Chuỗi NFD "Abcdef1Ê": 8 hay 9 ký tự? | Hỏi owner |
| 9 | R-12, thông báo khóa | :103, :241 | 3 (nhỏ) | non | Rule nói số phút theo cấu hình, nhưng chuỗi thông báo ghi cố định 15 phút. | Cấu hình 30 phút | Sửa câu chữ |
| 10 | R-12, đồng thời | :103 | 2 | non | Không AC nào thử hai lần sai song song khi bộ đếm đang là 4 (inference). | — | Thêm AC đếm nguyên tử? |
| 11 | R-10, đổi tên hiển thị | :101 | 4 | non | "Không kết thúc phiên" không có nguồn. | — | Owner xác nhận |
| 12 | R-16/AC-31 | :107, :226 | 6 Weak AC | non | Không nêu mã HTTP khi admin gọi chức năng hộp thư. | Trả 401 hay 404 vẫn qua AC. | Chốt 403? |
| 13 | R-20/R-03 | :111, :94 | 2 | non | Mã băm yếu chỉ được băm lại khi đăng nhập; mã băm không xác minh được không có đường xử lý. | — | Hỏi owner |
| 14 | R-21 | :112 | 4 | non | Xử lý race giữa đăng nhập và đặt lại mật khẩu không có nguồn. | — | Owner xác nhận |
| 15 | AC-09/66, AC-08/93, AC-39, AC-82 | :204/:261, :203/:288, :234, :277 | 6 | non | AC-09 trùng AC-66, AC-93 trùng AC-08. Số bản ghi trong AC-39 mâu thuẫn ngầm với AC-68. AC-82 không quan sát được. | — | Gộp AC trùng và làm rõ |
| 16 | ASM-01 | :302 | 7 Layer leak | non | Trích mã nguồn (lambda/auth.js:3) trong SPEC. | — | Chuyển sang SRC |
| 17 | AC-45/N-01 | :240 | 1 | non | Con số "60 alias" không có trong dòng nguồn nào được trích. | — | Hỏi owner nguồn |

## Ba điểm hàng đầu

1. #1: tiền đề của AC-12 và AC-14 bị SRC-8#L39 cấm, nên đường bảo mật của R-08 không được thử.
2. #2: thông báo đặt lại có thể bỏ sót lần đặt lại mà admin dùng để vào hộp thư.
3. #4: bảng R-01 không có khóa IP và input rỗng.

## Verdict

changes-required: 2 BLOCKING, 15 non-blocking. Không sửa artifact trong phiên review này.
