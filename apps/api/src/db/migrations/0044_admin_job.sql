-- Migration 0044: kết quả job hàng loạt của admin (DSN-1/API-48; PLAN-3/TK-39, PLAN-3 mục Notes: DSN-1 mục 3 không có bảng, tên do task chọn).
-- Chỉ thêm, không sửa hay xóa gì đã có (DSN-1/RZ-79). Enum để thêm kind sau này (retire, ...) bằng ALTER TYPE ... ADD VALUE.

CREATE TYPE admin_job_kind AS ENUM ('move');
CREATE TYPE admin_job_status AS ENUM ('running', 'done');
CREATE TYPE admin_job_item_result AS ENUM ('pending', 'done', 'error');

CREATE TABLE admin_job (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind admin_job_kind NOT NULL,
  status admin_job_status NOT NULL DEFAULT 'running',
  target_hub_id uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz NULL,
  CONSTRAINT admin_job_target_hub_id_fkey FOREIGN KEY (target_hub_id) REFERENCES hub (id) ON DELETE RESTRICT
);

CREATE INDEX admin_job_target_hub_id_idx ON admin_job (target_hub_id);

-- Một dòng mỗi alias của job, theo thứ tự lệnh (`position`).
CREATE TABLE admin_job_item (
  job_id uuid NOT NULL,
  position smallint NOT NULL,
  account_id uuid NOT NULL,
  result admin_job_item_result NOT NULL DEFAULT 'pending',
  error text NULL,
  -- SPEC-2/N-02: thời gian địa chỉ không nhận thư, từ lệnh xóa ở hub cũ tới lúc đọc lại thấy hub đích giữ địa chỉ.
  downtime_ms integer NULL,
  -- SPEC-2/R-19: phần chưa chép (mail, lịch, file).
  uncopied text[] NOT NULL DEFAULT '{}',
  CONSTRAINT admin_job_item_pkey PRIMARY KEY (job_id, position),
  CONSTRAINT admin_job_item_job_id_account_id_key UNIQUE (job_id, account_id),
  CONSTRAINT admin_job_item_job_id_fkey FOREIGN KEY (job_id) REFERENCES admin_job (id) ON DELETE CASCADE,
  CONSTRAINT admin_job_item_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE CASCADE
);

CREATE INDEX admin_job_item_account_id_idx ON admin_job_item (account_id);
