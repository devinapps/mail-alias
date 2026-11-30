# Cài đặt domain incard.biz cho app mới

Quyết định của owner (SRC-141#L18): vẫn chuyển 2 account incard.biz và hệ thống hỗ trợ domain incard.biz (thay SRC-54).

Mã không cần sửa: `company.allowed_domains` là danh sách ([config.schema.ts:92](../apps/api/src/common/config/config.schema.ts)), và kiểm DNS tự đọc domain của từng địa chỉ. Việc cần làm là cấu hình và Google Workspace. Bản nháp chưa chạy lần nào; mỗi bước đổi hạ tầng cần owner xác nhận.

## Điều kiện app đòi cho một domain

Alias ở domain khác chỉ qua ready khi (dns-readiness.ts, SPEC-3/R-28):
1. Domain có MX, và mọi MX là host `google.com` hoặc `googlemail.com`.
2. Domain có **đúng một** bản ghi TXT SPF (`v=spf1 ...`).
3. Mọi MX nhận thư gửi tới địa chỉ alias (alias là Google group nên domain phải thuộc Workspace).

Alias vẫn dùng hub `@inapps.net` (send-as và group tạo bằng Directory API). Vì vậy incard.biz phải nằm **trong cùng tổ chức Google Workspace** với inapps.net.

## Bước 1. Thêm incard.biz vào Google Workspace (Admin console, owner làm)

1. Admin console, **Account > Domains > Manage domains > Add a domain**.
2. Chọn **domain phụ (secondary domain)**, không chọn "domain alias" (group không nhận địa chỉ ở domain alias cho từng người dùng riêng). Nếu incard.biz đã là domain phụ hoặc domain alias thì ghi lại loại hiện có.
3. Xác minh quyền sở hữu: thêm bản ghi TXT Google đưa ra vào DNS của incard.biz (nhà cung cấp DNS của incard.biz, chưa xác minh được ở đâu).
4. Xác nhận trạng thái **Verified** và **Gmail activated**.

## Bước 2. DNS của incard.biz

| Bản ghi | Giá trị |
|---|---|
| MX | `1 smtp.google.com` (hoặc bộ cũ: 1 `aspmx.l.google.com`, 5 `alt1.aspmx.l.google.com`, 5 `alt2...`, 10 `alt3...`, 10 `alt4...`) |
| TXT (SPF) | `v=spf1 include:_spf.google.com ~all` — **chỉ một** bản ghi SPF; gộp nếu đang có dịch vụ khác gửi thư |
| TXT (DKIM) | tạo ở Admin console > Apps > Google Workspace > Gmail > Authenticate email, chọn incard.biz, **Start authentication** |
| TXT (DMARC, nên có) | `_dmarc` = `v=DMARC1; p=none; rua=mailto:<địa chỉ nhận báo cáo>` |

Nếu incard.biz đang nhận thư ở nơi khác (MX không phải Google), **đổi MX sẽ chuyển toàn bộ thư của domain** sang Google. Kiểm trước ai đang dùng thư incard.biz.

Kiểm:

```bash
dig +short MX incard.biz
dig +short TXT incard.biz
```

## Bước 3. Cấu hình app trên server

Trên `stg-code`, `/opt/mail-alias/config.yaml` (sao lưu trước):

```yaml
company:
  allowed_domains: [inapps.net, incard.biz]
```

Rồi khởi động lại api và worker (chạy trong `/opt/mail-alias`):

```bash
cp config.yaml config.yaml.bak-incard
docker compose restart api worker
```

`directory_admin` (`admin@inapps.net`), `service_account`, hub và `probe_mailboxes` giữ nguyên. Domain-wide delegation của service account áp cho cả tổ chức nên không cần thêm scope cho domain phụ; hộp thư probe (`@inapps.net`) gửi thử tới địa chỉ `@incard.biz` được.

## Bước 4. Chuyển 2 alias và kiểm

Địa chỉ: `tam.ho@incard.biz`, `dat.nguyen@incard.biz`.

1. Xem chúng đang có trong DB mới chưa (trước đó `migrate` không kiểm domain, nên có thể đã bị chép). Nếu có và đang `setup_incomplete`, bước 2 chỉ cần chạy lại kiểm ready (qua giao diện admin hoặc `migrate --apply`, idempotent theo địa chỉ; **tạo lại alias đã bị xóa** như dev.test@inapps.net đã xảy ra, nên chỉ chạy khi đã xác nhận danh sách).
2. Chưa có thì chạy `migrate --preview`, kiểm hai dòng này, rồi `migrate --apply` theo [migration-50-tai-khoan.md](migration-50-tai-khoan.md) (dừng worker trước, như bài học đã ghi).
3. Kiểm từng alias: trạng thái `enabled`, đăng nhập app, gửi thư thử vào địa chỉ `@incard.biz` và gửi ra từ nó (From là địa chỉ incard.biz), kiểm hộp thư.
4. Tạo thử một alias mới `@incard.biz` trong admin: kỳ vọng không còn `domain_not_allowed`.

## Lỗi thường gặp

| Triệu chứng | Nguyên nhân |
|---|---|
| `no_mx` / `mx_not_google` | MX chưa đặt hoặc chưa trỏ Google |
| `spf_count` (0 hoặc ≥2) | thiếu SPF hoặc có hai bản ghi SPF |
| `mx_rejects_alias` | domain chưa Verified/Gmail activated trong Workspace, hoặc group chưa tạo |
| Tạo group hoặc send-as lỗi từ Google | domain chưa là domain phụ trong cùng tổ chức |
| Thư gửi ra vào spam | DKIM/DMARC chưa bật |

## Chưa xác minh

- incard.biz hiện có là domain trong Workspace của InApps chưa, loại nào, và DNS ở đâu.
- Ai đang dùng thư incard.biz hiện tại (ảnh hưởng khi đổi MX).
- Google có giới hạn số domain và số group theo gói Workspace đang dùng không.
- Hai alias đã có trong DB mới hay chưa (file `/tmp/migrated-aliases-20261130.txt` có cả hai, chưa đối chiếu được với RDS).
