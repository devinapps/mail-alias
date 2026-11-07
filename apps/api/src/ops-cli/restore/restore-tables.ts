// DSN-1/RZ-83 mục 3, DEC-20: các bảng được khôi phục từ bản sao lưu, xếp cha trước con (thứ tự ghi; xóa đi ngược lại).
// `key` là khóa chính để ghi đè theo khóa và chỉ xóa dòng không có trong bản sao lưu; null khi bảng không có khóa
// (DM không nêu khóa): khi đó thay toàn bộ dòng của bảng, an toàn vì không bảng nào tham chiếu tới chúng.
// Bảng mới phải vào đây (DSN-2/RSK-03, DSN-3/RSK-02); bảng vận hành và audit_entry, security_history, release, session thì không.
export interface RestoredTable {
  readonly name: string;
  readonly key: readonly string[] | null;
}

export const RESTORED_TABLES: readonly RestoredTable[] = [
  { name: 'hub', key: ['id'] },
  { name: 'account', key: ['id'] },
  { name: 'provisioning_step', key: ['account_id', 'step'] },
  { name: 'cleanup_leftover', key: ['id'] },
  { name: 'password_reset_notice', key: ['id'] },
  { name: 'announcement', key: ['id'] },
  { name: 'announcement_failure', key: ['announcement_id', 'account_id'] },
  { name: 'reconciliation_run', key: ['id'] },
  { name: 'reconciliation_item', key: ['id'] },
  { name: 'import_run', key: ['id'] },
  { name: 'import_run_item', key: null },
  { name: 'import_run_error', key: null },
  { name: 'alias_message_state', key: ['alias_id', 'gmail_message_id'] },
  { name: 'message_index', key: ['hub_id', 'id'] },
  { name: 'message_ownership', key: ['alias_id', 'gmail_message_id', 'source'] },
];
