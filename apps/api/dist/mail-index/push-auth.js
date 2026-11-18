"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.pushAuthProviders = exports.MAX_KEY_AGE_MS = exports.MIN_REFRESH_MS = exports.GOOGLE_JWKS_URL = void 0;
exports.googleKeyResolver = googleKeyResolver;
const node_crypto_1 = require("node:crypto");
const pubsub_oidc_guard_1 = require("../auth/pubsub-oidc.guard");
const config_module_1 = require("../common/config/config.module");
// DSN-1/API-81, DSN-1/RZ-06: guard token OIDC đã có ở PLAN-2 (PubsubOidcGuard); tệp này chỉ cấp phần guard còn thiếu cho route push:
// nguồn khóa công khai thật của Google và cấu hình audience, service account.
exports.GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
// Giá trị do người làm chọn (spec không chốt): khoảng tối thiểu giữa hai lần gọi Google (kể cả lần lỗi) và tuổi tối đa của bộ khóa đã nhớ.
exports.MIN_REFRESH_MS = 60_000;
exports.MAX_KEY_AGE_MS = 60 * 60_000;
const FETCH_TIMEOUT_MS = 10_000;
// Hợp đồng của OidcKeyResolver (pubsub-oidc.guard.ts): `kid` do kẻ gửi token kiểm soát. Chỉ gọi Google khi bộ khóa đã nhớ quá tuổi
// hoặc khi gặp kid lạ, và không quá một lần mỗi minRefreshMs (lần lỗi cũng tính), nên request giả không khuếch đại thành gọi mạng.
// Trả undefined khi không có khóa; ném lỗi khi không lấy được (guard coi cả hai là 401).
function googleKeyResolver(options = {}) {
    const doFetch = options.fetch ?? fetch;
    const clock = options.clock ?? { now: () => new Date() };
    const url = options.url ?? exports.GOOGLE_JWKS_URL;
    const minRefreshMs = options.minRefreshMs ?? exports.MIN_REFRESH_MS;
    const maxAgeMs = options.maxAgeMs ?? exports.MAX_KEY_AGE_MS;
    let keys = new Map();
    let lastAttempt;
    let inFlight;
    const refresh = () => {
        if (inFlight)
            return inFlight;
        lastAttempt = clock.now().getTime();
        inFlight = (async () => {
            const response = await doFetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
            if (!response.ok)
                throw new Error(`Không lấy được khóa công khai của Google (${response.status})`);
            const body = (await response.json());
            const next = new Map();
            for (const jwk of body.keys ?? []) {
                if (typeof jwk.kid !== 'string')
                    continue;
                try {
                    next.set(jwk.kid, (0, node_crypto_1.createPublicKey)({ key: jwk, format: 'jwk' }));
                }
                catch {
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
        if (kid === undefined)
            return undefined;
        const now = clock.now().getTime();
        const stale = lastAttempt !== undefined && now - lastAttempt >= maxAgeMs;
        const known = keys.get(kid);
        if (known !== undefined && !stale)
            return known;
        if (lastAttempt === undefined || now - lastAttempt >= minRefreshMs)
            await refresh();
        return keys.get(kid);
    };
}
// Nhà cung cấp cho module có route push: cấu hình từ gmail_push của CONFIG (bắt buộc từ PLAN-4/TK-04) và bộ kiểm JWT dùng khóa Google.
exports.pushAuthProviders = [
    {
        provide: pubsub_oidc_guard_1.PUBSUB_OIDC_OPTIONS,
        inject: [config_module_1.CONFIG],
        useFactory: (config) => ({
            audience: config.gmail_push.oidc_audience,
            serviceAccount: config.gmail_push.oidc_service_account,
        }),
    },
    {
        provide: pubsub_oidc_guard_1.OIDC_VERIFIER,
        useFactory: () => new pubsub_oidc_guard_1.JwtOidcVerifier({ keys: googleKeyResolver(), clock: { now: () => new Date() } }),
    },
];
