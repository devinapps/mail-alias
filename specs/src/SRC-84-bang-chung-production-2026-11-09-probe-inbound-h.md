---
id: SRC-84
title: Bằng chứng production 2026-11-09 probe_inbound hết hạn 600 giây
version: 1.0.0
status: approved
owner: HoaNguyen
kind: research-findings
received: 2026-11-09
from: Claude (đọc trên prod-code, chỉ SELECT và đọc log, không ghi)
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-09
approved_hash: sha256:f34bedfd7e6f29a43faebcdc
---
<!-- Paste the source verbatim below this comment. Do not summarize, translate or fix it. Cite it as SRC-84#L<line>. Once approved it never changes; add a new SRC with supersedes: to replace it. -->
Bằng chứng đo ngày 2026-11-09 trên máy prod-code (container mail-alias-api-1, ảnh mail-alias:current dựng 2026-11-08 05:27 UTC), bảng provisioning_step, account và message_index. Thời điểm theo UTC.

Hai alias tạo trong ngày đều dừng ở setup_incomplete với cùng một lỗi:
- dev-test-3@inapps.net: group bắt đầu 08:40:30, send_as, calendar, drive_folder xong lúc 08:40:41 (khoảng 11 giây); probe_inbound bắt đầu 08:40:41, failed lúc 08:50:41 với error_text: Bước "probe_inbound" không có hiệu lực trên Google sau 600 giây đọc lại.
- hoa.tran.test@inapps.net: group bắt đầu 08:44:39, bốn bước đầu xong lúc 08:44:49; probe_inbound failed lúc 08:54:50 với cùng error_text.
- probe_outbound không chạy ở cả hai alias (bước đứng sau probe_inbound).
- Mỗi lần tạo mất khoảng 10 phút 11 giây, gần hết là probe_inbound chờ đủ hạn 600 giây.

Thư thử đã tới hộp thư hub dev@inapps.net:
- message_index của hub có thư tới dev-test-3@inapps.net lúc 08:40:42 và tới hoa.tran.test@inapps.net lúc 08:44:50, delivered_to là dev@inapps.net, nhãn UNREAD, CATEGORY_FORUMS, INBOX; mỗi thư tới khoảng 1 giây sau khi probe_inbound bắt đầu.
- Mã bước so khớp theo đúng Message-ID đã gửi (apps/api/src/provisioning/steps/probe-inbound.step.ts, DSN-1/RZ-28); chưa đọc header Message-ID thật của thư đã tới nên chưa biết vì sao so khớp không thấy.

Lần tạo thành công trước đó dùng mã cũ hơn:
- dev-test1@inapps.net (probe_inbound 2026-11-05 06:00:55 đến 06:01:07, 12 giây) và dev-test-2@inapps.net (2026-11-05 06:30:08 đến 06:30:18, 10 giây), cả hai done và alias enabled.
- Mã provisioning/steps, ready.service.ts, alias-provisioning.service.ts không đổi từ 2026-11-05 17:41; listMessages và getMessageMetadata của gmail-mail.client.ts không đổi từ 2026-11-05.

Header Message-ID đọc qua Gmail API bằng chính client của app trong container (chỉ header của thư "Kiem tra thu den", không đọc nội dung), hộp thư kiểm tra cấu hình là hoa.nguyen@inapps.net:
- Thư thử gửi tới hoa.tran.test@inapps.net lúc 00:44:50 (giờ -0800): bản trong Sent của hộp thư kiểm tra và bản trong INBOX của hub dev@inapps.net cùng Message-ID dạng CAJUG1k...@mail.gmail.com (do Gmail đặt), khác dạng probe-<uuid>@<domain> mà buildProbeMail đặt trong thư gửi đi. Hub nhận qua group, header có List-ID, X-Google-Group-Id, X-Original-Sender, Delivered-To là dev@inapps.net.
- Tìm trên hub bằng truy vấn của bước (labelIds INBOX, q rfc822msgid:<Message-ID thật của bản Sent>) cho 0 kết quả ở cả ba thư thử (00:15:40, 00:40:42, 00:44:50); nên Message-ID thật cũng không tìm được bằng toán tử rfc822msgid trên hub, ngoài việc khác với ID mà bước giữ.
- Truy vấn subject:"Kiem tra thu den" trong INBOX hub trả đúng 3 thư (maxResults 3); mỗi thư có To là địa chỉ alias được thử, From và X-Original-Sender là hộp thư kiểm tra hoa.nguyen@inapps.net, Delivered-To là dev@inapps.net, kèm List-ID và X-Google-Group-Id của group alias.
- Không đọc được thư thử của ngày 2026-11-05 (truy vấn thư tới dev-test-2@inapps.net trong INBOX hub trả 0 kết quả), nên chưa biết vì sao ngày đó khớp được.

Lối gọi: POST /api/admin/aliases chạy đồng bộ mọi bước và hai thư thử rồi mới trả lời (alias-provisioning.service.ts, aliases.controller.ts); lần retry của admin lúc 08:45:18 nhận 409 PROCESSING vì request tạo vẫn giữ khóa địa chỉ. Caddy không đặt timeout cho /api.
