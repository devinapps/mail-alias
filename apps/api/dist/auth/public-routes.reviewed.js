"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.REVIEWED_PUBLIC_ROUTES = void 0;
// Endpoint SSO công khai (SPEC-1/R-06) chưa có dòng: DSN-1 chưa nêu đường dẫn nào; PLAN của SSO thêm khi tạo route.
exports.REVIEWED_PUBLIC_ROUTES = [
    { method: 'POST', path: '/api/auth/login', basis: 'SPEC-1/R-06, DSN-1/API-01' },
    { method: 'POST', path: '/api/auth/logout', basis: 'SPEC-1/R-06, DSN-1/API-02' },
    { method: 'GET', path: '/api/health/live', basis: 'SPEC-1/R-06, DSN-1/API-90' },
    { method: 'POST', path: '/internal/gmail/push', basis: 'SPEC-1/R-06, DSN-1/API-81' },
];
