import { extractAddresses, normalizeAddress, sameAddress } from './address';

export interface MessageHeader {
  name: string;
  value: string;
}

// SPEC-3/R-01: chỉ To, Cc và Delivered-To nói thư gửi tới ai; From của thư đến không bao giờ được xét.
const RECIPIENT_HEADERS = new Set(['to', 'cc', 'delivered-to']);

// Địa chỉ đã chuẩn hóa của mọi bản của các header người nhận (SPEC-3/R-02).
export function ownerAddresses(headers: readonly MessageHeader[]): string[] {
  const values = headers.filter((h) => RECIPIENT_HEADERS.has(h.name.trim().toLowerCase())).map((h) => h.value);
  return extractAddresses(values);
}

// SPEC-3/R-02: so bằng bằng nhau sau trim và lower trên từng địa chỉ đã tách, không tìm chuỗi con trên header thô.
// Địa chỉ alias rỗng hoặc chỉ có ký tự trắng không thuộc thư nào (SPEC-3/R-03).
export function messageBelongsToAlias(headers: readonly MessageHeader[], alias: string): boolean {
  const target = normalizeAddress(alias);
  if (target === '') return false;
  return ownerAddresses(headers).some((address) => sameAddress(address, target));
}
