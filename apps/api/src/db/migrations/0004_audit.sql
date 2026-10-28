-- 0004: nhật ký audit chỉ thêm (DSN-1/DM-12, DSN-1/DM-47; SPEC-1/R-19, SPEC-4/R-18).
-- Chỉ mở rộng (DSN-1/RZ-79).
--
-- Hai role DB phải TỒN TẠI trước khi migration này chạy (runbook PLAN-1/TK-47 tạo chúng NOLOGIN rồi cấp LOGIN và đặt
-- mật khẩu từ SSM, DSN-1/DEC-23). Role chưa có thì GRANT báo 42704 và cả migration bị hủy: không bao giờ bỏ qua quyền
-- một cách âm thầm. Tên role phải khớp AUDIT_DB_ROLES trong apps/api/src/audit/audit.service.ts (test kiểm khớp).
--   mailalias_api            role của api: chỉ SELECT và INSERT (theo cột, không có id và at).
--   mailalias_audit_cleanup  role của job dọn audit: chỉ DELETE (kèm SELECT để đọc điều kiện theo cột at).

-- DM-12: id, actor, target, at, source_ip, action, result.
-- actor và target là chuỗi thường, KHÔNG có khóa ngoại, để bản ghi còn nguyên khi tài khoản bị xóa cứng.
-- DM-47: action là text không ràng buộc giá trị, nên các loại sự kiện feature_switch_changed, invite_proof_switch_changed,
-- backup_restored (và loại về sau) được ghi mà không phải sửa ràng buộc.
-- source_ip có thể vắng: sự kiện do job hay lệnh ops tạo không có request.
CREATE TABLE audit_entry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor text NOT NULL,
  target text NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  source_ip inet,
  action text NOT NULL,
  result text NOT NULL
);

-- SPEC-1/R-19: không ai sửa hay làm rỗng bảng, kể cả owner và role đã có quyền UPDATE. Hai trigger theo CÂU LỆNH (không
-- theo dòng) để UPDATE không khớp dòng nào cũng bị từ chối; trigger theo câu lệnh cũng chạy với INSERT ... ON CONFLICT
-- DO UPDATE. Mã lỗi restrict_violation (23001) khác 42501 của lỗi thiếu quyền, để phân biệt hai lớp chặn.
CREATE FUNCTION audit_entry_reject_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_entry chỉ thêm: không được %', TG_OP USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER audit_entry_reject_update
  BEFORE UPDATE ON audit_entry
  FOR EACH STATEMENT
  EXECUTE FUNCTION audit_entry_reject_change();

CREATE TRIGGER audit_entry_reject_truncate
  BEFORE TRUNCATE ON audit_entry
  FOR EACH STATEMENT
  EXECUTE FUNCTION audit_entry_reject_change();

-- ENABLE ALWAYS: trigger vẫn chạy khi session_replication_role = replica (superuser đặt được), nếu không replica tắt
-- được trigger. Giới hạn còn lại (chấp nhận): owner vẫn DISABLE TRIGGER hay DROP TRIGGER được; lớp chặn cho owner là
-- tách role chạy migration khỏi role api và câu kiểm ở cuối tệp này.
ALTER TABLE audit_entry ENABLE ALWAYS TRIGGER audit_entry_reject_update;
ALTER TABLE audit_entry ENABLE ALWAYS TRIGGER audit_entry_reject_truncate;

-- Quyền (DSN-1/RZ-44: audit chỉ cấp INSERT/SELECT cho role ứng dụng). Bảng mới vốn không có quyền nào cho PUBLIC;
-- REVOKE ALL ... FROM PUBLIC là phòng thủ dư (ví dụ khi ALTER DEFAULT PRIVILEGES đã cấp cho PUBLIC), không có test riêng.
-- Role api INSERT theo CỘT, không INSERT cả bảng: id và at do DB đặt (gen_random_uuid(), now()), api không đặt tay được.
REVOKE ALL ON audit_entry FROM PUBLIC;
GRANT SELECT ON audit_entry TO mailalias_api;
GRANT INSERT (actor, target, source_ip, action, result) ON audit_entry TO mailalias_api;
GRANT SELECT, DELETE ON audit_entry TO mailalias_audit_cleanup;

-- Chốt cuối (fail-closed): api là owner, superuser hay thành viên role owner thì có UPDATE/DELETE/TRUNCATE ngầm, và
-- GRANT ở trên không thu lại được. Khi đó chia cho 0 (22012) làm cả migration hủy, không để lại bảng. Role chạy migration
-- phải là một role thứ ba khác role api (DSN-1 chưa nêu rõ role này).
SELECT 1 / CASE
  WHEN has_table_privilege('mailalias_api', 'audit_entry', 'UPDATE')
    OR has_table_privilege('mailalias_api', 'audit_entry', 'DELETE')
    OR has_table_privilege('mailalias_api', 'audit_entry', 'TRUNCATE')
    THEN 0
  ELSE 1
END;
