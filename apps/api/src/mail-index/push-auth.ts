import { type KeyObject, createPublicKey } from 'node:crypto';
import type { Provider } from '@nestjs/common';
import { JwtOidcVerifier, OIDC_VERIFIER, type OidcKeyResolver, PUBSUB_OIDC_OPTIONS, type PubsubOidcOptions } from '../auth/pubsub-oidc.guard';
import { CONFIG } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';

// DSN-1/API-81, DSN-1/RZ-06: guard token OIDC đã có ở PLAN-2 (PubsubOidcGuard); tệp này chỉ cấp phần guard còn thiếu cho route push:
// nguồn khóa công khai thật của Google và cấu hình audience, service account.
export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';

// Giá trị do người làm chọn (spec không chốt): khoảng tối thiểu giữa hai lần gọi Google (kể cả lần lỗi) và tuổi tối đa của bộ khóa đã nhớ.
export const MIN_REFRESH_MS = 60_000;
export const MAX_KEY_AGE_MS = 60 * 60_000;
const FETCH_TIMEOUT_MS = 10_000;

export interface GoogleKeyResolverOptions {
  fetch?: typeof fetch;
  clock?: { now(): Date };
  url?: string;
  minRefreshMs?: number;
  maxAgeMs?: number;
}

interface Jwk {
  kid?: unknown;
  [field: string]: unknown;
}

// Hợp đồng của OidcKeyResolver (pubsub-oidc.guard.ts): `kid` do kẻ gửi token kiểm soát. Chỉ gọi Google khi bộ khóa đã nhớ quá tuổi
// hoặc khi gặp kid lạ, và không quá một lần mỗi minRefreshMs (lần lỗi cũng tính), nên request giả không khuếch đại thành gọi mạng.
// Trả undefined khi không có khóa; ném lỗi khi không lấy được (guard coi cả hai là 401).
export function googleKeyResolver(options: GoogleKeyResolverOptions = {}): OidcKeyResolver {
  const doFetch = options.fetch ?? fetch;
  const clock = options.clock ?? { now: () => new Date() };
  const url = options.url ?? GOOGLE_JWKS_URL;
  const minRefreshMs = options.minRefreshMs ?? MIN_REFRESH_MS;
  const maxAgeMs = options.maxAgeMs ?? MAX_KEY_AGE_MS;

  let keys = new Map<string, KeyObject>();
  let lastAttempt: number | undefined;
  let inFlight: Promise<void> | undefined;

  const refresh = (): Promise<void> => {
    if (inFlight) return inFlight;
    lastAttempt = clock.now().getTime();
    inFlight = (async () => {
      const response = await doFetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (!response.ok) throw new Error(`Không lấy được khóa công khai của Google (${response.status})`);
      const body = (await response.json()) as { keys?: Jwk[] };
      const next = new Map<string, KeyObject>();
      for (const jwk of body.keys ?? []) {
        if (typeof jwk.kid !== 'string') continue;
        try {
          next.set(jwk.kid, createPublicKey({ key: jwk as never, format: 'jwk' }));
        } catch {
          // Khóa không đọc được thì bỏ qua; kid đó sẽ không xác minh được.
        }
      }
      keys = next;
    })().finally(() => {
      inFlight = undefined;
    });
    return inFlight;
  };

  return async (kid) => {
    if (kid === undefined) return undefined;
    const now = clock.now().getTime();
    const stale = lastAttempt !== undefined && now - lastAttempt >= maxAgeMs;
    const known = keys.get(kid);
    if (known !== undefined && !stale) return known;
    if (lastAttempt === undefined || now - lastAttempt >= minRefreshMs) await refresh();
    return keys.get(kid);
  };
}

// Nhà cung cấp cho module có route push: cấu hình từ gmail_push của CONFIG (bắt buộc từ PLAN-4/TK-04) và bộ kiểm JWT dùng khóa Google.
export const pushAuthProviders: Provider[] = [
  {
    provide: PUBSUB_OIDC_OPTIONS,
    inject: [CONFIG],
    useFactory: (config: AppConfig): PubsubOidcOptions => ({
      audience: config.gmail_push.oidc_audience,
      serviceAccount: config.gmail_push.oidc_service_account,
    }),
  },
  {
    provide: OIDC_VERIFIER,
    useFactory: () => new JwtOidcVerifier({ keys: googleKeyResolver(), clock: { now: () => new Date() } }),
  },
];
