# Chuyển alias-mail.inapps.net sang app mới và gỡ hệ cũ

Quyết định của owner (SRC-134#L21): không làm SSO, chấp nhận mất dữ liệu của 2 tài khoản `.doc@` trong app cũ. Vì vậy chọn đường **trỏ DNS thẳng vào server**; SPEC-10, SPEC-11 và DSN-4 (OIDC provider, danh tính `.doc@`) không được hiện thực, DSN-4 giữ draft.

Bản nháp chưa chạy lần nào. Mỗi bước đổi hạ tầng cần owner xác nhận riêng.

## Hiện trạng (đọc chỉ đọc 2026-11-30)

- DNS `inapps.net` ở **Cloudflare**. `alias-mail.inapps.net` là CNAME tới CloudFront `d1agice5gaaydt.cloudfront.net` (distribution `E3D6CFYBS9Z9LB`); origin gồm API Gateway `os8a1p4hsb.execute-api.ap-southeast-1.amazonaws.com` (Lambda `alias-mail-lambda`, Node 20) và S3 website `alice-mail-app`.
- App mới: `mailalias.inapps.technology` → `18.139.13.153` (máy `stg-code`, thư mục `/opt/mail-alias`). nginx của ERP lo TLS: `/opt/odoo-erp/nginx/conf.d/mailalias.conf`, chứng chỉ Let's Encrypt qua certbot webroot (`/var/www/certbot`). Caddy chỉ nhận HTTP trong mạng `odoo-erp_default`.
- Cấu hình phụ thuộc tên miền: `/opt/mail-alias/config.yaml` (`web.origin`, `gmail_push.oidc_audience`), `docker-compose.yml` (`web-static` `API_URL`, Caddy `SITE_ADDRESS`).
- Dữ liệu cũ: DynamoDB `alias-mail-aliases` (50), `alias-mail-hubs` (4), `alias-mail-sessions`, `alias-mail-shared`; S3 `alice-mail-app` (giao diện), `alice-mail-data` (token Google, khóa IdP `idp/private-key.pem`).

## Phần A. Trước ngày cắt (không ảnh hưởng người dùng)

1. **Hai alias còn lại:** xử lý `le.nhut@inapps.net` và `dev.test@inapps.net` (chưa qua ready). Không chạy lại `migrate --apply` (nó tạo lại alias đã xóa).
2. **Đóng băng:** báo 50 người dùng ngừng tạo, đổi, xóa alias ở hệ cũ từ giờ cắt; thay đổi sau thời điểm chuyển ở hệ cũ sẽ không sang app mới.
3. **Sao lưu:** snapshot RDS `mailalias`; xuất bốn bảng DynamoDB (PITR hoặc `aws dynamodb export-table-to-point-in-time`); sao chép `alice-mail-data` và `alice-mail-app` sang bucket lưu trữ riêng, đặc biệt `idp/private-key.pem` nếu sau này muốn làm SSO.
4. **Hạ TTL** bản ghi `alias-mail` trên Cloudflare xuống 300 giây trước một ngày.
5. **Chuẩn bị cấu hình mới (chưa áp dụng):**
   - `config.yaml`: `web.origin: https://alias-mail.inapps.net`.
   - `docker-compose.yml`: `web-static` `API_URL: "https://alias-mail.inapps.net"`; Caddy `SITE_ADDRESS` nhận cả `http://alias-mail.inapps.net` và `http://mailalias.inapps.technology` (ví dụ `"http://alias-mail.inapps.net, http://mailalias.inapps.technology"`). Giữ `gmail_push.oidc_audience` ở `mailalias.inapps.technology` để không phải đổi Pub/Sub.
   - nginx: vhost `alias-mail.inapps.net` (80 và 443) proxy giống `mailalias.conf`, gồm `location = /internal/gmail/push`; vhost `mailalias.inapps.technology` giữ `/internal/gmail/push` và đổi các đường còn lại thành `return 301 https://alias-mail.inapps.net$request_uri` (app kiểm Origin theo `web.origin`).

## Phần B. Cắt chuyển (cửa sổ bảo trì ngắn, khoảng 10 phút)

1. Hệ cũ vào chế độ chỉ đọc hoặc báo bảo trì (sửa Lambda hay trang tĩnh nếu có).
2. **Server:** áp cấu hình mới (mục A5), khởi động lại `api` và `worker`, chạy lại `web-static`, `nginx -t` rồi reload nginx và Caddy. Chưa có chứng chỉ cho `alias-mail.inapps.net` nên 443 chưa dùng được; vhost cổng 80 phục vụ `/.well-known/acme-challenge/`.
3. **Cloudflare:** đổi `alias-mail` từ CNAME `d1agice5gaaydt.cloudfront.net` thành bản ghi **A** `18.139.13.153` (không bật proxy cam nếu dùng http-01).
4. **Chứng chỉ:** khi DNS đã trỏ, cấp chứng chỉ:

```bash
docker exec odoo-erp-certbot-1 certbot certonly --webroot -w /var/www/certbot -d alias-mail.inapps.net
```

   Thêm khối `listen 443 ssl` với `ssl_certificate /etc/letsencrypt/live/alias-mail.inapps.net/...`, reload nginx. Trong khoảng DNS đã đổi nhưng chưa có chứng chỉ, HTTPS sẽ báo lỗi (khoảng 1 đến 3 phút).
5. **Kiểm:** đăng nhập thử vài alias và admin trên `https://alias-mail.inapps.net`; mở hộp thư; gửi và nhận thư thử; chờ Pub/Sub push (`/internal/gmail/push` vẫn ở `mailalias.inapps.technology`) và đồng bộ của worker; kiểm `/admin`.
6. **Cloudflare TTL** trả lại giá trị thường sau khi ổn định.

## Quay lại (nếu có sự cố trong cửa sổ)

- Cloudflare: đặt lại CNAME `alias-mail` về `d1agice5gaaydt.cloudfront.net` (TTL 300 giây, có hiệu lực trong vài phút). Hệ cũ chưa bị xóa nên chạy lại như cũ.
- Server: khôi phục `config.yaml` và `docker-compose.yml` từ bản sao lưu, restart `api` và `worker`.

## Phần C. Gỡ hệ cũ (sau 14 ngày ổn định)

Chỉ làm khi 14 ngày không còn lưu lượng thật vào Lambda (xem CloudWatch) và owner xác nhận:

1. **Google Admin:** gỡ gán hồ sơ SSO của OU `/cloud-identity-only`; hai tài khoản `.doc@` (`doc_account` của 2 alias): chuyển quyền sở hữu hoặc xuất dữ liệu Drive nếu cần, rồi xóa hoặc để nguyên (owner đã chấp nhận mất dữ liệu).
2. **AWS, theo thứ tự:** CloudFront `E3D6CFYBS9Z9LB` (tắt trước, đợi hoàn tất, rồi xóa) → API Gateway `os8a1p4hsb` → Lambda `alias-mail-lambda` (và log group, vai trò IAM riêng) → S3 `alice-mail-app` → S3 `alice-mail-data` (sau khi đã sao lưu khóa IdP) → bốn bảng DynamoDB `alias-mail-*` → chứng chỉ ACM của CloudFront (us-east-1) nếu không còn dùng.
3. **Không xóa:** dự án GCP, service account, hay ủy quyền domain-wide dùng chung (quyết định ban đầu: hai hệ dùng chung cùng dự án GCP và service account); nhóm, send-as và lịch Google mà app mới đang dùng; hub và các alias.
4. Xóa policy IAM tạm `mailalias-legacy-aliases-read` của vai trò `mailalias-production-ec2` nếu còn.

## Điều chưa xác minh

- Hệ cũ có người dùng hay tích hợp ngoài 50 tài khoản (liên kết cũ trong thư, ứng dụng khác gọi API) không.
- Cloudflare đang để proxy (cam) hay DNS only cho `mailalias.inapps.technology`; nếu bật proxy cho `alias-mail` thì chế độ SSL của Cloudflare phải là Full hoặc Full (strict).
- Hạn mức Let's Encrypt và hành vi renew cho tên mới (certbot của ERP chạy tự động theo chứng chỉ).
- Việc xóa `alias-mail-shared` làm mất chỉ mục "chia sẻ với tôi" của hệ cũ (đã quyết không chuyển, SRC-110).
