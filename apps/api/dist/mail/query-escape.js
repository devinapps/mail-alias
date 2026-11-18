"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.escapeSearchTerm = escapeSearchTerm;
// SPEC-3/R-25, DSN-1/RZ-69: chuỗi tìm của người dùng chỉ là từ khóa. Dấu ngoặc kép và ký tự điều khiển thành khoảng trắng (Gmail không có cách thoát
// dấu ngoặc kép trong cụm từ), khoảng trắng liên tiếp gộp một, rồi cả chuỗi bọc trong một cặp ngoặc kép: toán tử (to:, label:, in:, OR, -, { }, dấu ngoặc đơn)
// thành chữ thường, không bao giờ thành ràng buộc phạm vi. Chuỗi rỗng sau chuẩn hóa trả '' (người gọi không gọi Google).
function escapeSearchTerm(input) {
    const words = input.replace(/["\p{Cc}]/gu, ' ').trim().replace(/\s+/gu, ' ');
    return words === '' ? '' : `"${words}"`;
}
