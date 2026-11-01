// SPEC-4/R-15, DSN-1/RZ-91: văn bản thuần (tiêu đề, tên file, tên sự kiện, tên hiển thị). React thoát ký tự nên thẻ hiện nguyên dạng chữ.
export function SafeText({ value }: { value: string }) {
  return <span>{value}</span>;
}
