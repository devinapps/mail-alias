import { useEffect, useState } from 'react';

// DSN-1/RZ-13, DSN-1/DM-43: /config.json do web-static sinh từ biến môi trường lúc khởi động; đổi giá trị không cần build lại web.
export interface RuntimeConfig {
  supportContactEmail: string | undefined;
}

// Địa chỉ đi vào href `mailto:` nên chỉ nhận dạng đơn giản (không có ?, &, khoảng trắng, dấu phẩy: không thêm được người nhận hay tiêu đề).
const SUPPORT_EMAIL = /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

let loading: Promise<RuntimeConfig> | undefined;

async function fetchConfig(): Promise<RuntimeConfig | undefined> {
  try {
    const response = await fetch('/config.json', { cache: 'no-store' });
    if (!response.ok) return undefined;
    const { supportContactEmail } = (await response.json()) as { supportContactEmail?: unknown };
    return { supportContactEmail: typeof supportContactEmail === 'string' && SUPPORT_EMAIL.test(supportContactEmail) ? supportContactEmail : undefined };
  } catch {
    return undefined;
  }
}

// Một lần cho mỗi lần tải trang; lần lỗi không được nhớ để lần mở trang sau thử lại.
export function loadRuntimeConfig(): Promise<RuntimeConfig> {
  loading ??= fetchConfig().then((config) => {
    if (config === undefined) loading = undefined;
    return config ?? { supportContactEmail: undefined };
  });
  return loading;
}

export function resetRuntimeConfig(): void {
  loading = undefined;
}

export function useSupportContactEmail(): string | undefined {
  const [email, setEmail] = useState<string | undefined>();
  useEffect(() => {
    let current = true;
    void loadRuntimeConfig().then((config) => current && setEmail(config.supportContactEmail));
    return () => {
      current = false;
    };
  }, []);
  return email;
}
