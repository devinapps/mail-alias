-- Migration 0041: bốn bảng của miền Lịch (PLAN-9/TK-02) theo DSN-2/DM-01, DM-08, DM-13, DM-15.
-- Chỉ thêm, không sửa hay xóa gì đã có (DSN-1/RZ-79). Cần account của 0001.
-- Mọi khóa ngoại account_id là ON DELETE CASCADE: xóa cứng tài khoản xóa dữ liệu lịch của nó.

-- DSN-2/DM-01: lịch phụ trên hub của mỗi alias; calendar_id cũng là địa chỉ nội bộ của lịch (SPEC-8/T-02).
CREATE TABLE alias_calendar (
  account_id uuid NOT NULL,
  calendar_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT alias_calendar_pkey PRIMARY KEY (account_id),
  CONSTRAINT alias_calendar_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE CASCADE
);

-- DSN-2/DM-08: danh sách khách app tự giữ, theo cả chuỗi lặp (ical_uid).
-- address lưu dạng lower(): ứng dụng chuẩn hóa trước khi ghi.
CREATE TABLE event_guest (
  account_id uuid NOT NULL,
  ical_uid text NOT NULL,
  address text NOT NULL,
  CONSTRAINT event_guest_pkey PRIMARY KEY (account_id, ical_uid, address),
  CONSTRAINT event_guest_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE CASCADE
);

-- DSN-2/DM-13: một bản ghi mỗi alias và thư lời mời (RZ-10). Tên kiểu là lựa chọn của migration.
CREATE TYPE calendar_invitation_status AS ENUM ('applied', 'temporary', 'discarded');

CREATE TABLE calendar_applied_invitation (
  account_id uuid NOT NULL,
  gmail_message_id text NOT NULL,
  status calendar_invitation_status NOT NULL,
  reported_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT calendar_applied_invitation_pkey PRIMARY KEY (account_id, gmail_message_id),
  CONSTRAINT calendar_applied_invitation_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE CASCADE
);

-- DSN-2/DM-15: thư lịch gửi lỗi chờ gửi lại; chỉ metadata, không nội dung thư (DSN-1/IC-04).
CREATE TYPE calendar_pending_email_kind AS ENUM ('request', 'update', 'cancel', 'reply');

CREATE TABLE calendar_pending_email (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  -- id sự kiện của Google (chuỗi); không khóa ngoại vì sự kiện nằm trên Google và có thể đã bị xóa.
  event_id text NOT NULL,
  kind calendar_pending_email_kind NOT NULL,
  scope_date date NULL,
  recipients text[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT calendar_pending_email_pkey PRIMARY KEY (id),
  CONSTRAINT calendar_pending_email_account_id_fkey FOREIGN KEY (account_id) REFERENCES account (id) ON DELETE CASCADE
);
