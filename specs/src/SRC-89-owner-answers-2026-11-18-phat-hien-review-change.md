---
id: SRC-89
title: Owner answers 2026-11-18: phát hiện review change SRC-87
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-11-18
from: owner
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-18
approved_hash: sha256:d0d7fcad02715d0a5f695c25
---
Trả lời các phát hiện review của bộ revision SRC-87 (SPEC-5 1.5.0, SPEC-8 0.3.0, DSN-2 0.2.0).

Q1. Nút "Mở" của file đính kèm lời mời có thể trỏ tới bất kỳ link nào. Giới hạn thế nào?
A1. Chỉ host Google: chỉ nhận https với host đúng drive.google.com hoặc docs.google.com, giống cách R-17 lọc link Meet; link khác bị bỏ, không hiện thẻ. Tên file hiển thị dạng văn bản thuần theo R-16.

Q2. Tìm link Meet trong Địa điểm/Mô tả: mã trần trong văn bản có thể thành nút Join giả, và chưa nói nguồn nào thắng. Chốt thế nào?
A2. Chỉ link đầy đủ: trong văn bản chỉ nhận link https://meet.google.com/<mã>, không nhận mã trần; Địa điểm thắng Mô tả; Meet từ văn bản vẫn có dấu cuộc họp trên lưới, vẫn có ghi chú cho vào, và ẩn nút "Thêm Meet" của người tổ chức.

Q3. Danh sách file đính kèm dựa vào thuộc tính ATTACH trong invite.ics, chưa kiểm trên thư thật của Google. Kiểm lúc nào?
A3. Kiểm trước khi duyệt: owner gửi một lời mời thật có Meet và file Drive tới một alias trên hub thử nghiệm; Claude đọc invite.ics và ghi kết quả thành SRC trước khi owner duyệt DSN-2.

Q4. Mở thư mời trước khi sự kiện được đồng bộ vào lịch: khu Đính kèm của email xử lý thế nào?
A4. Chỉ hiện khi đã có: không tự đồng bộ khi mở thư; chỉ hiện file của sự kiện đã có trên lịch, đã hủy thì không hiện; đính kèm thật của thư xếp trước, file trùng tên và link chỉ hiện một lần.
