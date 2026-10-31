-- Migration 0002: phiên và khóa đăng nhập (DSN-1/DM-08..DM-11).
-- Chỉ thêm, không sửa hay xóa gì đã có (DSN-1/RZ-79).

CREATE TABLE session (
  -- DSN-1/DM-08: SHA-256 của token; token gốc chỉ nằm trong cookie, lộ DB không lộ phiên.
  token_hash bytea PRIMARY KEY,
  -- DSN-1/DM-09: ON DELETE CASCADE, xóa cứng tài khoản xóa theo mọi phiên của nó.
  account_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- DSN-1/DM-10: = created_at + SESSION_TTL, do ứng dụng tính từ cấu hình (IC-07).
  expires_at timestamptz NOT NULL,
  CONSTRAINT session_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE CASCADE
);

-- DSN-1/DM-09: kết thúc mọi phiên của một tài khoản (SPEC-1/R-10).
CREATE INDEX session_account_id_idx ON session (account_id);

-- DSN-1/DM-10: job dọn phiên hết hạn (SPEC-1/R-05).
CREATE INDEX session_expires_at_idx ON session (expires_at);

-- DSN-1/DM-11: ba bảng sau không có khóa ngoại vì khóa là chuỗi địa chỉ hoặc IP, kể cả địa chỉ không tồn tại
-- (SPEC-1/R-12, SPEC-1/R-02).
CREATE TABLE login_failure (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- NULL khi địa chỉ hoặc mật khẩu rỗng: chỉ đếm theo nguồn.
  account_key text NULL,
  source_key text NOT NULL,
  -- Không có mặc định: ứng dụng ghi at = $t của lượt thử (DSN-1/RZ-12).
  at timestamptz NOT NULL
);

-- DSN-1/RZ-12: mỗi lần thất bại đếm theo account_key (at > reset_at, trong cửa sổ) và theo source_key (trong cửa sổ);
-- không UNIQUE vì một khóa có nhiều lần thất bại.
CREATE INDEX login_failure_account_key_at_idx ON login_failure (account_key, at);
CREATE INDEX login_failure_source_key_at_idx ON login_failure (source_key, at);

CREATE TABLE login_lock (
  scope text NOT NULL,
  key text NOT NULL,
  locked_at timestamptz NOT NULL,
  locked_until timestamptz NOT NULL,
  CONSTRAINT login_lock_pkey PRIMARY KEY (scope, key),
  CONSTRAINT login_lock_scope_check CHECK (scope IN ('account', 'source'))
);

CREATE TABLE login_account_reset (
  account_key text PRIMARY KEY,
  reset_at timestamptz NOT NULL
);
