// SPEC-1/R-06 (bản 0.2.2), DSN-1/RZ-06: danh sách công khai được review. Thêm một dòng ở đây là một quyết định review, không phải
// tiện tay: route @Public() không có dòng ở đây thì test public-routes.test.ts đỏ.
export interface ReviewedRoute {
  method: 'GET' | 'POST';
  path: string;
  // Nguồn chống đỡ việc route này được miễn phiên.
  basis: string;
}

// Endpoint SSO công khai (SPEC-1/R-06) chưa có dòng: DSN-1 chưa nêu đường dẫn nào; PLAN của SSO thêm khi tạo route.
export const REVIEWED_PUBLIC_ROUTES: readonly ReviewedRoute[] = [
  { method: 'POST', path: '/api/auth/login', basis: 'SPEC-1/R-06, DSN-1/API-01' },
  { method: 'POST', path: '/api/auth/logout', basis: 'SPEC-1/R-06, DSN-1/API-02' },
  { method: 'GET', path: '/api/health/live', basis: 'SPEC-1/R-06, DSN-1/API-90' },
  { method: 'POST', path: '/internal/gmail/push', basis: 'SPEC-1/R-06, DSN-1/API-81' },
];
