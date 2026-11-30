-- PLAN-4/TK-70, DSN-1/DM-49, DM-50: chữ ký và logo theo alias (SPEC-3/R-33 tới R-36).
-- Mỗi alias tối đa một dòng (account_id là khóa chính); dòng chưa có thì ứng dụng coi là chữ ký rỗng và auto_insert = true (SPEC-3/R-36).
-- CASCADE: xóa tài khoản xóa chữ ký và logo (SPEC-3/R-33).
-- html đã làm sạch ở ứng dụng (RZ-102); char_length đếm code point nên CHECK khớp giới hạn 10 000 ký tự.
-- logo chỉ lưu trong cột này, không ra đĩa tạm (CMP-12); kiểu xác định bằng magic bytes ở ứng dụng, ba cột logo cùng có hoặc cùng không.
CREATE TABLE alias_signature (
  account_id uuid NOT NULL,
  html text NOT NULL DEFAULT '',
  auto_insert boolean NOT NULL DEFAULT true,
  logo bytea NULL,
  logo_type text NULL,
  logo_sha256 text NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT alias_signature_pkey PRIMARY KEY (account_id),
  CONSTRAINT alias_signature_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE CASCADE,
  CONSTRAINT alias_signature_html_check CHECK (char_length(html) <= 10000),
  CONSTRAINT alias_signature_logo_size_check CHECK (logo IS NULL OR octet_length(logo) <= 204800),
  CONSTRAINT alias_signature_logo_type_check CHECK (logo_type IS NULL OR logo_type IN ('image/png', 'image/jpeg')),
  CONSTRAINT alias_signature_logo_together_check CHECK ((logo IS NULL) = (logo_type IS NULL) AND (logo IS NULL) = (logo_sha256 IS NULL))
);
