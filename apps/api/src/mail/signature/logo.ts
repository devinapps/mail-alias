import { createHash } from 'node:crypto';

// SPEC-3/R-35, DSN-1/RZ-103, DM-50: logo là PNG hoặc JPG tối đa 204 800 byte; kiểu xác định bằng nội dung tệp (magic bytes), không theo đuôi hay Content-Type.
export const MAX_LOGO_BYTES = 204_800;
export type LogoType = 'image/png' | 'image/jpeg';

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];
const JPG_MAGIC = [0xff, 0xd8, 0xff];
const startsWith = (bytes: Uint8Array, magic: number[]): boolean => bytes.length >= magic.length && magic.every((value, index) => bytes[index] === value);

export function detectLogoType(bytes: Uint8Array): LogoType | null {
  if (startsWith(bytes, PNG_MAGIC)) return 'image/png';
  if (startsWith(bytes, JPG_MAGIC)) return 'image/jpeg';
  return null;
}

export const logoSha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

// Đường dẫn duy nhất mà thẻ img của chữ ký được trỏ tới (DSN-1/RZ-102, API-103).
export const logoPath = (sha256: string): string => `/api/mail/signature/logo/${sha256}`;
