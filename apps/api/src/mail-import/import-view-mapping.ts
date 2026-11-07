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

// SPEC-3/R-26, DSN-1/RZ-70: label của bản chép ở hub. Chỉ UNREAD và STARRED theo nguồn (không gắn sao thêm); label riêng, SPAM, TRASH
// và label hệ thống khác bị bỏ. Thư nhận mang INBOX, thư gửi mang SENT; thư vào Imported không mang label view nào.
export function importLabelsOf(labelIds: readonly string[], view: TargetView): string[] {
  const labels: string[] = labelIds.filter((label) => label === 'UNREAD' || label === 'STARRED');
  if (view === 'inbox') labels.push('INBOX');
  if (view === 'sent') labels.push('SENT');
  return labels;
}
