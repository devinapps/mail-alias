---
id: SRC-23
title: Owner answers 2026-10-28 DSN-1 revision 0.1.1
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-10-28
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-28
approved_hash: sha256:379608de5f4ec20fe4f76e98
---
Owner answers, DSN-1 revision 0.1.1 after review of PLAN-1 TK-45, 2026-10-28 (owner: HoaNguyen)

Q1: Kéo ảnh ECR: role EC2 cần thêm quyền đọc ECR (ecr:GetAuthorizationToken trên "*", ecr:BatchGetImage và ecr:GetDownloadUrlForLayer trên kho ảnh của môi trường), vì DEC-09 quyết định triển khai bằng build, push ECR, rồi deploy qua SSM và `docker pull` trên EC2 chỉ dùng được role của instance. (RZ-92 hiện chỉ cho RDS, SSM, SES, log.)
Q2: Đọc kết quả lệnh SSM: role OIDC của GitHub cần thêm ssm:GetCommandInvocation, nếu không workflow chỉ gửi lệnh được, không đọc được kết quả để dừng chuỗi khi một bước lỗi (SPEC-4/R-02, API-92). (RZ-92 hiện chỉ cho ECR push và ssm:SendCommand.)
Q3: Cách đăng nhập cơ sở dữ liệu: mật khẩu của hai role DB (api và dọn audit) lấy từ SSM Parameter Store, khớp DSN-1/DM-12 và DM-37; bỏ rds-db:connect (đăng nhập bằng IAM) mà TK-45 đã tự thêm vì DSN-1 không nêu.

A: đồng ý bản sửa DSN-1 0.1.1 (cho cả ba điểm Q1, Q2, Q3)
