-- Migration 0049: bước trở lại hộp thư thật đã tới và thời điểm từng bước (DSN-1/DM-33, RZ-76; PLAN-4/TK-56).
-- Chỉ thêm cột, không sửa 0006 (DSN-1/RZ-79).

ALTER TABLE import_run
  -- DSN-1/RZ-76: tên bước đã xong. Tài khoản cũ còn: copied, alias_removed, renamed, caught_up; đã xóa: alias_removed, created, copied.
  ADD COLUMN return_step text NULL
    CONSTRAINT import_run_return_step_check CHECK (return_step IN ('copied', 'alias_removed', 'renamed', 'created', 'caught_up')),
  -- Thời điểm xong của từng bước: { "<bước>": "<ISO 8601>" } (DSN-1/API-87).
  ADD COLUMN return_step_at jsonb NOT NULL DEFAULT '{}'::jsonb;
