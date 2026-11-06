// DSN-3/CMP-03: thẻ chủ sở hữu trên appProperties và hàm escape duy nhất cho truy vấn Drive.
export const OWNER_KEY = 'owner';

// SPEC-9/R-02, DSN-3/DEC-06: thẻ là id tài khoản UUID chữ nhỏ (36 byte), khóa cộng giá trị luôn dưới 124 byte.
const canonical = (accountId: string): string => accountId.toLowerCase();

export function ownerTag(accountId: string): Record<string, string> {
  return { [OWNER_KEY]: canonical(accountId) };
}

// SPEC-9/R-03: mọi chuỗi đặt trong `q` đi qua đây: gạch chéo ngược trước, rồi dấu nháy đơn.
export function escapeQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

// SPEC-9/R-03: giới hạn theo thẻ nằm trong truy vấn gửi Drive.
export function ownerQuery(accountId: string): string {
  return `appProperties has { key='${OWNER_KEY}' and value='${escapeQueryValue(canonical(accountId))}' }`;
}

// SPEC-9/R-03: khớp nguyên chuỗi với dạng chuẩn; tiền tố hay thẻ khác không khớp.
export function isOwnedBy(file: { appProperties?: Record<string, string | null> }, accountId: string): boolean {
  return file.appProperties?.[OWNER_KEY] === canonical(accountId);
}
