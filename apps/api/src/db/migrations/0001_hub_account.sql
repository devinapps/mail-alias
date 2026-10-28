-- Migration 0001: hub và account (DSN-1/DM-01..DM-07, DM-15..DM-18, DM-24..DM-26).
-- Chỉ thêm, không sửa hay xóa gì đã có (DSN-1/RZ-79).

-- DSN-1/DM-03: enum không có giá trị operator (SPEC-1/T-02, SPEC-1/R-16).
CREATE TYPE account_role AS ENUM ('alias', 'admin');

-- DSN-1/DM-04: xóa tài khoản là xóa cứng nên không có giá trị 'deleted'.
CREATE TYPE account_state AS ENUM ('enabled', 'disabled', 'setup_incomplete', 'cleanup_pending');

-- DSN-1/DM-17
CREATE TYPE hub_state AS ENUM ('enabled', 'disabled');

CREATE TABLE hub (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- DSN-1/DM-15
  address text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  unreachable_since timestamptz NULL,
  gmail_fail_streak integer NOT NULL DEFAULT 0,
  -- DSN-1/DM-16
  capacity smallint NOT NULL DEFAULT 30,
  -- DSN-1/DM-17
  state hub_state NOT NULL,
  -- DSN-1/DM-18
  stored_load integer NOT NULL DEFAULT 0,
  -- DSN-1/DM-26
  retiring boolean NOT NULL DEFAULT false,
  CONSTRAINT hub_address_key UNIQUE (address),
  CONSTRAINT hub_address_lowercase_check CHECK (address = lower(address)),
  CONSTRAINT hub_capacity_range_check CHECK (capacity BETWEEN 1 AND 30)
);

CREATE TABLE account (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- DSN-1/DM-01 (SPEC-1/R-01: so khớp trên giá trị đã trim và lower)
  address text NOT NULL,
  -- DSN-1/DM-02
  display_name text NOT NULL,
  -- DSN-1/DM-03
  role account_role NOT NULL,
  -- DSN-1/DM-04
  state account_state NOT NULL,
  -- DSN-1/DM-05
  password_hash text NOT NULL,
  password_version bigint NOT NULL,
  -- DSN-1/DM-06
  must_change_password boolean NOT NULL DEFAULT false,
  -- DSN-1/DM-07: dòng hub không bao giờ bị xóa mà chỉ chuyển sang disabled.
  hub_id uuid NULL,
  -- DSN-1/DM-24
  migrated_disabled boolean NOT NULL DEFAULT false,
  -- DSN-1/DM-25
  disabled_before_move boolean NOT NULL DEFAULT false,
  CONSTRAINT account_address_key UNIQUE (address),
  CONSTRAINT account_address_normalized_check CHECK (address = lower(btrim(address))),
  CONSTRAINT account_display_name_length_check CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 100),
  CONSTRAINT account_hub_id_fkey FOREIGN KEY (hub_id) REFERENCES hub (id) ON DELETE RESTRICT
);
