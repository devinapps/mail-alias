// DSN-1/RZ-82, SPEC-4/R-06: các scope Google của backend khai báo ở MỘT chỗ này; mọi nơi khác (token, kiểm scope) lấy từ đây.
//
// Spec không liệt kê chuỗi scope. Hai scope được owner xác nhận ngày 2026-10-31 (PLAN-3/TK-06): `directory_user` (ghi user: alias, đổi
// primaryEmail, tạo và xóa user) và `gmail_settings_sharing` (tạo và xóa send-as). CÁC SCOPE CÒN LẠI CHƯA ĐƯỢC OWNER XÁC NHẬN: đó là cách đọc của
// TK-28 từ SPEC-2 (Directory, groupssettings, Gmail), SPEC-4/R-12 (Calendar và Drive chỉ readonly); PLAN-3, PLAN-4 và PLAN-5/TK-08 thêm hoặc đổi
// tại đây khi owner chốt.
export const GOOGLE_SCOPES = Object.freeze({
  directory_user_readonly: 'https://www.googleapis.com/auth/admin.directory.user.readonly',
  directory_user: 'https://www.googleapis.com/auth/admin.directory.user',
  directory_group: 'https://www.googleapis.com/auth/admin.directory.group',
  groups_settings: 'https://www.googleapis.com/auth/apps.groups.settings',
  gmail_modify: 'https://www.googleapis.com/auth/gmail.modify',
  gmail_settings_sharing: 'https://www.googleapis.com/auth/gmail.settings.sharing',
  gmail_send: 'https://www.googleapis.com/auth/gmail.send',
  // DSN-2/DEC-05, IC-07 (SRC-52#L28): scope ghi Calendar, chỉ CalendarClient (DSN-2/CMP-06) dùng; calendar_readonly giữ cho health check.
  calendar: 'https://www.googleapis.com/auth/calendar',
  calendar_readonly:'https://www.googleapis.com/auth/calendar.readonly',
  drive_readonly: 'https://www.googleapis.com/auth/drive.readonly',
  // DSN-3/DEC-01, DSN-3/IC-08 (SRC-57#L20): scope ghi Drive, chỉ DriveClient (DSN-3/CMP-04) dùng; drive_readonly giữ cho health check.
  drive_file: 'https://www.googleapis.com/auth/drive.file',
} as const);

export type GoogleScope = (typeof GOOGLE_SCOPES)[keyof typeof GOOGLE_SCOPES];

const KNOWN_SCOPES: ReadonlySet<string> = new Set(Object.values(GOOGLE_SCOPES));

export function isGoogleScope(value: unknown): value is GoogleScope {
  return typeof value === 'string' && KNOWN_SCOPES.has(value);
}
