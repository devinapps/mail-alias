import { type KeyObject, verify } from 'node:crypto';
import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { unauthorized } from '../common/guards/session.guard';
import { createLogger } from '../common/logging/logger';

// SPEC-1/R-06, DSN-1/RZ-06, DSN-1/API-81: endpoint Gmail push không có phiên, chỉ nhận token OIDC của Pub/Sub; sai hoặc thiếu thì 401.
export interface PubsubOidcOptions {
  // Audience và service account của push subscription (cấu hình gmail_push). Thiếu một trong hai thì từ chối mọi token.
  audience?: string;
  serviceAccount?: string;
}
export const PUBSUB_OIDC_OPTIONS = Symbol('PUBSUB_OIDC_OPTIONS');

export interface OidcClaims {
  iss: string;
  aud: string | string[];
  exp: number;
  email?: string;
  email_verified?: boolean;
}

// Cổng kiểm chữ ký, issuer, audience và hạn của token; từ chối bằng cách ném lỗi.
export interface OidcVerifier {
  verify(token: string, audience: string): Promise<OidcClaims>;
}
export const OIDC_VERIFIER = Symbol('OIDC_VERIFIER');

// Khóa công khai theo `kid` của token. Nguồn khóa thật (chứng chỉ của Google) do PLAN của mail cấp; test dùng khóa sinh tại chỗ.
// Hợp đồng cho người viết nguồn khóa thật: `kid` do kẻ gửi token kiểm soát và được hỏi trước khi kiểm bất kỳ claim nào, nên nguồn
// khóa phải giới hạn số lần làm mới theo `kid` lạ (không để request giả khuếch đại thành gọi mạng tới Google); trả undefined khi
// không có khóa, ném lỗi khi không lấy được (guard coi cả hai là 401 và log lý do hạ tầng).
export type OidcKeyResolver = (kid: string | undefined) => Promise<KeyObject | undefined>;

const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'] as const;

class OidcRejected extends Error {}

function decodeJson(part: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // rơi xuống từ chối bên dưới
  }
  throw new OidcRejected();
}

// JWT RS256 bằng node:crypto. Chỉ nhận alg RS256 (không `none`, không HS256 ký bằng khóa công khai) và khóa RSA.
export class JwtOidcVerifier implements OidcVerifier {
  private readonly issuers: readonly string[];
  private readonly keys: OidcKeyResolver;
  private readonly clock: { now(): Date };

  constructor(options: { keys: OidcKeyResolver; clock: { now(): Date }; issuers?: readonly string[] }) {
    this.keys = options.keys;
    this.clock = options.clock;
    this.issuers = options.issuers ?? GOOGLE_ISSUERS;
  }

  async verify(token: string, audience: string): Promise<OidcClaims> {
    const parts = token.split('.');
    if (parts.length !== 3) throw new OidcRejected();
    const [head, body, signature] = parts as [string, string, string];
    const header = decodeJson(head);
    if (header.alg !== 'RS256') throw new OidcRejected();

    const key = await this.keys(typeof header.kid === 'string' ? header.kid : undefined);
    if (!key || key.type !== 'public' || key.asymmetricKeyType !== 'rsa') throw new OidcRejected();
    if (!verify('RSA-SHA256', Buffer.from(`${head}.${body}`), key, Buffer.from(signature, 'base64url'))) throw new OidcRejected();

    const claims = decodeJson(body);
    const { iss, aud, exp } = claims;
    if (typeof iss !== 'string' || !this.issuers.includes(iss)) throw new OidcRejected();
    if (!(aud === audience || (Array.isArray(aud) && aud.includes(audience)))) throw new OidcRejected();
    // Hết hạn đúng lúc exp (không có dung sai).
    if (typeof exp !== 'number' || !(exp * 1000 > this.clock.now().getTime())) throw new OidcRejected();
    return claims as unknown as OidcClaims;
  }
}

const BEARER = /^Bearer (\S+)$/i;

// Log phía server mang mã lý do tĩnh (không token, không claim): response luôn là 401 chung, nhưng vận hành cần phân biệt cấu hình thiếu
// với nguồn khóa hỏng. Từ chối thường (chữ ký, audience, hết hạn) là việc bình thường của kẻ gửi bậy nên không log ở đây.
let logger: ReturnType<typeof createLogger> | undefined;
const log = () => (logger ??= createLogger().child({ component: 'pubsub-oidc' }));

@Injectable()
export class PubsubOidcGuard implements CanActivate {
  constructor(
    @Inject(PUBSUB_OIDC_OPTIONS) private readonly options: PubsubOidcOptions,
    @Inject(OIDC_VERIFIER) private readonly verifier: OidcVerifier,
  ) {}

  // Mọi lý do từ chối cùng một 401, không nêu lý do. Lỗi của cổng kiểm (ví dụ không lấy được khóa) cũng là 401: không mở khi không kiểm được.
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { audience, serviceAccount } = this.options;
    if (!audience || !serviceAccount) {
      log().error({ reason: 'config_missing' }, 'Gmail push bị từ chối: thiếu gmail_push.oidc_audience hoặc oidc_service_account');
      throw unauthorized();
    }
    const header = context.switchToHttp().getRequest<{ headers?: Record<string, unknown> }>().headers?.authorization;
    const token = typeof header === 'string' ? BEARER.exec(header)?.[1] : undefined;
    if (token === undefined) throw unauthorized();

    let claims: OidcClaims;
    try {
      claims = await this.verifier.verify(token, audience);
    } catch (error) {
      if (!(error instanceof OidcRejected)) log().error({ reason: 'verifier_error', err: error }, 'Gmail push bị từ chối: cổng kiểm token lỗi');
      throw unauthorized();
    }
    if (claims.email_verified !== true || typeof claims.email !== 'string' || claims.email.toLowerCase() !== serviceAccount.toLowerCase()) {
      throw unauthorized();
    }
    return true;
  }
}
