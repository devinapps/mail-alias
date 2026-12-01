// SPEC-5/R-09 (SRC-151#L36): chữ cái Unicode đầu tiên của tên hiển thị, viết hoa; tên rỗng hay không có chữ cái ("###", "123") thì chữ cái đầu
// của phần trước "@" trong email; cả hai không có chữ cái thì "?". Không ảnh, không icon; màu theo token primary ở ui.css.
const firstLetter = (text: string): string | undefined => /\p{L}/u.exec(text)?.[0];

export function Avatar({ name, email = '' }: { name: string; email?: string }) {
  const letter = firstLetter(name) ?? firstLetter(email.split('@')[0] ?? '') ?? '?';
  return (
    <span className="avatar" aria-hidden="true">
      {letter.toLocaleUpperCase()}
    </span>
  );
}
