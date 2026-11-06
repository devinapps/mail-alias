// DSN-3/RZ-05: hàm làm sạch tên duy nhất.
export type SanitizedName = { kind: 'empty' } | { kind: 'too_long' } | { kind: 'ok'; name: string };

export const MAX_NAME_BYTES = 500;

// SPEC-9/R-05: ký tự điều khiển và xuống dòng thành dấu cách, gộp dấu cách, trim; quá 500 byte UTF-8 bị từ chối.
// Dựng từ chuỗi: bộ biên dịch test hỏng khi U+2028 nằm trong regex literal.
const CONTROL = new RegExp('[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]', 'g');

export function sanitizeName(raw: string): SanitizedName {
  const name = raw.replace(CONTROL, ' ').replace(/ {2,}/g, ' ').trim();
  if (name === '') return { kind: 'empty' };
  if (Buffer.byteLength(name, 'utf8') > MAX_NAME_BYTES) return { kind: 'too_long' };
  return { kind: 'ok', name };
}
