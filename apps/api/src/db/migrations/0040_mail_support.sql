-- Migration 0040: hai bảng bổ trợ thư mà DSN-1 chưa có DM (PLAN-4/TK-05, mục Notes của PLAN-4).
-- Chỉ thêm, không sửa hay xóa gì đã có (DSN-1/RZ-79). Cần hub, account của 0001.
-- Số 0040 do PLAN-4 chốt, xa dải 0001 tới 0009; bộ chạy migration chạy theo thứ tự tên tệp.

-- DSN-1/RSK-02: đồng bộ bù theo historyId cuối của từng hub. Không có DM cho giá trị này.
-- history_id là bigint: historyId của Gmail là số nguyên không dấu, ứng dụng so sánh theo số (cùng cách với internal_date ở 0007).
-- watch_expires_at NULL khi hub chưa đăng ký users.watch; updated_at mặc định là giờ chèn dòng, ứng dụng đặt lại khi ghi.
CREATE TABLE mail_sync_cursor (
  hub_id uuid NOT NULL,
  history_id bigint NOT NULL,
  watch_expires_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mail_sync_cursor_pkey PRIMARY KEY (hub_id),
  -- RESTRICT: dòng hub không bao giờ bị xóa (DM-07); xóa hub còn con trỏ bị từ chối.
  CONSTRAINT mail_sync_cursor_hub_id_fkey FOREIGN KEY (hub_id) REFERENCES hub (id) ON DELETE RESTRICT
);

-- Tên kiểu là lựa chọn của migration; RZ-54 chỉ nêu hai trạng thái.
CREATE TYPE mail_send_state AS ENUM ('sending', 'sent');

-- DSN-1/RZ-54: sổ gửi theo bản soạn (idempotencyKey). DM-31 nói bản soạn không có bảng riêng nên sổ này là chỗ khóa dòng.
-- draft_id là định danh bản soạn do máy khách đặt, kiểu text, nên chỉ duy nhất trong một alias: khóa chính là
-- (alias_id, draft_id) để alias B dùng trùng idempotencyKey của alias A không đụng dòng của A.
-- rfc822_message_id là header Message-ID đã gán cho lần gửi, để trước khi gửi lại tìm trong Sent của hub (RZ-54).
-- state không có DEFAULT: ứng dụng đặt tường minh khi khóa dòng.
CREATE TABLE mail_send_ledger (
  draft_id text NOT NULL,
  alias_id uuid NOT NULL,
  rfc822_message_id text NOT NULL,
  state mail_send_state NOT NULL,
  -- NULL khi còn sending; có khi đã sent để trả lại kết quả cũ.
  gmail_message_id text NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Khóa chính dẫn đầu bằng alias_id nên cũng là chỉ mục phục vụ khóa ngoại alias_id, không cần chỉ mục riêng.
  CONSTRAINT mail_send_ledger_pkey PRIMARY KEY (alias_id, draft_id),
  -- CASCADE: xóa cứng tài khoản xóa sổ gửi của nó (RZ-29).
  CONSTRAINT mail_send_ledger_alias_id_fkey FOREIGN KEY (alias_id) REFERENCES account (id) ON DELETE CASCADE,
  -- gmail_message_id không NULL khi và chỉ khi state = sent.
  CONSTRAINT mail_send_ledger_gmail_message_id_state_check CHECK ((state = 'sent') = (gmail_message_id IS NOT NULL))
);
