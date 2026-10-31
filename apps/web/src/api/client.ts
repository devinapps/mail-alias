// Client API của web. Cookie phiên là HttpOnly nên trình duyệt tự gửi; `credentials: 'same-origin'` giữ đúng điều đó.
type UnauthorizedHandler = () => void;

const unauthorizedHandlers = new Set<UnauthorizedHandler>();

// SPEC-1/R-05, DSN-1/RZ-05: mọi request nhận 401 báo cho các bên đăng ký (kho phiên xóa dữ liệu, route guard về đăng nhập).
export function onUnauthorized(handler: UnauthorizedHandler): void {
  unauthorizedHandlers.add(handler);
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(path, { ...init, credentials: 'same-origin' });
  if (response.status === 401) for (const handler of unauthorizedHandlers) handler();
  return response;
}
