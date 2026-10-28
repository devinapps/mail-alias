---
id: SRC-14
title: Owner answers 2026-10-27 DSN-1 stack round 1
version: 1.0.0
status: approved
owner: HoaNguyen
kind: owner-answers
received: 2026-10-27
from: HoaNguyen
supersedes:
approved_by: HoaNguyen
approved_at: 2026-10-28
approved_hash: sha256:a71d4d1b5e9c288040d70246
---
Owner answers, DSN-1 stack decisions round 1, 2026-10-27 (owner: HoaNguyen)

K-32 (BRIEF-1) yêu cầu chọn frontend, backend và hosting qua so sánh trong DSN. Đã chốt sẵn: TypeScript và pnpm (SRC-2#L25), không bắt buộc Next.js (SRC-3#L22), làm mới, không dùng lại mã cũ (SRC-5#L18). Mỗi câu kèm lựa chọn, ưu nhược và đề xuất có nguồn. Trả lời "theo đề xuất" hoặc ghi số câu muốn đổi.

- **D1 Hosting backend**:
  (a) Google Cloud Run (đề xuất). Ưu: chạy trong Google Cloud nên gọi Google API không cần key và không cần federation, khớp K-05 (delegation không key); request tới 32 MB, giảm việc chia phần của K-10; staging đã có Google Cloud project (K-36). Nhược: team quen AWS từ app cũ.
  (b) AWS Lambda như app cũ. Ưu: quen thuộc. Nhược: request 6 MB (K-10) buộc chia phần mọi đính kèm; phải federation từ AWS sang Google cho K-05; hai đám mây cho một app.
  (c) Một VM hoặc container tự quản. Ưu: không giới hạn request. Nhược: tự lo scale, vá lỗi, sẵn sàng 99,5 % (SPEC-4/R-10).
- **D2 Backend framework (TypeScript, SRC-2#L25)**:
  (a) NestJS (đề xuất). Ưu: module, guard và DTO validation sẵn, khớp ma trận quyền của bốn SPEC; skill audit-code của Skyline đối chiếu quyền endpoint NestJS với ma trận quyền. Nhược: nặng hơn, khởi động lạnh lâu hơn.
  (b) Fastify. Ưu: nhẹ, nhanh. Nhược: tự dựng guard và validation.
- **D3 Frontend**:
  (a) React SPA dựng bằng Vite, phục vụ tĩnh qua CDN (đề xuất). Ưu: app sau đăng nhập không cần SEO hay render phía server; tách khỏi backend nên dễ đặt CSP chặt; SRC-3#L22 cho phép không dùng Next.js. Nhược: tải lần đầu phụ thuộc kích thước bundle.
  (b) Next.js. Ưu: đề xuất ban đầu ở SRC-2#L25. Nhược: thêm một runtime server và cookie giữa hai lớp mà app này không cần.
- **D4 Cơ sở dữ liệu**:
  (a) PostgreSQL trên Cloud SQL (đề xuất). Ưu: SPEC-2 cần giao dịch có khóa cho giữ chỗ hub và admin cuối cùng (SRC-12#L26, SRC-10#L29); SPEC-3 cần bản ghi sở hữu và trạng thái từng alias trên từng thư, truy vấn theo nhiều chiều; ràng buộc unique cho địa chỉ. Nhược: phải quản migration, chi phí instance chạy liên tục.
  (b) Firestore. Ưu: serverless, không instance. Nhược: giao dịch và truy vấn nhiều chiều hạn chế; khó làm khóa và unique.
- **D5 Tải mail nhanh (SPEC-3/N-01, N-02; SRC-3#L22 "load content email khá lâu")**:
  (a) App giữ chỉ mục metadata thư (người gửi, tiêu đề, thời gian, alias sở hữu, trạng thái) trong cơ sở dữ liệu, cập nhật qua Gmail push (watch qua Pub/Sub) và đồng bộ bù định kỳ; danh sách đọc từ chỉ mục, nội dung thư lấy từ Gmail khi mở (đề xuất). Ưu: danh sách không gọi Gmail; K-31 cho phép app lưu chỉ mục. Nhược: phải xử lý đồng bộ và trễ của push.
  (b) Mọi lần mở danh sách gọi thẳng Gmail rồi lọc theo alias. Ưu: đơn giản. Nhược: chính là cách làm chậm của app cũ; lọc 30 alias trong một hub tốn nhiều lệnh gọi.
- **D6 Việc định kỳ (health check 15 phút SPEC-4/R-12, đối soát 02:00 SPEC-2/R-14, dọn audit và tệp tạm)**:
  (a) Cloud Scheduler gọi endpoint nội bộ có xác thực, việc dài chạy qua Cloud Tasks (đề xuất). Ưu: có lịch sử chạy, thử lại sẵn. Nhược: thêm hai dịch vụ.
  (b) Hẹn giờ trong tiến trình backend. Nhược: Cloud Run có thể tắt instance, lượt chạy bị lỡ.
- **D7 Tệp tạm (K-31; SPEC-3/N-04, N-05)**: Cloud Storage một bucket riêng mỗi môi trường, vòng đời tự xóa sau 1 giờ, link tải ký có hạn 5 phút (đề xuất). Lựa chọn khác: bộ nhớ của instance (mất khi instance tắt, không chia sẻ giữa instance).
- **D8 Bí mật (K-30)**: Google Secret Manager theo môi trường (đề xuất, cùng đám mây với D1). Lựa chọn khác: biến môi trường của Cloud Run (lộ trong cấu hình triển khai).
- **D9 Nơi chứa mã và CI/CD (SPEC-4/R-02 pipeline tự động)**: repo chưa có remote.
  (a) GitHub và GitHub Actions, triển khai sang Google Cloud bằng Workload Identity Federation, không key dài hạn (đề xuất; khớp SRC-1#L325 "no long-lived personal access keys").
  (b) Cloud Source / Cloud Build. Nhược: ít phổ biến, tích hợp review kém hơn.
  Cần anh/chị cho biết tổ chức GitHub hay nơi chứa mã nếu chọn (a).
- **D10 Bộ test (cần khai `tests` trong .skyline/config.json)**: Vitest cho unit và integration, Testcontainers cho PostgreSQL thật, Playwright cho e2e ở một cấu hình 1280 px Chromium khi chạy theo task (đề xuất). Lệnh dự kiến: `pnpm typecheck`, `pnpm test:unit`, `pnpm test:e2e {file} --project=w1280`, `pnpm test:e2e`.

A:
D1: vẫn AWS cho tập trung hạ tầng và share với các dịch vụ khác.
D5 : đồng ý
D9. : https://github.com/devinapps/mail-alias
