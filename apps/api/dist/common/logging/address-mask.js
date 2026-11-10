"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.maskAddress = maskAddress;
exports.maskAddressesIn = maskAddressesIn;
// SPEC-3/R-29, DSN-1/RZ-73: địa chỉ người gửi, người nhận chỉ được ghi dạng che `l***@domain`.
// Tên người dùng giữ ký tự đầu, phần miền giữ nguyên. Ký tự `*` không thuộc tên hợp lệ nên chuỗi đã che không bị che lần nữa.
const ADDRESS_PATTERN = /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*)/g;
function maskAddress(address) {
    return maskAddressesIn(address);
}
// Che mọi địa chỉ trong một chuỗi (kể cả dạng `Tên <địa chỉ>` và danh sách địa chỉ).
function maskAddressesIn(text) {
    return text.replace(ADDRESS_PATTERN, '$1***@$2');
}
