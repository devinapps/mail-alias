-- Migration 0006: nhập thư và tệp tạm (DSN-1/DM-31, DM-33).
-- Chỉ thêm, không sửa hay xóa gì đã có (DSN-1/RZ-79). Cần bảng account của 0001.

-- DSN-1/DM-33: loại lượt chạy, nhập hoặc trở lại hộp thư thật.
CREATE TYPE import_run_kind AS ENUM ('import', 'return_to_mailbox');

-- DSN-1/DM-31: metadata tệp tạm; byte tệp nằm trên đĩa EC2, không có trong DB (IC-04).
-- Không có khóa ngoại tới bản soạn: bản soạn không có bảng riêng, nên draft_id chỉ là giá trị.
-- Tệp bị xóa ngay sau gửi thành công hoặc bởi lượt dọn khi last_used_at quá 59 phút (SPEC-3/R-20, DEC-21).
CREATE TABLE staged_file (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- RESTRICT: xóa account còn tệp tạm bị từ chối, CMP-12 dọn tệp trước (RZ-29).
  alias_id uuid NOT NULL,
  original_name text NOT NULL,
  size bigint NOT NULL,
  content_type text NOT NULL,
  disk_path text NOT NULL,
  bytes_received bigint NOT NULL DEFAULT 0,
  -- Lần dùng cuối của bản tạm (SPEC-3/R-20); lúc tạo là lần dùng đầu tiên.
  last_used_at timestamptz NOT NULL DEFAULT now(),
  draft_id text NOT NULL,
  CONSTRAINT staged_file_alias_id_fkey FOREIGN KEY (alias_id) REFERENCES account (id) ON DELETE RESTRICT
);

-- Khóa ngoại RESTRICT và SUM(size) theo alias (DM-32).
CREATE INDEX staged_file_alias_id_idx ON staged_file (alias_id);
-- Lượt dọn mỗi 1 phút xóa bản có last_used_at < now() - interval '59 minutes' (RZ-64).
CREATE INDEX staged_file_last_used_at_idx ON staged_file (last_used_at);

-- DSN-1/DM-33: không lưu tiêu đề, người gửi hay nội dung (SPEC-3/R-26, SPEC-3/R-29).
CREATE TABLE import_run (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind import_run_kind NOT NULL,
  source text NOT NULL,
  -- SET NULL: bản ghi chạy và trạng thái từng bước còn khi tài khoản alias bị xóa.
  target_alias_id uuid NULL,
  dry_run boolean NOT NULL,
  folder_counts jsonb NOT NULL DEFAULT '{}'::jsonb,
  skipped_count integer NOT NULL DEFAULT 0,
  draft_count integer NOT NULL DEFAULT 0,
  cutover_at timestamptz NULL,
  status text NOT NULL,
  CONSTRAINT import_run_target_alias_id_fkey FOREIGN KEY (target_alias_id) REFERENCES account (id) ON DELETE SET NULL
);

CREATE INDEX import_run_target_alias_id_idx ON import_run (target_alias_id);

-- Lỗi từng thư của một lượt chạy (SPEC-3/R-27); DM không nêu khóa nên không đặt khóa chính hay ràng buộc duy nhất.
CREATE TABLE import_run_error (
  run_id uuid NOT NULL,
  source_message_id text NOT NULL,
  error_code text NOT NULL,
  CONSTRAINT import_run_error_run_id_fkey FOREIGN KEY (run_id) REFERENCES import_run (id) ON DELETE CASCADE
);

CREATE INDEX import_run_error_run_id_idx ON import_run_error (run_id);

-- Thư đã chép, phục vụ chạy lại không trùng (SPEC-3/R-27): message_id, hoặc id thư nguồn khi không có Message-ID.
CREATE TABLE import_run_item (
  run_id uuid NOT NULL,
  message_id text NOT NULL,
  CONSTRAINT import_run_item_run_id_fkey FOREIGN KEY (run_id) REFERENCES import_run (id) ON DELETE CASCADE
);

-- Chỉ mục (run_id, message_id): tiền tố run_id phục vụ ON DELETE CASCADE, cả hai cột phục vụ tra message_id trong
-- một lượt chạy (RZ-71). Cố ý không UNIQUE: DM không nêu khóa của bảng này.
CREATE INDEX import_run_item_run_id_message_id_idx ON import_run_item (run_id, message_id);
