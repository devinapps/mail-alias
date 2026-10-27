---
id: SRC-2
title: Owner answers 2026-10-27 project setup
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-10-27
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-27
approved_hash: sha256:7bea64663ec9e697a534e92f
---
Owner answers, project setup, 2026-10-27 (owner: HoaNguyen)

Q1: Owner: tên người duyệt là gì (để điền vào `owner`)?
A1: Hoa Nguyen

Q2: Sản phẩm: chọn một trong hai, hoặc mô tả theo ý bạn. (a) Quản lý alias Gmail dạng `user+tag@gmail.com`, kèm lọc và nhãn. Không cần quyền admin. Đây là lựa chọn tôi đề xuất. (b) Tạo alias cho domain Google Workspace qua Admin SDK. Cần quyền admin. Nếu bạn có tài liệu yêu cầu hoặc mô tả sẵn, cứ dán nguyên văn.
A2: đã có source cũ, tôi sẽ đưa path tham khảo
A2 (path đính kèm): /Users/honda/InApps/projects/inapps-alias-mail/

Q3: Stack: tôi đề xuất Next.js với TypeScript và pnpm, đăng nhập bằng Google OAuth. Cách này khớp với Node/pnpm đã có và tích hợp Gmail API dễ nhất. Bạn có muốn stack khác không?
A3: theo đề xuất

Q4: Bạn xác nhận chạy project flow, risk cao, theo 4 đề xuất bên dưới chứ? (1. Nạp nguồn: copy nguyên văn SRC-1 từ repo cũ vào repo mới bằng `skyline new SRC --file`, ở trạng thái draft cho đến khi bạn duyệt; chưa nạp SRC-2 đến SRC-5. 2. Chỉnh lại đề xuất stack: Next.js + TypeScript + pnpm vẫn dùng được, nhưng đăng nhập bằng Google OAuth sai với yêu cầu vì alias đăng nhập bằng địa chỉ alias và mật khẩu riêng còn app là nhà cung cấp danh tính; hosting và backend (giữ AWS hay đổi) là quyết định của bạn, tôi sẽ lập bảng so sánh trong bước DSN sau SPEC thay vì chốt ngay. 3. Phạm vi vòng đầu: viết BRIEF rồi SPEC outline cho cả 8 module để có bức tranh và ước lượng, sau đó `detail` trước module Accounts & Admin. 4. Hạ tầng test: khai `tests` trong config sau khi chốt stack ở bước DSN.)
A4: Xác nhận project flow, risk high. Làm theo cả 4 đề xuất của bạn.
