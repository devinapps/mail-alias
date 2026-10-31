// DSN-1/RZ-10: mọi chuỗi giao diện nằm trong tệp này (tiếng Việt). Màn hình mới thêm khóa vào đây, không viết chữ trực tiếp trong component.
export const strings = {
  loadingSession: 'Đang tải…',
  sessionUnavailable: {
    message: 'Chưa kiểm tra được phiên đăng nhập.',
    retry: 'Thử lại',
  },
  login: {
    title: 'Đăng nhập',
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
