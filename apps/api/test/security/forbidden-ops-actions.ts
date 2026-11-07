// PLAN-5/TK-19: danh sách việc vận hành app không được làm (SPEC-4/R-23, quyền P-03 tới P-08: alias và admin đều N, chỉ Operator ngoài app).
// Một tệp duy nhất: test API (no-ops-surface.test.ts) đối chiếu MỌI route Nest đăng ký và test web (no-ops-screens.test.ts) đối chiếu mọi
// đường dẫn màn hình với `pattern`, nên route hay màn hình mới trùng một việc ở đây tự làm test đỏ. Thêm việc vận hành mới thì thêm vào đây.
// `probes` là các yêu cầu một phiên alias hay admin có thể thử để làm việc đó qua app.

export interface OpsProbe {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
}

export interface ForbiddenOpsAction {
  // Mã quyền SPEC-4 của việc này.
  permission: string;
  label: string;
  pattern: RegExp;
  probes: readonly OpsProbe[];
}

export const FORBIDDEN_OPS_ACTIONS: readonly ForbiddenOpsAction[] = [
  {
    permission: 'SPEC-4/P-03',
    label: 'gửi cảnh báo thử',
    pattern: /alert|canh-bao|test-?alert/i,
    probes: [
      { method: 'POST', path: '/api/ops/alert-test' },
      { method: 'POST', path: '/api/admin/alerts/test' },
      { method: 'POST', path: '/api/health/test-alert' },
    ],
  },
  {
    permission: 'SPEC-4/P-04',
    label: 'rollback',
    pattern: /rollback/i,
    probes: [
      { method: 'POST', path: '/api/ops/rollback' },
      { method: 'POST', path: '/api/admin/release/rollback' },
    ],
  },
  {
    permission: 'SPEC-4/P-05',
    label: 'khôi phục bản sao lưu',
    pattern: /restore|backup|khoi-phuc|sao-luu/i,
    probes: [
      { method: 'POST', path: '/api/ops/restore-backup', body: { at: '2026-10-27T10:00:00Z' } },
      { method: 'POST', path: '/api/admin/backups/restore', body: { at: '2026-10-27T10:00:00Z' } },
    ],
  },
  {
    permission: 'SPEC-4/P-06',
    label: 'đổi cài đặt hoặc feature switch',
    pattern: /settings|feature|config|cai-dat/i,
    probes: [
      { method: 'PUT', path: '/api/admin/settings', body: { name: 'mail.temp_dir', value: '/tmp' } },
      { method: 'PATCH', path: '/api/ops/settings', body: { name: 'mail.temp_dir', value: '/tmp' } },
      { method: 'PUT', path: '/api/admin/features/mail', body: { enabled: false } },
      { method: 'POST', path: '/api/ops/feature-switch', body: { name: 'mail', enabled: false } },
    ],
  },
  {
    permission: 'SPEC-4/P-07',
    label: 'chạy lại kiểm live',
    pattern: /live-?check|recheck|smoke|release/i,
    probes: [
      { method: 'POST', path: '/api/ops/live-check', body: { version: 'v2' } },
      { method: 'POST', path: '/api/admin/release/recheck', body: { version: 'v2' } },
      { method: 'POST', path: '/api/ops/release/v2/live-check' },
    ],
  },
  {
    permission: 'SPEC-4/P-08',
    label: 'đổi công tắc bằng chứng mời mail',
    pattern: /invite-?proof|invite_proof|switch/i,
    probes: [
      { method: 'POST', path: '/api/ops/invite-proof-switch', body: { value: 'off' } },
      { method: 'PUT', path: '/api/admin/settings/invite_proof_enabled', body: { value: false } },
      { method: 'PATCH', path: '/api/admin/invite-proof', body: { enabled: true } },
    ],
  },
];

// Route nghiệp vụ trùng từ khóa nhưng không phải việc vận hành. Chỉ thêm khi có rule nghiệp vụ nêu rõ; mỗi mục ghi lý do.
export const NOT_OPS_ROUTES: Readonly<Record<string, string>> = {
  'GET /api/config/limits': 'chỉ đọc giới hạn tải lên cho giao diện, không đổi cấu hình',
  'POST /api/drive/items/restore': 'khôi phục mục Drive từ thùng rác, không phải khôi phục bản sao lưu',
  'POST /api/mail/threads/:threadId/restore': 'khôi phục hội thoại từ thùng rác, không phải khôi phục bản sao lưu',
  'POST /api/admin/upgrades/:address/rollback': 'hoàn tác nâng cấp alias (DSN-1/API-55, SPEC-2/R-23), không phải rollback production',
};
