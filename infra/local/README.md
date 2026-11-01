# Chạy ở máy local

Cần Node 24, pnpm và Docker. Chạy từ gốc repo.

```bash
pnpm install
pnpm local:up       # PostgreSQL (127.0.0.1:55432) và DynamoDB Local (127.0.0.1:8000)
pnpm local:setup    # build api, chạy migration, nạp dữ liệu mẫu (chạy lại được)
pnpm local:ssm      # SSM giả ở http://127.0.0.1:4311, cấp khóa ký thư cho api (terminal 1)
pnpm local:api      # api ở http://127.0.0.1:4310 (terminal 2)
pnpm local:web      # web ở http://localhost:5173, /api đi tới api (terminal 3)
```

Mở http://localhost:5173. Tài khoản thử (chỉ có ở local):

| Địa chỉ | Mật khẩu | Vai trò |
| --- | --- | --- |
| an@example.test | Cu#12345 | alias |
| qt@example.test | Admin#12345 | admin (vào `/admin`, `/admin/audit`) |
| tam@example.test | Tam#12345 | alias, bắt buộc đổi mật khẩu |

Dừng: `pnpm local:down` (thêm `-v` vào lệnh `docker compose` để xóa cả dữ liệu PostgreSQL).

## Thử luồng chuyển tài khoản từ app cũ

`pnpm local:setup` cũng tạo bảng `alias-mail-aliases` trong DynamoDB Local với ba bản ghi theo hình dạng app cũ
(`cu1@example.test`, `cu2@example.test` mật khẩu `Old1234!`, và admin `qtcu@example.test`).

```bash
export DATABASE_URL=postgres://mailalias:local-only@127.0.0.1:55432/mailalias
export LEGACY_AWS_REGION=ap-southeast-1 LEGACY_DYNAMODB_ENDPOINT=http://127.0.0.1:8000
export AWS_ACCESS_KEY_ID=local AWS_SECRET_ACCESS_KEY=local
node apps/api/dist/ops-cli/main.js hash-format-report
node apps/api/dist/ops-cli/main.js migrate-accounts --prepare
node apps/api/dist/ops-cli/main.js migrate-accounts --apply
```

Sau đó đăng nhập `cu1@example.test` bằng `Old1234!`; băm bcrypt được nâng thành Argon2id.

## Lưu ý

- Cổng api là 4310 vì 3000 và 3100 hay bị dev server khác giữ. Đổi ở `local:api` trong `package.json` và `server.proxy` trong `apps/web/vite.config.ts`.
- Cookie phiên có thuộc tính `Secure`. Chrome và Firefox vẫn nhận trên `http://localhost`; Safari thì không, hãy dùng Chrome.
- `local:api` đặt `AWS_ENDPOINT_URL_SSM` trỏ tới SSM giả (`infra/local/fake-ssm.mjs`) vì api bắt buộc đọc khóa ký thư (Undo và link tải) từ SSM lúc khởi động, không có đường lùi về khóa ngẫu nhiên. Thiếu `local:ssm` thì api thoát mã 1 và nêu tên khóa `mail.signing_key_param`.
- Chưa có mail thật: Gmail, SES, Google chưa nối ở local, nên các màn hình hộp thư chưa dùng được.
- Mật khẩu và địa chỉ ở đây là giá trị thử, không dùng cho staging hay production.
