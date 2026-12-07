---
id: SRC-138
title: Mockup SPEC-6: bề rộng và style trang quản trị
version: 1.0.0
status: approved
owner: HoaNguyen
kind: mockup
received: 2026-11-30
from: Claude
supersedes:
approved_by: HoaNguyen
approved_at: 2026-12-01
approved_hash: sha256:98da4adc1d4ec4ae0c6a1ac3
---
Mockup giao diện quản trị (SPEC-6) theo yêu cầu bề rộng và style (SRC-137#L22). Bố cục chung áp dụng cho mọi trang quản trị; ba trang dưới là mẫu, các trang Nâng cấp alias, Thông báo, Đối soát và các popup theo cùng khung (SRC-137#L30, SRC-137#L34).

Hiện trạng (ảnh chụp e2e mock, 2026-11-30): nội dung tối đa 1200px canh trái, ở 1920 trống ~600px bên phải (code:apps/web/src/admin/admin-layout.css#L5); nút "Tạo alias" và "Tạo admin" rải giữa và xa phải thanh công cụ (code:apps/web/src/admin/accounts/AccountsPage.tsx#L103); bảng, form và câu rỗng nằm thẳng trên nền page, không trong thẻ surface như SRC-78#L55 yêu cầu.

## Màn hình: Tài khoản (SPEC-6/F-01, SPEC-6/F-02, SPEC-6/F-06)
- nav: Tài khoản, Hub, Nhật ký audit (SPEC-6/R-01)
- row:
  - title: Tài khoản (SPEC-6/R-01)
  - button: Tạo alias (SPEC-6/R-04)
  - button: Tạo admin (SPEC-6/R-13)
- section: Thẻ danh sách (SRC-78#L55)
  - row:
    - field: Lọc theo địa chỉ hoặc tên hiển thị (code:apps/web/src/admin/accounts/AccountsPage.tsx#L106)
    - button: Lọc (code:apps/web/src/admin/accounts/AccountsPage.tsx#L109)
  - table: Địa chỉ, Tên hiển thị, Hub, Vai trò, Trạng thái, Thao tác (SPEC-6/R-03)
- loading: skeleton năm dòng trong thẻ (SPEC-6/R-02)
- empty: "Không có tài khoản nào." canh giữa trong thẻ, không nút (SPEC-6/R-02)
- error: banner lỗi trên thẻ, có nút Thử lại (SPEC-6/R-02)
- long: địa chỉ dài xuống dòng, không cuộn ngang trang (SPEC-6/R-06)
- layout: tiêu đề và hai nút chính cùng một hàng, nút canh phải; nội dung chiếm hết cột nội dung, tối đa 1440px, canh giữa khi màn rộng hơn (SRC-137#L28, SRC-137#L29, SRC-137#L34)

## Màn hình: Hub (SPEC-6/F-04, SPEC-6/F-09)
- nav: Tài khoản, Hub, Nhật ký audit (SPEC-6/R-01)
- row:
  - title: Hub (SPEC-6/R-01)
  - button: Kiểm delegation (SPEC-6/R-18)
- section: Thêm hub (SRC-78#L55)
  - row:
    - field: Địa chỉ hub, rộng tối đa 480px (SPEC-6/R-10)
    - button: Thêm hub (SPEC-6/R-10)
- section: Danh sách hub (SRC-78#L55)
  - table: Địa chỉ hub, Trạng thái, Tải, Thao tác (code:apps/web/src/admin/hubs/HubsPage.tsx#L80)
- empty: "Chưa có hub nào." canh giữa trong thẻ danh sách (code:apps/web/src/i18n/vi.ts#L88)
- layout: "Kiểm delegation" lên hàng tiêu đề, canh phải (SRC-137#L29, SRC-137#L34)

## Màn hình: Nhật ký audit (SPEC-6/F-03)
- nav: Tài khoản, Hub, Nhật ký audit (SPEC-6/R-01)
- title: Nhật ký audit (SPEC-6/R-01)
- section: Thẻ nhật ký (SRC-78#L55)
  - row:
    - field: Tài khoản (SPEC-6/R-05)
    - field: Từ ngày (SPEC-6/R-05)
    - field: Đến ngày (SPEC-6/R-05)
    - button: Lọc (SPEC-6/R-05)
  - table: Thời điểm, Người làm, Đối tượng, Hành động, Kết quả, IP nguồn (code:apps/web/src/admin/AuditPage.tsx#L120)
- loading: skeleton trong thẻ (SPEC-6/R-05)
- empty: "Không có bản ghi nào." canh giữa trong thẻ (SPEC-6/R-05)
- error: banner "Không tải được nhật ký audit. Hãy thử lại." có nút Thử lại (SPEC-6/R-05)
