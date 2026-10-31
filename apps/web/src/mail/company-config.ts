// DSN-1/RZ-51: múi giờ công ty của web lấy từ khóa companyTimezone của /config.json do web-static sinh
// (PLAN-4 Notes). Không có khóa, giá trị không phải múi giờ hợp lệ hay config.json lỗi thì dùng GMT+7:
// quyết định của owner là múi giờ hiển thị của web là Asia/Ho_Chi_Minh.
export const DEFAULT_COMPANY_TIMEZONE = 'Asia/Ho_Chi_Minh';

let loading: Promise<string> | undefined;

function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value === '') return false;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

async function fetchTimezone(): Promise<string | undefined> {
  try {
    const response = await fetch('/config.json', { cache: 'no-store' });
    if (!response.ok) return undefined;
    const { companyTimezone } = (await response.json()) as { companyTimezone?: unknown };
    return isValidTimeZone(companyTimezone) ? companyTimezone : DEFAULT_COMPANY_TIMEZONE;
  } catch {
    return undefined;
  }
}

// Một lần cho mỗi lần tải trang; lần lỗi không được nhớ để lần sau thử lại.
export function loadCompanyTimezone(): Promise<string> {
  loading ??= fetchTimezone().then((timezone) => {
    if (timezone === undefined) loading = undefined;
    return timezone ?? DEFAULT_COMPANY_TIMEZONE;
  });
  return loading;
}

export function resetCompanyTimezone(): void {
  loading = undefined;
}
