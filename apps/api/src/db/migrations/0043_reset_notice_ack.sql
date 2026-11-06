-- Migration 0043 (PLAN-2/TK-29): thông báo đặt lại báo 1 lần mỗi lần đặt lại (SPEC-1/R-15 1.0.0, DSN-1/DM-13, DSN-1/RZ-15).
-- Chỉ thêm (DSN-1/RZ-79): cột acknowledged_at và trigger giữ nó đặt một lần.

ALTER TABLE password_reset_notice ADD COLUMN acknowledged_at timestamptz NULL;

-- DSN-1/RZ-15: password_reset_notice chỉ cho UPDATE cột acknowledged_at, từ NULL sang giá trị; không bao giờ về NULL.
CREATE FUNCTION password_reset_notice_ack_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.acknowledged_at IS NOT NULL
     OR NEW.acknowledged_at IS NULL
     OR NEW.id <> OLD.id
     OR NEW.account_id <> OLD.account_id
     OR NEW.admin_id <> OLD.admin_id
     OR NEW.admin_address <> OLD.admin_address
     OR NEW.at <> OLD.at THEN
    RAISE EXCEPTION 'password_reset_notice: chỉ được đặt acknowledged_at một lần';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER password_reset_notice_ack_only BEFORE UPDATE ON password_reset_notice
  FOR EACH ROW EXECUTE FUNCTION password_reset_notice_ack_only();
