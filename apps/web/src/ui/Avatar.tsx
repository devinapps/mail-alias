// SPEC-5/R-09 (SRC-151#L36): chữ cái Unicode đầu tiên của tên hiển thị, viết hoa; tên rỗng hay không có chữ cái ("###", "123") thì chữ cái đầu
// của phần trước "@" trong email; cả hai không có chữ cái thì "?". Không ảnh, không icon; màu theo token primary ở ui.css.
// Chữ cái kèm dấu kết hợp đi cùng tính một ký tự (ASM-09): lấy \p{L}\p{M}* rồi chuẩn hóa NFC để "Ánh" dạng NFD ra "Á".
const firstLetter = (text: string): string | undefined => /\p{L}\p{M}*/u.exec(text)?.[0]?.normalize('NFC');

export function Avatar({ name, email = '' }: { name: string; email?: string }) {
  const letter = firstLetter(name) ?? firstLetter(email.split('@')[0] ?? '') ?? '?';
  return (
    <span className="avatar" aria-hidden="true">
      {letter.toLocaleUpperCase()}
    </span>
  );
}
