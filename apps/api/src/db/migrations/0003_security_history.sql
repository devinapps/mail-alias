-- Migration 0003: thông báo đặt lại mật khẩu và lịch sử bảo mật (DSN-1/DM-13, DSN-1/DM-14).
-- Chỉ thêm, không sửa hay xóa gì đã có (DSN-1/RZ-79).

-- DSN-1/DM-13 (SPEC-1/R-14, SPEC-1/R-15): một dòng cho mỗi lần đặt lại, thông báo đọc các dòng `at` trong 30 ngày gần nhất.
CREATE TABLE password_reset_notice (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  -- Không có khóa ngoại: admin bị xóa thì dòng giữ nguyên, tên admin hiện từ admin_address.
  admin_id uuid NOT NULL,
  admin_address text NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT password_reset_notice_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE CASCADE
);

-- DSN-1/DM-14 (SPEC-1/R-15): lịch sử bảo mật giữ suốt đời tài khoản, bị xóa cùng tài khoản.
CREATE TABLE security_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  kind text NOT NULL,
  actor text NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  source_ip text NOT NULL,
  CONSTRAINT security_history_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE CASCADE,
  CONSTRAINT security_history_kind_check CHECK (kind IN ('password_reset', 'login'))
);

-- DSN-1/DM-14, SPEC-1/R-15: không ai sửa hay xóa được lịch sử bảo mật. Thông báo lỗi không nêu giá trị của dòng.
CREATE FUNCTION security_history_reject_update() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'security_history không được sửa' USING ERRCODE = 'restrict_violation';
END
$fn$;

CREATE TRIGGER security_history_reject_update BEFORE UPDATE ON security_history
  FOR EACH ROW EXECUTE FUNCTION security_history_reject_update();

-- Xóa cứng account kéo theo ON DELETE CASCADE: DELETE trên security_history chạy trong trigger ràng buộc của account
-- nên pg_trigger_depth() = 2; DELETE trực tiếp có độ sâu 1 và bị từ chối.
CREATE FUNCTION security_history_reject_delete() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'security_history không được xóa trực tiếp' USING ERRCODE = 'restrict_violation';
END
$fn$;

CREATE TRIGGER security_history_reject_delete BEFORE DELETE ON security_history
  FOR EACH ROW EXECUTE FUNCTION security_history_reject_delete();
