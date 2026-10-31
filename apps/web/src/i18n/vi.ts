// DSN-1/RZ-10: mọi chuỗi giao diện nằm trong tệp này (tiếng Việt). Màn hình mới thêm khóa vào đây, không viết chữ trực tiếp trong component.
export const strings = {
  loadingSession: 'Đang tải…',
  sessionUnavailable: {
    message: 'Chưa kiểm tra được phiên đăng nhập.',
    retry: 'Thử lại',
  },
  login: {
    title: 'Đăng nhập',
    // "Password updated" (SPEC-1/R-10): hiện sau khi đổi mật khẩu, vì mọi phiên đã bị thu hồi.
    passwordUpdated: 'Mật khẩu đã được cập nhật. Hãy đăng nhập lại bằng mật khẩu mới.',
    address: 'Địa chỉ email',
    password: 'Mật khẩu',
    submit: 'Đăng nhập',
    submitting: 'Đang đăng nhập…',
    // "Forgot password? Contact your admin" (SPEC-1/R-13); `link` là phần bấm được (mailto), không có đường đặt lại qua email.
    forgot: { text: 'Quên mật khẩu?', link: 'Liên hệ admin' },
    errors: {
      invalidCredentials: 'Địa chỉ hoặc mật khẩu không đúng.',
      tooManyAttempts: (minutes: number) => `Quá nhiều lần thử, thử lại sau ${minutes} phút`,
      notSetUp: 'Tài khoản chưa thiết lập đúng, liên hệ admin.',
      mailboxUnavailable: (referenceId: string) => `Hộp thư tạm thời không truy cập được, đội vận hành đã được báo. Mã tham chiếu: ${referenceId}`,
      unexpected: 'Không đăng nhập được. Hãy thử lại.',
      reference: (referenceId: string) => `Mã tham chiếu: ${referenceId}`,
    },
  },
  changePassword: {
    title: 'Đổi mật khẩu',
    current: 'Mật khẩu hiện tại',
    next: 'Mật khẩu mới',
    confirm: 'Nhập lại mật khẩu mới',
    submit: 'Đổi mật khẩu',
    submitting: 'Đang đổi…',
    rulesLabel: 'Yêu cầu của mật khẩu mới',
    // Dấu hiện trước mỗi luật khi gõ: đã đạt hay chưa đạt.
    met: '✓',
    unmet: '✗',
    // Mỗi luật của DSN-1/RZ-04, viết như một yêu cầu: dùng cho cả danh sách khi gõ lẫn danh sách máy chủ trả về.
    rules: {
      too_short: 'Có ít nhất 8 ký tự',
      too_long: 'Có nhiều nhất 128 ký tự',
      missing_lowercase: 'Có chữ thường',
      missing_uppercase: 'Có chữ hoa',
      missing_digit: 'Có chữ số',
      missing_special: 'Có ký tự đặc biệt',
      control_character: 'Không chứa ký tự điều khiển',
    },
    errors: {
      mismatch: 'Mật khẩu nhập lại không khớp với mật khẩu mới.',
      currentIncorrect: 'Mật khẩu hiện tại không đúng.',
      unchanged: 'Mật khẩu mới phải khác mật khẩu hiện tại.',
      policy: 'Mật khẩu mới chưa đạt các yêu cầu sau:',
      unexpected: 'Không đổi được mật khẩu. Hãy thử lại.',
    },
  },
  resetNotices: {
    label: 'Thông báo đặt lại mật khẩu',
  },
  securityHistory: {
    title: 'Lịch sử bảo mật',
    link: 'Lịch sử bảo mật',
    empty: 'Chưa có hoạt động nào.',
    failed: 'Không tải được lịch sử bảo mật. Hãy thử lại.',
    more: 'Xem thêm',
    retry: 'Thử lại',
    // Kiểu bản ghi mà web chưa có nhãn riêng: không hiện mã tiếng Anh của máy chủ.
    otherKind: 'Hoạt động khác',
    columns: { kind: 'Loại', actor: 'Người thực hiện', at: 'Thời điểm', sourceIp: 'Địa chỉ nguồn' },
    kinds: { login: 'Đăng nhập', password_reset: 'Đặt lại mật khẩu' },
  },
  inbox: {
    title: 'Hộp thư',
  },
  admin: {
    title: 'Quản trị',
  },
  logout: {
    button: 'Đăng xuất',
    failed: 'Không đăng xuất được. Hãy thử lại.',
  },
} as const;
