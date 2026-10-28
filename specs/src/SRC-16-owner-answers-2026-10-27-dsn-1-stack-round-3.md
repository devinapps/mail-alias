---
id: SRC-16
title: Owner answers 2026-10-27 DSN-1 stack round 3
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-10-27
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-28
approved_hash: sha256:e84f6d1c2c047688f36dc195
---
Owner answers, DSN-1 stack decisions round 3 (EC2), 2026-10-27 (owner: HoaNguyen)

Q1: Cơ sở dữ liệu PostgreSQL: (a) Đề xuất: Amazon RDS, sao lưu tự động và khôi phục có sẵn (SPEC-4/R-07); (b) Postgres trong container trên cùng EC2, rẻ hơn, tự làm sao lưu.
Q2: Việc định kỳ: cron trong một container worker trên EC2; lượt lỡ khi khởi động lại được chạy bù lúc khởi động.
Q3: Tệp tạm: đĩa EC2; backend cấp link tải ký có hạn 5 phút; việc định kỳ mỗi 10 phút xóa bản tạm quá 1 giờ (SPEC-3/N-04, N-05).
Q4: HTTPS: một container Caddy tự cấp chứng chỉ, không cần ALB.
Q5: Triển khai: GitHub Actions build image, đẩy lên ECR, chạy lệnh cập nhật trên EC2 qua SSM; không SSH key, không key dài hạn (SRC-1#L325); staging và production là hai EC2 riêng (K-30).
Q6: Bí mật: SSM Parameter Store (đề xuất) hoặc Secrets Manager.
Q7: Gọi Google API không key (K-05): role IAM của EC2, đổi sang danh tính Google qua Workload Identity Federation.
Q8: D2 backend NestJS; D3 frontend React + Vite phục vụ tĩnh qua Caddy; D10 test Vitest, Testcontainers, Playwright.
Rủi ro đã nêu: một EC2 mỗi môi trường; SPEC-4/R-10 99,5 % (khoảng 3,6 giờ ngừng mỗi tháng); giảm thiểu bằng tự khôi phục instance và cảnh báo health check.

A8: D2, D3, D10 : đồng ý theo đề xuất
A1-7: 1 đến 7 theo đề xuất
