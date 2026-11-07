// SPEC-3/R-26, DSN-1/RZ-70: thư mục nguồn và view đích của một thư nguồn, chỉ từ label hệ thống của Gmail.
export type SourceFolder = 'inbox' | 'sent' | 'archived' | 'spam' | 'trash';
export type TargetView = 'inbox' | 'sent' | 'imported';

export type Placement = { kind: 'draft' } | { kind: 'message'; folder: SourceFolder; view: TargetView };

// Draft không chép, chỉ đếm riêng. Label SPAM và TRASH xét trước, nên spam hay thùng rác cũ vào Imported dù còn label khác.
// Label SENT xét trước INBOX: thư tự gửi cho mình là thư gửi. Thư không ở Inbox là thư đã lưu trữ, vào Imported.
export function placementOf(labelIds: readonly string[]): Placement {
  const has = (label: string): boolean => labelIds.includes(label);
  if (has('DRAFT')) return { kind: 'draft' };
  if (has('SPAM')) return { kind: 'message', folder: 'spam', view: 'imported' };
  if (has('TRASH')) return { kind: 'message', folder: 'trash', view: 'imported' };
  if (has('SENT')) return { kind: 'message', folder: 'sent', view: 'sent' };
  if (has('INBOX')) return { kind: 'message', folder: 'inbox', view: 'inbox' };
  return { kind: 'message', folder: 'archived', view: 'imported' };
}
