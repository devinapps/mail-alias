"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ROLE_PREFIXES = void 0;
exports.requiredRoleFor = requiredRoleFor;
exports.unlabelledRoutes = unlabelledRoutes;
// SPEC-1/R-16, DSN-1/RZ-16: tiền tố route và vai trò duy nhất được vào. Controller dưới các tiền tố này phải khai @Roles đúng vai trò;
// test role-coverage quét mọi route của app, nên PLAN nào thêm controller mà quên @Roles sẽ làm test đỏ.
exports.ROLE_PREFIXES = [
    { prefix: '/api/admin', role: 'admin' },
    { prefix: '/api/mail', role: 'alias' },
    { prefix: '/api/calendar', role: 'alias' },
    { prefix: '/api/files', role: 'alias' },
    { prefix: '/api/docs', role: 'alias' },
    { prefix: '/api/sso', role: 'alias' },
];
// Vai trò bắt buộc của một đường dẫn route (khớp nguyên tiền tố hoặc tiền tố + '/'), null nếu không thuộc nhóm nào.
function requiredRoleFor(path) {
    // Express mặc định không phân biệt hoa thường: '/api/Mail/x' cũng phục vụ '/api/mail/x'.
    const lower = path.toLowerCase();
    const match = exports.ROLE_PREFIXES.find(({ prefix }) => lower === prefix || lower.startsWith(`${prefix}/`));
    return match?.role ?? null;
}
// Route dưới tiền tố mà không khai đúng một vai trò bắt buộc, hoặc lại là route công khai (công khai bỏ qua phiên nên không thể là route theo vai trò).
function unlabelledRoutes(routes) {
    return routes
        .filter((route) => {
        // Đoạn đầu dưới /api là tham số hoặc wildcard ('/api/:section/x', '/api/*') có thể khớp tiền tố có vai trò mà bảng không thấy: luôn bị bắt.
        if (/^\/api\/(:|\*)/.test(route.path))
            return true;
        const required = requiredRoleFor(route.path);
        if (required === null)
            return false;
        return route.public || route.roles === undefined || route.roles.length !== 1 || route.roles[0] !== required;
    })
        .map((route) => `${route.method} ${route.path}`);
}
