---
id: SRC-20
title: Owner answers 2026-10-27 DSN-1 side questions
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-10-27
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-28
approved_hash: sha256:3da207097c1b025fa7c11031
---
Owner answers, DSN-1 side questions after design fixes, 2026-10-27 (owner: HoaNguyen)

Q1: Lỗi 5xx đơn lẻ của Gmail trên đường request có tính là một sự cố hub không? (SPEC-4/R-11 chưa nói; DSN-1 đang tính khi vẫn lỗi sau khi thử lại)
Q2: Admin mở khóa tài khoản (API-08) có đặt lại bộ đếm lần sai không? (SPEC-1/R-12 chưa nói; DSN-1 đang không nói)
Q3: Khi chuyển hub, có cần tránh tính trùng một alias vào tải của hub (giữ chỗ move_source cộng với tải Google) không? (DSN-1 RZ-25 đang đếm cả hai nên hub tạm hiện ít hơn một chỗ trống)

A1: Lỗi 5xx đơn lẻ của Gmail : không
A2: Mở khóa tài khoản bởi admin : không
A3: Chuyển hub: ko cần tính
