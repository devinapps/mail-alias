// SPEC-3/R-25, DSN-1/RZ-69: chuỗi tìm của người dùng chỉ là từ khóa. Dấu ngoặc kép và ký tự điều khiển thành khoảng trắng (Gmail không có cách thoát
// dấu ngoặc kép trong cụm từ), khoảng trắng liên tiếp gộp một, rồi cả chuỗi bọc trong một cặp ngoặc kép: toán tử (to:, label:, in:, OR, -, { }, dấu ngoặc đơn)
// thành chữ thường, không bao giờ thành ràng buộc phạm vi. Chuỗi rỗng sau chuẩn hóa trả '' (người gọi không gọi Google).
export function escapeSearchTerm(input: string): string {
  const words = searchWords(input);
  return words === '' ? '' : `"${words}"`;
}

// Cùng chuẩn hóa nhưng chưa bọc ngoặc kép: dùng để tìm chuỗi con trong tiêu đề, người gửi, người nhận, đoạn trích (SearchService.substringIds).
export function searchWords(input: string): string {
  return input.replace(/["\p{Cc}]/gu, ' ').trim().replace(/\s+/gu, ' ');
}
