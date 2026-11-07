// SPEC-4/R-22, DSN-1/RZ-98: dấu test (SPEC-4/T-05) đặt làm tiền tố tên hiển thị, tiêu đề
// và tên đối tượng tạm của smoke test và alias thử nghiệm của giám sát.
export const TEST_MARK = '[TEST] ';

export function withTestMark(name: string): string {
  return isTestMarked(name) ? name : TEST_MARK + name;
}

export function isTestMarked(name: string): boolean {
  return name.startsWith(TEST_MARK);
}
