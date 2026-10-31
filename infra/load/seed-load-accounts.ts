// Mẫu địa chỉ của 180 alias seed cho kiểm tải (PLAN-2/TK-27, DSN-1/RZ-85); kịch bản login.k6.js dùng cùng mẫu cho người dùng ảo thứ n.
// Việc tạo các tài khoản này trên staging (cùng một mật khẩu LOAD_PASSWORD, mỗi tài khoản một hub đã có) chờ owner dựng xong staging.
export const LOAD_ACCOUNT_COUNT = 180;

export const loadAccountAddress = (index: number, domain: string): string => `load-${String(index).padStart(3, '0')}@${domain}`;
