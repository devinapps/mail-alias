export interface LinkifyPart {
  text: string;
  href?: string;
}

// SPEC-3/R-23: địa chỉ http và https trong văn bản thuần thành link. Ứng viên là chuỗi bắt đầu bằng http:// hay https:// tới khoảng trắng hoặc < >.
const CANDIDATE = /https?:\/\/[^\s<>]+/gi;
// Dấu câu và dấu nháy ở cuối không thuộc link.
const TRAILING = new Set([
  '.', ',', ';', ':', '!', '?', "'", '"', '`', '*',
  '\u201d', '\u2019', '\u201c', '\u2018', '\u2026', '\u3002', '\u3001', '\uff0c', '\uff1b', '\uff1a', '\uff01', '\uff1f', '\u300d', '\u300f',
]);
const PAIRS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

const count = (text: string, char: string): number => text.split(char).length - 1;

// Cắt từ cuối: dấu câu, dấu nháy; dấu đóng ngoặc chỉ khi không có dấu mở tương ứng trong link ("?q=(a)" giữ ")", "(xem https://x.com/a)" bỏ ")").
function trimTrailing(candidate: string): string {
  let end = candidate;
  while (end.length > 0) {
    const last = end.at(-1) as string;
    const open = PAIRS[last];
    if (TRAILING.has(last) || (open !== undefined && count(end, last) > count(end, open))) end = end.slice(0, -1);
    else break;
  }
  return end;
}

const hasHost = (link: string): boolean => {
  try {
    return new URL(link).hostname !== '';
  } catch {
    return false;
  }
};

// Nối các phần lại luôn ra đúng văn bản gốc: không ký tự nào bị mất (SPEC-3/R-23).
export function linkify(text: string): LinkifyPart[] {
  const parts: LinkifyPart[] = [];
  let cursor = 0;
  const push = (value: string, href?: string) => {
    if (value !== '') parts.push(href === undefined ? { text: value } : { text: value, href });
  };
  for (const match of text.matchAll(CANDIDATE)) {
    const link = trimTrailing(match[0]);
    if (!hasHost(link)) continue;
    push(text.slice(cursor, match.index));
    push(link, link);
    cursor = match.index + link.length;
  }
  push(text.slice(cursor));
  return parts;
}
