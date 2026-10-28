-- 0008: bản phát hành và khóa phát hành (DSN-1/DM-36, DSN-1/DM-45; SPEC-4/DF-01, SPEC-4/DF-10).
-- Chỉ mở rộng (DSN-1/RZ-79). `release.lock_stale_after` là khóa cấu hình của tệp DM-37, không phải cột và không có mặc định.

-- DM-45: state của máy "Bản phát hành" (SPEC-4 mục 4). Kiểu enum gốc để thêm giá trị sau này không phải sửa ràng buộc.
CREATE TYPE release_state AS ENUM (
  'built',
  'passed_staging',
  'live',
  'live_check_failed',
  'failed',
  'rolled_back',
  'replaced'
);

-- DM-36: version_id, digest, thời điểm. DM-45: state, run_id, previous_release_id, rolled_back_once.
-- Có chủ đích KHÔNG có UNIQUE trên run_id hay (run_id, version_id): GitHub re-run giữ nguyên run_id nên một run có thể
-- có nhiều dòng; task sau không được giả định một dòng mỗi run.
CREATE TABLE release (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id text NOT NULL,
  digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  state release_state NOT NULL,
  -- id của GitHub run tạo bản
  run_id text NOT NULL,
  -- SPEC-4/T-11: bản trước; bản phát hành đầu tiên không có
  previous_release_id uuid REFERENCES release (id) ON DELETE RESTRICT,
  -- SPEC-4/R-03: đã có một lần rollback từ bản live đã qua kiểm live
  rolled_back_once boolean NOT NULL DEFAULT false
);

-- DM-45: khóa bền thay cho khóa tư vấn phiên (DSN-1/RZ-78); PRIMARY KEY (env) giữ tối đa một dòng mỗi môi trường.
-- SPEC-4/R-02: tại một thời điểm chỉ một lần phát hành chạy.
CREATE TABLE release_lock (
  env text PRIMARY KEY,
  holder_run_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('release', 'rollback', 'rerun_live_check')),
  acquired_at timestamptz NOT NULL DEFAULT now(),
  heartbeat_at timestamptz NOT NULL DEFAULT now()
);
