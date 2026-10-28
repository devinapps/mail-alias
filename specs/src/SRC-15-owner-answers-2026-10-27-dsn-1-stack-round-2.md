---
id: SRC-15
title: Owner answers 2026-10-27 DSN-1 stack round 2
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-10-27
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-28
approved_hash: sha256:9591a4ce99ec17e885ad13db
---
Owner answers, DSN-1 stack decisions round 2, 2026-10-27 (owner: HoaNguyen)

Đã chốt ở SRC-14: hosting trên AWS (D1), chỉ mục metadata mail cập nhật bằng Gmail push (D5), mã ở https://github.com/devinapps/mail-alias (D9). Vòng này chọn các phần AWS thay cho đề xuất Google Cloud trước, và hỏi lại D2, D3, D10 chưa có trả lời. Trả lời "theo đề xuất" hoặc ghi số câu muốn đổi.

- **E1 Chạy backend trên AWS**:
  (a) ECS Fargate sau Application Load Balancer (đề xuất). Ưu: không giới hạn 6 MB của Lambda nên đính kèm 25 MB (SPEC-3/N-03) gửi bằng stream mà không phải chia phần (K-10); không khởi động lạnh, giúp p95 mở thư ≤ 1 s (SPEC-3/N-02); nhận Gmail push (D5) như một endpoint thường. Nhược: chạy liên tục nên tốn hơn Lambda ở tải thấp (5 hub, 60 alias, K-37).
  (b) Lambda sau API Gateway như app cũ. Ưu: quen thuộc, rẻ ở tải thấp. Nhược: request tối đa 6 MB nên mọi đính kèm phải upload qua S3 trước (K-10); khởi động lạnh ảnh hưởng p95.
  (c) App Runner. Ưu: đơn giản hơn ECS. Nhược: ít tùy chọn mạng và quan sát hơn, khó chia sẻ hạ tầng với dịch vụ khác (SRC-14 D1).
- **E2 Gọi Google API không key (K-05)**: backend dùng role IAM của AWS, đổi sang danh tính Google qua Workload Identity Federation và ký JWT delegation bằng IAM Credentials, không file key service account (đề xuất; cách app cũ đã chạy được, code:/Users/honda/InApps/projects/inapps-alias-mail/lambda/gcp_wif_config.json). Lựa chọn khác: file key service account trong Secrets Manager (trái K-05).
- **E3 Cơ sở dữ liệu (thay D4)**:
  (a) PostgreSQL trên Amazon RDS (đề xuất). Ưu: giao dịch có khóa và unique cho SPEC-2 (SRC-12#L26, SRC-10#L29), truy vấn nhiều chiều cho bản ghi sở hữu và trạng thái từng alias ở SPEC-3; chi phí cố định thấp ở tải hiện tại. Nhược: tự chọn cỡ instance.
  (b) Aurora PostgreSQL Serverless v2. Ưu: tự co giãn. Nhược: đắt hơn ở tải nhỏ.
  (c) DynamoDB như app cũ. Nhược: khó làm khóa nhiều dòng, unique và truy vấn nhiều chiều mà SPEC-2, SPEC-3 cần.
- **E4 Việc định kỳ (thay D6)**: EventBridge Scheduler gọi tác vụ nội bộ qua hàng đợi SQS, worker trong cùng dịch vụ ECS xử lý, có thử lại và hàng lỗi riêng (đề xuất). Lựa chọn khác: hẹn giờ trong tiến trình (lượt chạy bị lỡ khi task khởi động lại).
- **E5 Tệp tạm (thay D7; K-31, SPEC-3/N-04 ≤ 5 phút, N-05 ≤ 1 giờ)**: S3 bucket riêng mỗi môi trường, link tải presigned hạn 5 phút; vì vòng đời S3 chỉ xóa theo ngày, một việc định kỳ (E4) xóa bản tạm quá 1 giờ, vòng đời S3 1 ngày làm lưới an toàn (đề xuất).
- **E6 Bí mật (thay D8; K-30)**: AWS Secrets Manager theo môi trường (đề xuất). Lựa chọn khác: SSM Parameter Store SecureString (rẻ hơn, không tự xoay vòng).
- **E7 Gmail push (D5) từ Google sang AWS**: Pub/Sub push subscription gọi endpoint HTTPS của backend, xác thực bằng OIDC token của Pub/Sub; đồng bộ bù định kỳ qua E4 bắt thư lỡ (đề xuất).
- **E8 CI/CD (D9)**: GitHub Actions triển khai sang AWS bằng OIDC của GitHub, không key dài hạn (SRC-1#L325), hai môi trường staging và production (K-30) (đề xuất).
- **D2 (hỏi lại) Backend framework**: NestJS (đề xuất: guard và validation sẵn, khớp ma trận quyền; skill audit-code đối chiếu quyền endpoint NestJS) hoặc Fastify (nhẹ, tự dựng guard).
- **D3 (hỏi lại) Frontend**: React SPA dựng bằng Vite, phục vụ tĩnh qua S3 và CloudFront (đề xuất; SRC-3#L22 cho phép không dùng Next.js) hoặc Next.js (thêm một runtime server).
- **D10 (hỏi lại) Bộ test**: Vitest cho unit và integration, Testcontainers cho PostgreSQL thật, Playwright cho e2e ở cấu hình 1280 px Chromium khi chạy theo task (đề xuất). Lệnh: `pnpm typecheck`, `pnpm test:unit`, `pnpm test:e2e {file} --project=w1280`, `pnpm test:e2e`.

A: dịch vụ cũng ít người xài nên host trên EC2 cho dễ ( docker ) càng khoẻ
