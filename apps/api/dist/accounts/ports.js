"use strict";
// PLAN-3/TK-05: các cổng được tiêm của luồng tạo tài khoản. Chính sách mật khẩu và việc cấp phát là việc của task khác nên validator và controller
// chỉ biết hình dạng ở đây.
Object.defineProperty(exports, "__esModule", { value: true });
exports.CREATE_ACCOUNT_PORT = exports.PASSWORD_POLICY_PORT = void 0;
// SPEC-1/R-04, DSN-1/RZ-04: cổng chính sách mật khẩu. Bản thật là validatePasswordPolicy của PLAN-2 (auth/password-policy.ts), AccountsModule gắn vào.
// Trả MỌI luật bị vi phạm (rỗng khi đạt) để phản hồi 400 nêu từng luật (SPEC-2/R-02).
exports.PASSWORD_POLICY_PORT = Symbol('PASSWORD_POLICY_PORT');
// Cổng cấp phát do PLAN-3/TK-15 hiện thực, gồm kiểm directory, giữ chỗ, INSERT và cấp phát Google. Controller chỉ gọi sau khi mọi kiểm đầu vào đạt.
// Chưa có hiện thực thì route trả 501 NOT_IMPLEMENTED, không ghi gì và không gọi Google.
exports.CREATE_ACCOUNT_PORT = Symbol('CREATE_ACCOUNT_PORT');
