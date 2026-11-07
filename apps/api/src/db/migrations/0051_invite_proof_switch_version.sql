-- Migration 0051: phiên bản SSM của công tắc bằng chứng mời mail đã ghi audit (DSN-1/RZ-99, DSN-1/DM-47; PLAN-5/TK-17).
-- Chỉ thêm bảng (DSN-1/RZ-79).

-- SPEC-4/R-23, DSN-1/RZ-99: số phiên bản của tham số `/<env>/settings/invite_proof_enabled` là khóa chính, nên mỗi phiên bản
-- chỉ được ghi một lần và chỉ có một audit `invite_proof_switch_changed` (job ghi dòng này cùng giao dịch với audit).
CREATE TABLE invite_proof_switch_version (
  version bigint PRIMARY KEY CONSTRAINT invite_proof_switch_version_positive CHECK (version > 0),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
