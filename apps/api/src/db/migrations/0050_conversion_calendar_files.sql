-- Migration 0050: lịch và file chưa chép của một lần chuyển đổi (DSN-1/DM-48, RZ-39; PLAN-3/TK-59).
-- Chỉ thêm cột, không sửa 0045 hay 0048 (DSN-1/RZ-79).

ALTER TABLE conversion
  -- SPEC-2/R-18: true khi job chạy với NO_CALENDAR_FILE_COPY (MVP), ghi ở bước `copied`; DSN-1/API-48 trả trường này.
  ADD COLUMN calendar_files_not_copied boolean NOT NULL DEFAULT false;
