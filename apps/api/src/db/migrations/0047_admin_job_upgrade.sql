-- Migration 0047: kind 'upgrade' cho job hàng loạt nâng cấp plain alias lên group (DSN-1/API-54, RZ-41; PLAN-3/TK-47).
-- Chỉ thêm, không sửa hay xóa gì đã có (DSN-1/RZ-79).

ALTER TYPE admin_job_kind ADD VALUE IF NOT EXISTS 'upgrade';
