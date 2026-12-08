---
id: SRC-161
title: Owner answers 2026-12-08 sua SPEC-5 AC-28 dong thu o 1280
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-12-08
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-08
approved_hash: sha256:a9a2e7e6bb4b363416bf288d
---
Owner answers 2026-12-08 sửa SPEC-5/AC-28: dòng thư ở 1280 không còn chỗ cho snippet (owner: HoaNguyen)

Q1 (AC-28 ở 1280): Ở 1280 khi hội thoại đang mở, cột danh sách 380px chỉ chừa khoảng 62px cho "tiêu đề – snippet" (dòng thư rộng 324px; avatar 44px, chấm 6px, người gửi khoảng 78px, thời gian khoảng 58px, nút thao tác khoảng 30px, năm khoảng cách 8px). Tiêu đề của AC-28 ("Re: Kiem tra thu den", khoảng 150px) dài hơn chỗ đó nên snippet nằm hoàn toàn ngoài vùng nhìn thấy; AC-28 đòi bấm vào snippet nên không thực hiện được ở WebKit (CI: SPEC-5/AC-28 hết thời gian chờ). Dòng một hàng đã chốt ở SRC-157 A11. Ba hướng: 1 nút thao tác đè lên vùng thời gian (thêm khoảng 38px, không đủ cho AC-28, và bấm vào thời gian có thể trúng nút "Chuyển vào Trash", trái R-11); 2 sửa AC-28 thành bấm vào phần nhìn thấy của dòng; 3 đổi bố cục thành hai dòng như mockup (trái A11).
A1: 2. Sửa AC-28: revision của SPEC-5 sửa AC-28 thành bấm vào phần nhìn thấy của dòng "tiêu đề – snippet" thay cho bấm vào snippet; đổi test theo. R-11 giữ nguyên (bấm bất kỳ chỗ nào của dòng mở hội thoại).
