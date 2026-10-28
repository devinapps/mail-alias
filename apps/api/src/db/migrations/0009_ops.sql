-- 0009: bảng vận hành của worker (DSN-1/CMP-13, DSN-1/DM-46; SPEC-4/R-11, SPEC-4/R-24). Chỉ mở rộng, không có khóa ngoại.

-- CMP-13: mỗi lượt job theo lịch đã chạy xong ghi một dòng. Khi khởi động, mốc lịch gần nhất đã qua mà chưa có dòng
-- (job, scheduled_for) thì chạy bù đúng một lượt (DEC-06).
-- Có chủ đích KHÔNG có khóa chính hay UNIQUE: DSN-1 không đòi (CMP-13, DEC-06 chỉ đòi "chưa có dòng"). TK-25/TK-26 quyết
-- định nếu cần chống trùng và thêm bằng migration mới. Cũng không có chỉ mục (job, scheduled_for) vì chưa có truy vấn
-- thật; TK-26 thêm khi cần. Task sau không được giả định một dòng mỗi mốc.
CREATE TABLE job_run (
  job text NOT NULL,
  scheduled_for timestamptz NOT NULL,
  finished_at timestamptz NOT NULL
);

-- DM-46: sự cố cảnh báo theo khóa (subject_kind, subject, check_name), không có khóa ngoại để sự cố còn sau khi hub hay
-- tài khoản đổi trạng thái hoặc bị xóa.
CREATE TABLE alert_incident (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_kind text NOT NULL CHECK (subject_kind IN ('hub', 'account', 'environment')),
  -- id của hub hoặc tài khoản dạng chuỗi, hoặc tên môi trường
  subject text NOT NULL,
  -- bước kiểm hoặc scope, hoặc chỉ số tài nguyên cpu hay memory
  check_name text NOT NULL,
  -- Không DEFAULT: ứng dụng đặt tường minh theo thời điểm request đầu tiên gặp lỗi hay lần đo thứ 5 (RZ-87, RZ-100).
  started_at timestamptz NOT NULL,
  -- k của RZ-87: số lần nhắc đã gửi; mốc nhắc kế tiếp là started_at + (reminders_sent + 1) giờ.
  reminders_sent integer NOT NULL DEFAULT 0 CHECK (reminders_sent >= 0),
  -- NULL trước lần gửi đầu tiên
  last_notified_at timestamptz,
  resolved_at timestamptz
);

-- DM-46: một sự cố chưa hết mỗi khóa; sự cố đã resolved không chặn sự cố mới cùng khóa.
CREATE UNIQUE INDEX alert_incident_open_key
  ON alert_incident (subject_kind, subject, check_name)
  WHERE resolved_at IS NULL;

-- DM-46: bộ đếm lần đo liên tiếp của RZ-100, mỗi chỉ số một dòng, để không mất khi worker khởi động lại.
-- Dòng của một chỉ số chỉ sinh ra khi có lần đo đầu tiên, nên last_measured_at không có DEFAULT.
-- Giới hạn smallint (32767): máy đếm của RZ-100 phải cạp ở 5, ví dụ `LEAST(above_streak + 1, 5)`, vì chỉ so với 5.
-- Không cạp thì sau khoảng 22,7 ngày liên tục trên 70 % (32767 lần đo, mỗi phút một lần) sẽ lỗi 22003.
CREATE TABLE resource_alert_state (
  metric text PRIMARY KEY CHECK (metric IN ('cpu', 'memory')),
  above_streak smallint NOT NULL DEFAULT 0,
  below_streak smallint NOT NULL DEFAULT 0,
  last_measured_at timestamptz NOT NULL
);
