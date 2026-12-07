---
id: SRC-156
title: Design ref Mail Alias 1.5 hướng B thân thiện
version: 1.0.0
status: approved
owner: HoaNguyen
kind: design-ref
received: 2026-12-07
from: Claude
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-07
approved_hash: sha256:97654f811ec6e527ef57c903
---
Design hi-fi hướng B "Thân thiện" của Mail Alias do owner duyệt (bảng màu dịu, light và dark). Ghim vân tay khung và CSS ở bề rộng 1280 để mockup trỏ pattern và máy kiểm D03/D04 đối chiếu.

## Cấu hình

- url: http://127.0.0.1:5174/design-ref/ui-1-5/mockup-b.html
- assets: design-ref/ui-1-5/assets
- setup: design-ref/ui-1-5/setup-mail.js
- widths: w1280
- theme: light
- source: 8219040959d5b26e (tải 2026-12-07)

## Màn hình: Hộp thư

- region topbar: #mail .topbar · w1280 fp=0953a4afc0dfb7b9 css=8241ed7095ab1bc9
- region sidebar: #mail .side · w1280 fp=453ddb9a59e367d8 css=e612f61d38e2313a
- region compose-button: #mail .compose · w1280 fp=10d666ad6f76d56a css=7556b8551b27fa32
- region thread-card: #mail .list .card · w1280 fp=5763117de130a9c8 css=164e61926139001b
- region reading-empty: #mail .reading · w1280 fp=daa0f46059f42c18 css=ac079f976aa6b2d4

## Màn hình: Quản trị

- setup: design-ref/ui-1-5/setup-admin.js
- region admin-form: #admin .form · w1280 fp=f57fbeacdf5c55a2 css=057b502632f52d98
- region admin-table-card: #admin .content > .card:last-child | khung · w1280 fp=60ed9de448564541 css=7329c47632bfead1
- region status-badge: #admin .badge.ok · w1280 fp=c2d64f2cb57f355f css=cb59edc19d7a077f

## Màn hình: Di động

- setup: design-ref/ui-1-5/setup-mobile.js
- region bottom-nav: #mobile .phone:first-child .bnav · w1280 fp=a845c69aa897b4af css=c1de57c6301b876a
- region fab: #mobile .phone:first-child .fab · w1280 fp=4105a88fc327d6fc css=dcb49c94c09f8cf4
- region undo-toast: #mobile .phone:first-child .toast · w1280 fp=cafb6d24a2739564 css=2f7d472270b7604c
