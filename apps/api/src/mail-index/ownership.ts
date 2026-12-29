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

// Header mà bản thư phát qua danh sách (Google Groups) mang theo; thư do hub tự gửi không có header nào trong số này.
export const RELAY_HEADERS = ['X-Original-From', 'X-Original-Sender', 'List-ID'];
const RELAY_NAMES = new Set(RELAY_HEADERS.map((name) => name.toLowerCase()));

// SPEC-3/R-01: "hub đã gửi" là label SENT của thư không đi qua danh sách. Google Groups đổi From của người gửi có DMARC chặt thành địa chỉ
// nhóm (chính là alias), và Gmail của hub gắn SENT cho bản đó dù hub không gửi.
export function sentByHub(headers: readonly MessageHeader[], labels: readonly string[]): boolean {
  return labels.includes('SENT') && !headers.some((h) => RELAY_NAMES.has(h.name.trim().toLowerCase()));
}
