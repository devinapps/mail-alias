-- Migration 0045: chuyển hộp thư nhân viên thành alias (DSN-1/DM-48, RZ-39, API-51; PLAN-3/TK-45).
-- Chỉ thêm, không sửa hay xóa gì đã có (DSN-1/RZ-79).
-- DM-48 nêu unique index một phần trên employee_address "khi deleted_at IS NULL và job chưa kết thúc"; điều kiện job chưa kết thúc nằm ở bảng
-- admin_job nên index một phần không diễn đạt được. Không tạo: khóa theo địa chỉ (RZ-25 bước 1, RZ-39) đã từ chối lần chuyển đổi thứ hai 409.

ALTER TYPE admin_job_kind ADD VALUE IF NOT EXISTS 'convert';

CREATE TABLE conversion (
  job_id uuid PRIMARY KEY,
  employee_address text NOT NULL,
  -- SPEC-2/R-18: `<local>.old-<yyyymmdd>@<domain>` (thêm -2, -3... khi trùng), chốt một lần, thử lại dùng đúng tên này.
  renamed_address text NULL,
  -- NULL cho tới khi tài khoản alias được tạo.
  account_id uuid NULL,
  hub_holds boolean NOT NULL DEFAULT false,
  copy_verified boolean NOT NULL DEFAULT false,
  deleted_at timestamptz NULL,
  CONSTRAINT conversion_job_id_fkey FOREIGN KEY (job_id) REFERENCES admin_job (id) ON DELETE CASCADE,
  CONSTRAINT conversion_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE SET NULL
);

CREATE INDEX conversion_employee_address_idx ON conversion (lower(employee_address));
CREATE INDEX conversion_account_id_idx ON conversion (account_id);
