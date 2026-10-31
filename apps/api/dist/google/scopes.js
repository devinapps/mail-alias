"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GOOGLE_SCOPES = void 0;
exports.isGoogleScope = isGoogleScope;
// DSN-1/RZ-82, SPEC-4/R-06: các scope Google của backend khai báo ở MỘT chỗ này; mọi nơi khác (token, kiểm scope) lấy từ đây.
//
// CHƯA ĐƯỢC OWNER XÁC NHẬN: spec không liệt kê chuỗi scope. Danh sách dưới đây là cách đọc của TK-28 từ SPEC-2 (Directory, groupssettings,
// Gmail), SPEC-4/R-12 (Calendar và Drive chỉ readonly); PLAN-3, PLAN-4 và PLAN-5/TK-08 thêm hoặc đổi tại đây khi owner chốt.
exports.GOOGLE_SCOPES = Object.freeze({
    directory_user_readonly: 'https://www.googleapis.com/auth/admin.directory.user.readonly',
    directory_group: 'https://www.googleapis.com/auth/admin.directory.group',
    groups_settings: 'https://www.googleapis.com/auth/apps.groups.settings',
    gmail_modify: 'https://www.googleapis.com/auth/gmail.modify',
    gmail_send: 'https://www.googleapis.com/auth/gmail.send',
    calendar_readonly: 'https://www.googleapis.com/auth/calendar.readonly',
    drive_readonly: 'https://www.googleapis.com/auth/drive.readonly',
});
const KNOWN_SCOPES = new Set(Object.values(exports.GOOGLE_SCOPES));
function isGoogleScope(value) {
    return typeof value === 'string' && KNOWN_SCOPES.has(value);
}
