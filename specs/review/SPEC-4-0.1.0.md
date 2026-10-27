---
review_of: SPEC-4
version: 0.1.0
reviewed_hash: sha256:a9e037247f587973a9163588
---

# Review SPEC-4 0.1.0 (re-review after SRC-12)

- Reviewer: fresh read-only subagent (general-purpose), no conversation history
- Date: 2026-10-27
- Verdict: not ready (7 blocking, 7 non-blocking)
- Files read: specs/spec/SPEC-4-nen-tang-va-van-hanh.md (full); specs/brief/BRIEF-1-alias-mail-app.md (A-05, C-53, C-76..C-85, K-05); specs/src/SRC-1 (cited lines L94–L103, L123, L246, L247, L313, L314, L318, L323–L327, L333, L348–L353, L366–L372, L487); SRC-4 (L18–L21); SRC-6 (L17–L24); SRC-7..SRC-12 (full); specs/spec/SPEC-1-dang-nhap-phien-mat-khau-va-vai-tro.rev.md (T-02, DF-03, R-08, R-16, R-19, R-22, cross-check)
- Note: SRC-10/11/12 being draft is a known process item, not a finding.

## Findings

| Mục | Loại | Phát hiện (path:line) | Tình huống bác bỏ | Câu hỏi cho chủ dự án | Chặn? | Giải quyết |
| --- | --- | --- | --- | --- | --- | --- |
| T-10 / R-18 / AC-86 | 3 Contradiction | SPEC-4:40 — 29/2 thì tròn một năm là 00:00 ngày 1/3; SRC-8#L22 (duyệt L80) và SPEC-1/R-19 (SPEC-1 rev:110) nói 28/2; SRC-7#L43 không nói về 29/2 | Hai bản ghi audit cùng tạo 10:00 29/02/2028; lượt dọn 28/02/2029 xóa bản SPEC-1, giữ bản SPEC-4 (AC-86) | 29/2 tròn một năm là 28/2 hay 1/3, áp chung mọi bản ghi audit? | yes | mở, hỏi owner |
| R-23 / P-08 / AC-134 | 2 Missing path | SPEC-4:125,170 dựa vào vai trò Operator; SPEC-1 rev:46 và :113 còn CLARIFY (tài khoản riêng hay vai trò; ai cấp/thu hồi); R-16 (SPEC-4:118) đòi MFA cho người vận hành (inference: luồng đăng nhập SPEC-1 không có MFA) | Ngày ra mắt không ai có Operator nên không ai tắt được công tắc; hoặc admin tự cấp Operator | Ai cấp/thu hồi Operator, qua đường nào? Operator đăng nhập app có cần MFA? | yes | mở, hỏi owner |
| R-23 × R-04 / R-07 | 4 Hidden decision | SPEC-4:106 cài đặt áp toàn bộ mỗi lần phát hành; không nói công tắc R-23 lưu ở đâu, có bị phát hành, rollback hay khôi phục sao lưu (SPEC-4:109) ghi đè không | Tắt công tắc 10:05; v3 lên live 11:00 hoặc khôi phục sao lưu 02:00 bật lại âm thầm, không audit | Giá trị công tắc có giữ qua phát hành, rollback, khôi phục? Nếu đổi thì có audit? | yes | mở, hỏi owner |
| live_check_ok / R-06 / R-02 | 4 Hidden decision | SPEC-4:85,108 kiểm Gmail phải đạt "ở mọi hub"; không nói hub disabled hay hub đã mang dấu "không truy cập được" có tính không; trái tinh thần R-11 (SPEC-4:113, SRC-1#L353) | H2 bị khóa; bản vá v3 vào S-08, chạy lại vẫn lỗi; không bản vá nào lên được | "Mọi hub" có loại hub disabled và hub đã mang dấu trước phát hành không? | yes | mở, hỏi owner |
| Guard restored / X-05 | 4 Hidden decision | SPEC-4:85 rollback từ S-08 (X-10) cũng làm restored đúng dù version live không đổi; SRC-8#L72, SRC-12#L40 chỉ nói bản đã qua kiểm live (inference) | v2 live; v3 vào S-08 rồi rollback; sau đó rollback v2 về v1 bị từ chối, kẹt bản lỗi | Rollback bản ở "live, kiểm lỗi" có tính là một lần rollback chặn rollback bản live trước không? | yes | mở, hỏi owner |
| X-10 / X-12 / F-02 | 2 Missing path | SPEC-4:79,82,183,188 không xử lý đồng thời: hai rollback, hay rollback trong lúc chạy lại kiểm live | O1 chạy lại kiểm 10:00 (3 phút), O2 rollback 10:01; 10:03 X-12 đưa v2 về live, mâu thuẫn | Rollback và chạy lại kiểm live trên cùng bản có loại trừ nhau không? Hai lần bắt đầu phát hành cùng lúc? | yes | mở, hỏi owner |
| R-12 / AC-133 | 5 Ambiguity | SPEC-4:114 mạo danh thất bại đặt dấu ngay, nhưng "lỗi tạm một lượt không đặt dấu"; SRC-12#L31 không nói lỗi mạo danh tạm (503); "lượt kế tiếp đạt" để gỡ dấu chưa định nghĩa khi Gmail đạt mà Calendar lỗi (SPEC-1 rev:99 CLARIFY) | IAM 503 một lần chặn alias H3 15 phút; hoặc lượt sau Gmail đạt, Drive lỗi: gỡ dấu? | Lỗi mạo danh tạm có đặt dấu ngay? Gmail đạt nhưng Calendar/Drive lỗi có tính "đạt"? | yes | mở, hỏi owner |
| R-18 / AC-51, AC-103 | 2 Missing path | SPEC-4:120 không nói audit đổi switch khi bản failed, S-08 hay rollback (cấu hình cũ quay lại) | v2 bật switch rồi rollback, switch tắt không audit | Audit tạo lúc nào? Rollback có ghi audit đổi ngược, actor là ai? | no | |
| R-10 | 5 Ambiguity | SPEC-4:112 câu trong ngoặc "bắt đầu từ 18:00 ... trước 08:00" trái AC-67, AC-68; không nói ai gửi thông báo bảo trì (inference) | Theo đúng chữ, AC-67 vi phạm | Câu ngoặc chỉ áp ngày làm việc? Ai gửi thông báo? | no | |
| R-11 / AC-101, AC-118 | 5 Ambiguity | SPEC-4:113 "nhắc mỗi giờ" không nói mốc tính; sự cố hết đúng mốc nhắc | Sự cố 10:00–11:00:00: 2 hay 3 cảnh báo | Mốc nhắc tính từ đâu? | no | |
| AC-26 | 6 Weak AC | SPEC-4:235 đo lịch tuần và Drive không gắn pha (SRC-6#L24) | Phát hành pha Mail không thể đạt | Chỉ đo từ pha có Calendar/Drive? | no | |
| AC-83 / R-17 | 6 Weak AC | SPEC-4:293 chỉ thử log còn, không thử bị xóa sau 90 ngày; "cấu hình được" không có AC | Log giữ vô hạn vẫn đạt | Thêm AC xóa và đổi cấu hình? | no | |
| R-23 / Scope | 7 Layer leak / scope | SPEC-4:24,125 R-23 hiện thực một phần BRIEF-1/C-53 nhưng Scope không liệt kê C-53; nửa kiểm giả mạo mỗi phát hành không có tham chiếu | Truy vết C-53 sót phần kiểm giả mạo | C-53 thuộc SPEC nào? | no | |
| P-06 / R-18 | 5 Ambiguity | SPEC-4:168,120 đổi cài đặt bằng commit; ai có quyền commit đều làm được | Developer không phải Operator commit switch | Ai được commit cấu hình production, có bảo vệ nhánh? | no | |

Các mục khác (R-01, R-05, R-08, R-09, R-13 tới R-17, R-19 tới R-22, bảng R-14, AC biên 268 435 456/457 byte, AC-29/30) có nguồn chống đỡ đúng mức và có AC thử biên.

## Ba điểm hàng đầu

1. T-10 trái SRC-8#L22 và SPEC-1/R-19 về bản ghi 29/2 (1/3 so với 28/2).
2. Công tắc R-23 có thể bị ghi đè khi phát hành, rollback hay khôi phục mà không quy định; vai trò Operator còn CLARIFY ở SPEC-1.
3. Máy trạng thái phát hành: một hub hỏng chặn mọi phát hành qua live_check_ok "mọi hub"; guard restored tính cả rollback từ S-08; rollback và chạy lại kiểm live đồng thời chưa quy định.
