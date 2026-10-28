-- Migration 0003: thông báo đặt lại mật khẩu và lịch sử bảo mật (DSN-1/DM-13, DSN-1/DM-14).
-- Chỉ thêm, không sửa hay xóa gì đã có (DSN-1/RZ-79).

-- DSN-1/DM-13 (SPEC-1/R-14, SPEC-1/R-15): một dòng cho mỗi lần đặt lại, thông báo đọc các dòng `at` trong 30 ngày gần nhất.
-- Bảng này KHÔNG có trigger chặn sửa hay xóa (DM-13 không nêu): khôi phục từ sao lưu cần thay nội dung bảng.
CREATE TABLE password_reset_notice (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  -- Không có khóa ngoại: admin bị xóa thì dòng giữ nguyên, tên admin hiện từ admin_address.
  admin_id uuid NOT NULL,
  admin_address text NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT password_reset_notice_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE CASCADE
);

-- Truy vấn thông báo đọc theo account và `at`; cùng chỉ mục phục vụ ON DELETE CASCADE từ account.
CREATE INDEX password_reset_notice_account_id_at_idx ON password_reset_notice (account_id, at);

-- DM-14: kind là enum, không phải CHECK, để thêm loại sau này bằng ALTER TYPE ... ADD VALUE (bộ dò migration cấm
-- DROP CONSTRAINT).
CREATE TYPE security_history_kind AS ENUM ('password_reset', 'login');

-- DSN-1/DM-14 (SPEC-1/R-15): lịch sử bảo mật giữ suốt đời tài khoản, bị xóa cùng tài khoản.
-- source_ip là inet cho nhất quán với audit_entry; ClientIpResolver (PLAN-2/TK-07) phải luôn trả IP hợp lệ.
CREATE TABLE security_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  kind security_history_kind NOT NULL,
  actor text NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  source_ip inet NOT NULL,
  CONSTRAINT security_history_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE CASCADE
);

-- API-05 đọc theo account, mới nhất trước; cùng chỉ mục phục vụ ON DELETE CASCADE từ account.
CREATE INDEX security_history_account_id_at_idx ON security_history (account_id, at DESC);

-- DSN-1/DM-14, SPEC-1/R-15: không ai sửa hay làm rỗng lịch sử bảo mật. Thông báo lỗi không nêu giá trị của dòng.
-- Mã restrict_violation (23001) cùng mã với audit_entry (0004), khác 42501 của lỗi thiếu quyền.
CREATE FUNCTION security_history_reject_change() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'security_history chỉ thêm: không được %', TG_OP USING ERRCODE = 'restrict_violation';
END
$fn$;

CREATE TRIGGER security_history_reject_update BEFORE UPDATE ON security_history
  FOR EACH ROW EXECUTE FUNCTION security_history_reject_change();

-- TRUNCATE không chạy trigger theo dòng nên cần trigger theo câu lệnh; cũng chạy khi TRUNCATE ... CASCADE từ account.
CREATE TRIGGER security_history_reject_truncate BEFORE TRUNCATE ON security_history
  FOR EACH STATEMENT EXECUTE FUNCTION security_history_reject_change();

-- Xóa cứng account kéo theo ON DELETE CASCADE: DELETE trên security_history chạy trong trigger ràng buộc của account
-- nên pg_trigger_depth() = 2; DELETE trực tiếp có độ sâu 1 và bị từ chối. Độ sâu một mình chưa đủ (một trigger của bảng
-- khác cũng có độ sâu 2), nên còn đòi dòng account của OLD.account_id không còn thấy: cascade chạy sau khi account bị
-- xóa, còn trigger khác xóa lịch sử của account còn sống thì bị từ chối.
CREATE FUNCTION security_history_reject_delete() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF pg_trigger_depth() > 1 AND NOT EXISTS (SELECT 1 FROM account WHERE id = OLD.account_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'security_history chỉ thêm: không được %', TG_OP USING ERRCODE = 'restrict_violation';
END
$fn$;

CREATE TRIGGER security_history_reject_delete BEFORE DELETE ON security_history
  FOR EACH ROW EXECUTE FUNCTION security_history_reject_delete();

-- ENABLE ALWAYS: trigger vẫn chạy khi session_replication_role = replica (superuser đặt được), nếu không replica tắt
-- được trigger. Giới hạn còn lại (chấp nhận): owner vẫn DISABLE TRIGGER hay DROP TRIGGER được.
ALTER TABLE security_history ENABLE ALWAYS TRIGGER security_history_reject_update;
ALTER TABLE security_history ENABLE ALWAYS TRIGGER security_history_reject_truncate;
ALTER TABLE security_history ENABLE ALWAYS TRIGGER security_history_reject_delete;
