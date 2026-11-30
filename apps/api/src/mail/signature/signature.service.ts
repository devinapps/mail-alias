import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../../common/errors/error-codes';
import type { Session } from '../../common/guards/session.guard';
import { createLogger } from '../../common/logging/logger';
import { PG_POOL } from '../../db/db.module';
import { detectLogoType, logoSha256, MAX_LOGO_BYTES, type LogoType } from './logo';
import { sanitizeSignature } from './signature-sanitizer';

const logger = createLogger().child({ component: 'signature' });

// DSN-1/DM-49: tối đa 10 000 code point HTML sau khi lọc (RZ-102).
export const MAX_SIGNATURE_CODE_POINTS = 10_000;

export interface SignatureView {
  html: string;
  autoInsert: boolean;
  logo: { sha256: string; type: LogoType } | null;
}

interface SignatureRow {
  html: string;
  auto_insert: boolean;
  logo_type: LogoType | null;
  logo_sha256: string | null;
}

const unavailable = (): AppError => new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
const logoInvalid = (): AppError => new AppError('LOGO_INVALID', 400);

// DSN-1/CMP-19, RZ-101: mọi truy vấn alias_signature khóa theo session.accountId; không nhận địa chỉ hay id từ trình duyệt.
// Log chỉ ghi kết quả (không html, không byte logo).
@Injectable()
export class SignatureService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  private async row(accountId: string): Promise<SignatureRow | undefined> {
    try {
      const result = await this.pool.query<SignatureRow>('SELECT html, auto_insert, logo_type, logo_sha256 FROM alias_signature WHERE account_id = $1', [accountId]);
      return result.rows[0];
    } catch (error) {
      logger.warn({ err: error }, 'Đọc chữ ký thất bại');
      throw unavailable();
    }
  }

  // DSN-1/API-100, SPEC-3/R-36: dòng chưa có là chữ ký rỗng, autoInsert true; html được lọc lại theo allowlist hiện hành (RZ-102).
  async get(session: Session): Promise<SignatureView> {
    const row = await this.row(session.accountId);
    if (!row) return { html: '', autoInsert: true, logo: null };
    return {
      html: sanitizeSignature(row.html, row.logo_sha256).html,
      autoInsert: row.auto_insert,
      logo: row.logo_sha256 !== null && row.logo_type !== null ? { sha256: row.logo_sha256, type: row.logo_type } : null,
    };
  }

  // DSN-1/API-101: lọc, rồi kiểm 10 000 code point trên bản đã lọc; ghi sau thắng.
  async save(session: Session, html: string, autoInsert: boolean): Promise<{ html: string; autoInsert: boolean; stripped: boolean }> {
    const current = await this.row(session.accountId);
    const cleaned = sanitizeSignature(html, current?.logo_sha256 ?? null);
    if ([...cleaned.html].length > MAX_SIGNATURE_CODE_POINTS) throw new AppError('SIGNATURE_TOO_LONG', 400);
    try {
      await this.pool.query(
        `INSERT INTO alias_signature (account_id, html, auto_insert) VALUES ($1, $2, $3)
         ON CONFLICT (account_id) DO UPDATE SET html = EXCLUDED.html, auto_insert = EXCLUDED.auto_insert, updated_at = now()`,
        [session.accountId, cleaned.html, autoInsert],
      );
    } catch (error) {
      logger.warn({ err: error }, 'Ghi chữ ký thất bại');
      throw unavailable();
    }
    return { html: cleaned.html, autoInsert, stripped: cleaned.stripped };
  }

  // DSN-1/API-102, RZ-103: kiểu theo magic bytes, tối đa 204 800 byte; logo mới thay logo cũ.
  async putLogo(session: Session, bytes: Buffer): Promise<{ sha256: string; type: LogoType }> {
    const type = detectLogoType(bytes);
    if (type === null || bytes.length > MAX_LOGO_BYTES) throw logoInvalid();
    const sha256 = logoSha256(bytes);
    try {
      await this.pool.query(
        `INSERT INTO alias_signature (account_id, logo, logo_type, logo_sha256) VALUES ($1, $2, $3, $4)
         ON CONFLICT (account_id) DO UPDATE SET logo = EXCLUDED.logo, logo_type = EXCLUDED.logo_type, logo_sha256 = EXCLUDED.logo_sha256, updated_at = now()`,
        [session.accountId, bytes, type, sha256],
      );
    } catch (error) {
      logger.warn({ err: error }, 'Ghi logo thất bại');
      throw unavailable();
    }
    return { sha256, type };
  }

  // DSN-1/API-103: chỉ logo hiện tại của chính alias; sha256 không khớp hay chưa có logo là null (404 ở controller).
  async getLogo(session: Session, sha256: string): Promise<{ bytes: Buffer; type: LogoType } | null> {
    try {
      const result = await this.pool.query<{ logo: Buffer; logo_type: LogoType }>(
        'SELECT logo, logo_type FROM alias_signature WHERE account_id = $1 AND logo_sha256 = $2',
        [session.accountId, sha256],
      );
      const row = result.rows[0];
      return row ? { bytes: row.logo, type: row.logo_type } : null;
    } catch (error) {
      logger.warn({ err: error }, 'Đọc logo thất bại');
      throw unavailable();
    }
  }

  // DSN-1/API-104: ảnh logo trong html đã lưu thành chữ alt ở lần lọc kế tiếp (sanitizeSignature không còn logo hiện tại).
  async deleteLogo(session: Session): Promise<void> {
    try {
      await this.pool.query('UPDATE alias_signature SET logo = NULL, logo_type = NULL, logo_sha256 = NULL, updated_at = now() WHERE account_id = $1', [session.accountId]);
    } catch (error) {
      logger.warn({ err: error }, 'Xóa logo thất bại');
      throw unavailable();
    }
  }
}
