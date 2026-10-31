// PLAN-3/TK-05: các cổng được tiêm của luồng tạo tài khoản. Chính sách mật khẩu và việc cấp phát là việc của task khác nên validator và controller
// chỉ biết hình dạng ở đây.

// SPEC-1/R-04, DSN-1/RZ-04: cổng chính sách mật khẩu. Bản thật là validatePasswordPolicy của PLAN-2 (auth/password-policy.ts), AccountsModule gắn vào.
// Trả MỌI luật bị vi phạm (rỗng khi đạt) để phản hồi 400 nêu từng luật (SPEC-2/R-02).
export const PASSWORD_POLICY_PORT = Symbol('PASSWORD_POLICY_PORT');

export interface PasswordPolicyPort {
  validate(password: string): readonly string[];
}

// Đầu vào đã qua kiểm của route tạo alias (DSN-1/API-31): địa chỉ đã bỏ trắng hai đầu và lowercase, tên hiển thị đã bỏ trắng hai đầu và chuẩn hóa NFC,
// mật khẩu nguyên văn (băm ở bước INSERT, DSN-1/RZ-03). Hub mới chỉ đúng dạng id; hub enabled và còn chỗ do giữ chỗ RZ-25 kiểm trong giao dịch.
export interface ValidatedAliasInput {
  address: string;
  displayName: string;
  hubId: string;
  password: string;
}

// DSN-1/API-31: 202 {account_id, state: setup_incomplete, steps[]}.
export interface CreateAliasResult {
  account_id: string;
  state: 'setup_incomplete';
  steps: readonly unknown[];
}

// Cổng cấp phát do PLAN-3/TK-15 hiện thực, gồm kiểm directory, giữ chỗ, INSERT và cấp phát Google. Controller chỉ gọi sau khi mọi kiểm đầu vào đạt.
// Chưa có hiện thực thì route trả 501 NOT_IMPLEMENTED, không ghi gì và không gọi Google.
export const CREATE_ACCOUNT_PORT = Symbol('CREATE_ACCOUNT_PORT');

export interface CreateAccountPort {
  createAlias(input: ValidatedAliasInput): Promise<CreateAliasResult>;
}
