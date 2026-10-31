-- Migration 0005: miền cấp phát (DSN-1/DM-18..DM-22).
-- Chỉ thêm, không sửa hay xóa gì đã có (DSN-1/RZ-79). hub.stored_load của DM-18 đã có từ 0001.
-- Các kiểu enum (không phải CHECK) để thêm giá trị sau này bằng ALTER TYPE ... ADD VALUE (bộ dò migration cấm DROP CONSTRAINT).

-- DM-18: chỗ giữ đang chạy (RZ-25).
CREATE TYPE slot_reservation_kind AS ENUM ('create', 'move_target', 'move_source', 'convert', 'migrate');

CREATE TABLE slot_reservation (
  hub_id uuid NOT NULL,
  account_id uuid NOT NULL,
  kind slot_reservation_kind NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT slot_reservation_pkey PRIMARY KEY (account_id, kind),
  CONSTRAINT slot_reservation_hub_id_fkey FOREIGN KEY (hub_id) REFERENCES hub (id) ON DELETE RESTRICT,
  CONSTRAINT slot_reservation_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE CASCADE
);

-- Đếm chỗ giữ theo hub (sức chứa) và phục vụ khóa ngoại RESTRICT; account_id đã đứng đầu khóa chính.
CREATE INDEX slot_reservation_hub_id_idx ON slot_reservation (hub_id);

-- DM-19: một dòng mỗi bước của mỗi account (SPEC-2/R-04).
CREATE TYPE provisioning_step_name AS ENUM ('group', 'send_as', 'calendar', 'drive_folder', 'probe_inbound', 'probe_outbound');
CREATE TYPE provisioning_step_status AS ENUM ('pending', 'done', 'failed');

CREATE TABLE provisioning_step (
  account_id uuid NOT NULL,
  step provisioning_step_name NOT NULL,
  status provisioning_step_status NOT NULL,
  -- Mốc giới hạn 10 phút của SPEC-2/R-06.
  first_call_at timestamptz NULL,
  finished_at timestamptz NULL,
  error_text text NULL,
  CONSTRAINT provisioning_step_pkey PRIMARY KEY (account_id, step),
  CONSTRAINT provisioning_step_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE CASCADE
);

-- DM-20: tài nguyên Google còn sót sau bước dọn lỗi (SPEC-2/R-08, R-09).
CREATE TYPE cleanup_leftover_resource AS ENUM ('group', 'plain_alias', 'send_as', 'linked_google_account');

CREATE TABLE cleanup_leftover (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  resource cleanup_leftover_resource NOT NULL,
  -- Chuỗi định danh đúng một tài nguyên, định dạng cố định theo resource (xem DM-20).
  detail text NOT NULL,
  last_error text NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- RESTRICT: DELETE FROM account lỗi thay vì lặng lẽ làm mất ghi nhận tài nguyên còn trên Google.
  CONSTRAINT cleanup_leftover_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE RESTRICT,
  CONSTRAINT cleanup_leftover_account_id_resource_detail_key UNIQUE (account_id, resource, detail)
);

CREATE INDEX cleanup_leftover_account_id_idx ON cleanup_leftover (account_id);

-- DM-21: đợt thông báo. Không có cột trạng thái đang gửi và không UNIQUE theo admin: chặn gửi hai lần là khóa tư vấn (RZ-38).
CREATE TABLE announcement (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NULL,
  subject text NOT NULL,
  body text NOT NULL,
  recipient_count integer NOT NULL,
  sent_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT announcement_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES account (id) ON DELETE SET NULL
);

CREATE TABLE announcement_failure (
  announcement_id uuid NOT NULL,
  account_id uuid NOT NULL,
  error_text text NOT NULL,
  CONSTRAINT announcement_failure_pkey PRIMARY KEY (announcement_id, account_id),
  CONSTRAINT announcement_failure_announcement_id_fkey FOREIGN KEY (announcement_id) REFERENCES announcement (id) ON DELETE CASCADE,
  CONSTRAINT announcement_failure_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE CASCADE
);

-- Chỉ mục cho khóa ngoại account_id (announcement_id đã đứng đầu khóa chính).
CREATE INDEX announcement_failure_account_id_idx ON announcement_failure (account_id);

-- DM-22: lượt đối soát và các chênh lệch của nó.
CREATE TYPE reconciliation_trigger AS ENUM ('manual', 'daily');
CREATE TYPE reconciliation_item_kind AS ENUM ('google_only', 'app_only', 'stored_load_mismatch');

CREATE TABLE reconciliation_run (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at timestamptz NOT NULL DEFAULT now(),
  trigger reconciliation_trigger NOT NULL
);

CREATE TABLE reconciliation_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL,
  hub_id uuid NOT NULL,
  -- NULL khi và chỉ khi kind = stored_load_mismatch: chênh lệch tải lưu là theo hub, không theo địa chỉ.
  address text NULL,
  kind reconciliation_item_kind NOT NULL,
  -- Giá trị hai phía dạng chuỗi (số alias hay tải lưu); NULL khi một phía không có giá trị.
  app_value text NULL,
  google_value text NULL,
  acknowledged_by uuid NULL,
  -- NULL nghĩa là chưa xác nhận.
  acknowledged_at timestamptz NULL,
  CONSTRAINT reconciliation_item_run_id_fkey FOREIGN KEY (run_id) REFERENCES reconciliation_run (id) ON DELETE CASCADE,
  CONSTRAINT reconciliation_item_hub_id_fkey FOREIGN KEY (hub_id) REFERENCES hub (id) ON DELETE RESTRICT,
  CONSTRAINT reconciliation_item_acknowledged_by_fkey FOREIGN KEY (acknowledged_by) REFERENCES account (id) ON DELETE SET NULL,
  CONSTRAINT reconciliation_item_address_kind_check CHECK ((kind = 'stored_load_mismatch') = (address IS NULL))
);

CREATE INDEX reconciliation_item_run_id_idx ON reconciliation_item (run_id);
