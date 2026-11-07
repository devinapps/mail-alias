-- Migration 0048: bước và mốc thời gian của chuyển hộp thư nhân viên thành alias (DSN-1/DM-48, RZ-39; PLAN-3/TK-57).
-- Chỉ thêm cột, không sửa 0045 hay gì đã có (DSN-1/RZ-79).

ALTER TABLE conversion
  -- DSN-1/RZ-39: tên bước đã xong, theo thứ tự cố định; chạy lại đi tiếp từ bước sau.
  ADD COLUMN step text NULL
    CONSTRAINT conversion_step_check CHECK (step IN ('reserved', 'copied', 'probe1', 'renamed', 'probe2', 'released', 'attached', 'probe3', 'caught_up')),
  ADD COLUMN step_at timestamptz NULL,
  ADD COLUMN renamed_at timestamptz NULL,
  -- Mốc 10 phút của bước chờ và bước gỡ alias tự thêm: renamed_at ở lần chạy đầu, thời điểm chạy lại ở mỗi lần chạy lại.
  ADD COLUMN wait_started_at timestamptz NULL,
  ADD COLUMN hub_holds_at timestamptz NULL,
  -- id thư nguồn lỗi admin chấp nhận bỏ (DSN-1/API-50); API-51 tính là đã xử lý.
  ADD COLUMN accepted_message_ids text[] NOT NULL DEFAULT '{}',
  ADD COLUMN step_error text NULL,
  ADD COLUMN import_run_id uuid NULL
    CONSTRAINT conversion_import_run_id_fkey REFERENCES import_run (id) ON DELETE SET NULL;

CREATE INDEX conversion_import_run_id_idx ON conversion (import_run_id);
