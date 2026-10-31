// DSN-1/RZ-10: mọi chuỗi giao diện nằm trong tệp này (tiếng Việt). Màn hình mới thêm khóa vào đây, không viết chữ trực tiếp trong component.
export const strings = {
  loadingSession: 'Đang tải…',
  sessionUnavailable: {
    message: 'Chưa kiểm tra được phiên đăng nhập.',
    retry: 'Thử lại',
  },
  login: {
    title: 'Đăng nhập',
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
