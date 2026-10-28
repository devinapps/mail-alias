-- Migration 0007: trạng thái thư theo alias, chỉ mục metadata thư, nguồn sở hữu thư (DSN-1/DM-27..DM-30, DM-35).
-- Chỉ thêm, không sửa hay xóa gì đã có (DSN-1/RZ-79). Cần account, hub của 0001 và import_run của 0006.

-- DSN-1/DM-28: view của thư theo alias. Tên kiểu là lựa chọn của migration, DM chỉ nêu các giá trị.
CREATE TYPE message_view AS ENUM ('active', 'spam', 'trash', 'imported', 'purged');

-- DSN-1/DM-29: view trước khi vào thùng rác, Restore và Undo đọc cột này. Chỉ active hoặc spam.
CREATE TYPE message_view_before_trash AS ENUM ('active', 'spam');

-- DSN-1/DM-35
CREATE TYPE message_ownership_source AS ENUM ('same_hub_send', 'import_run');

-- DSN-1/DM-27: không có khóa ngoại tới message_index, để đồng bộ lại toàn hub (RSK-02) dựng lại chỉ mục
-- mà không xóa trạng thái đọc và view của alias.
-- read, sent_by_alias, view, entered_view_at cố ý không có DEFAULT: ứng dụng đặt tường minh (DM-27, DM-28, DM-30).
CREATE TABLE alias_message_state (
  alias_id uuid NOT NULL,
  gmail_message_id text NOT NULL,
  read boolean NOT NULL,
  -- DSN-1/DM-28: cờ theo từng alias, tách Inbox và Sent trong view active.
  sent_by_alias boolean NOT NULL,
  view message_view NOT NULL,
  view_before_trash message_view_before_trash NULL,
  -- DSN-1/DM-30: thời điểm thư vào view, không phải giờ chèn dòng.
  entered_view_at timestamptz NOT NULL,
  CONSTRAINT alias_message_state_pkey PRIMARY KEY (alias_id, gmail_message_id),
  -- CASCADE: xóa cứng tài khoản xóa trạng thái thư của nó (RZ-29).
  CONSTRAINT alias_message_state_alias_id_fkey FOREIGN KEY (alias_id) REFERENCES account (id) ON DELETE CASCADE,
  -- DSN-1/DM-29: view_before_trash không NULL khi và chỉ khi view = trash.
  CONSTRAINT alias_message_state_view_before_trash_check CHECK ((view = 'trash') = (view_before_trash IS NOT NULL))
);

-- Truy vấn view của RZ-51. Khóa chính đã phục vụ tra theo (alias_id, gmail_message_id).
CREATE INDEX alias_message_state_alias_id_view_idx ON alias_message_state (alias_id, view);

-- DSN-1/DM-35: chỉ metadata, không có tiêu đề, snippet, tên hiển thị người gửi hay nội dung (IC-04, DEC-18).
CREATE TABLE message_index (
  hub_id uuid NOT NULL,
  -- id thư Gmail chỉ duy nhất trong một hộp thư, tức theo hub.
  id text NOT NULL,
  thread_id text NOT NULL,
  -- internalDate của Gmail, mili giây.
  internal_date bigint NOT NULL,
  -- Địa chỉ đã tách theo header To, Cc, Delivered-To, Bcc không lưu (RZ-45, RZ-52).
  -- Cả ba danh sách NOT NULL DEFAULT '{}' theo ý DSN-1 0.1.2 (DM-35).
  to_addresses text[] NOT NULL DEFAULT '{}',
  cc_addresses text[] NOT NULL DEFAULT '{}',
  delivered_to text[] NOT NULL DEFAULT '{}',
  -- Chỉ địa chỉ, không tên hiển thị, chỉ dùng khi label có SENT (RZ-45).
  from_address text NULL,
  labels text[] NOT NULL DEFAULT '{}',
  CONSTRAINT message_index_pkey PRIMARY KEY (hub_id, id),
  -- RESTRICT: xóa hub còn chỉ mục bị từ chối.
  CONSTRAINT message_index_hub_id_fkey FOREIGN KEY (hub_id) REFERENCES hub (id) ON DELETE RESTRICT,
  -- RZ-46: địa chỉ chuẩn hóa trim().toLowerCase(). NULL qua được CHECK. Ranh giới đã biết: btrim của Postgres chỉ cắt
  -- dấu cách nên chuỗi rỗng và tab cuối qua CHECK; chuẩn hóa thật ở CMP-07 theo RZ-46, CHECK chỉ là lớp chặn cuối.
  CONSTRAINT message_index_from_address_normalized_check CHECK (from_address = lower(btrim(from_address)))
);

-- Keyset (internalDate, thread_id) của RZ-51.
CREATE INDEX message_index_hub_id_internal_date_thread_id_idx ON message_index (hub_id, internal_date DESC, thread_id);

-- DSN-1/DM-35: khóa chính gồm source để một thư có đồng thời nguồn gửi cùng hub và nguồn nhập;
-- ghi bằng ON CONFLICT DO NOTHING nên chạy lại nhập không lỗi.
CREATE TABLE message_ownership (
  alias_id uuid NOT NULL,
  gmail_message_id text NOT NULL,
  source message_ownership_source NOT NULL,
  import_run_id uuid NULL,
  CONSTRAINT message_ownership_pkey PRIMARY KEY (alias_id, gmail_message_id, source),
  CONSTRAINT message_ownership_alias_id_fkey FOREIGN KEY (alias_id) REFERENCES account (id) ON DELETE CASCADE,
  -- RESTRICT: xóa lượt chạy còn được tham chiếu bị từ chối.
  CONSTRAINT message_ownership_import_run_id_fkey FOREIGN KEY (import_run_id) REFERENCES import_run (id) ON DELETE RESTRICT,
  -- import_run_id không NULL khi và chỉ khi source = import_run.
  CONSTRAINT message_ownership_import_run_id_source_check CHECK ((source = 'import_run') = (import_run_id IS NOT NULL))
);

-- Chỉ mục cho khóa ngoại import_run_id.
CREATE INDEX message_ownership_import_run_id_idx ON message_ownership (import_run_id);
