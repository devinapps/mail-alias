import { randomBytes } from 'node:crypto';

// SPEC-4/R-17: người dùng đọc ID này cho vận hành, nên ngắn, chỉ gồm chữ số và A-F, và không đoán được.
export const REFERENCE_ID_PATTERN = /^[0-9A-F]{16}$/;

export function generateReferenceId(): string {
  return randomBytes(8).toString('hex').toUpperCase();
}
