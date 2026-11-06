-- Migration 0042: ba bảng của miền Drive (PLAN-10/TK-02) theo DSN-3/DM-01, DM-08, DM-14.
-- Chỉ thêm, không sửa hay xóa gì đã có (DSN-1/RZ-79). Cần account của 0001.
-- Mọi khóa ngoại account_id là ON DELETE CASCADE: xóa cứng tài khoản xóa dữ liệu Drive app giữ của nó.

-- DSN-3/DM-01: thư mục gốc trên Drive của hub cho mỗi alias.
CREATE TABLE alias_drive_root (
  account_id uuid NOT NULL,
  folder_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT alias_drive_root_pkey PRIMARY KEY (account_id),
  CONSTRAINT alias_drive_root_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE CASCADE
);

-- DSN-3/DM-08: dấu sao riêng từng alias (DEC-02); không khóa ngoại tới file vì file nằm trên Google.
CREATE TABLE drive_star (
  account_id uuid NOT NULL,
  file_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT drive_star_pkey PRIMARY KEY (account_id, file_id),
  CONSTRAINT drive_star_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE CASCADE
);

-- View Starred xếp theo lúc gắn sao, mới trước.
CREATE INDEX drive_star_account_id_created_at_idx ON drive_star (account_id, created_at DESC);

-- DSN-3/DM-14: phiên tải lên giữ chỗ hạn mức (SPEC-9/R-08). Tên kiểu là lựa chọn của migration.
CREATE TYPE drive_upload_session_status AS ENUM ('open', 'done', 'failed');

CREATE TABLE drive_upload_session (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  folder_id text NOT NULL,
  name text NOT NULL,
  declared_size bigint NOT NULL,
  file_id text NULL,
  status drive_upload_session_status NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT drive_upload_session_pkey PRIMARY KEY (id),
  CONSTRAINT drive_upload_session_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE CASCADE
);

-- Hạn mức cộng các phiên open của một tài khoản trẻ hơn 24 giờ.
CREATE INDEX drive_upload_session_account_id_status_created_at_idx ON drive_upload_session (account_id, status, created_at);
