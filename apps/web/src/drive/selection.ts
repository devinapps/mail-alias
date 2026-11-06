import type { DriveItem, DriveView } from './api';

// DSN-3/RZ-21: mô hình chọn có anchor; danh sách id giữ theo thứ tự trên màn hình.
export interface Selection {
  ids: string[];
  anchor?: string;
}

export const emptySelection: Selection = { ids: [] };

const inOrder = (order: string[], ids: Set<string>) => order.filter((id) => ids.has(id));

// SPEC-9/R-21: click chọn một; Shift chọn dải từ anchor theo thứ tự màn hình; Ctrl/Cmd bật tắt một mục.
export function clickSelect(current: Selection, order: string[], id: string, mods: { shift: boolean; toggle: boolean }): Selection {
  if (mods.shift && current.anchor !== undefined && order.includes(current.anchor)) {
    const [from, to] = [order.indexOf(current.anchor), order.indexOf(id)].sort((a, b) => a - b);
    return { ids: order.slice(from, to + 1), anchor: current.anchor };
  }
  if (mods.toggle) {
    const ids = new Set(current.ids);
    if (ids.has(id)) ids.delete(id);
    else ids.add(id);
    return { ids: inOrder(order, ids), anchor: id };
  }
  return { ids: [id], anchor: id };
}

// Chuột phải lên mục chưa chọn thì mục đó thay lựa chọn cũ; lên mục đã chọn thì giữ nguyên.
export function contextSelect(current: Selection, id: string): Selection {
  return current.ids.includes(id) ? current : { ids: [id], anchor: id };
}

export type ItemAction = 'open' | 'preview' | 'star' | 'unstar' | 'share' | 'rename' | 'move' | 'download' | 'trash' | 'restore' | 'deleteForever';

const MENU_ORDER: ItemAction[] = ['open', 'preview', 'star', 'unstar', 'share', 'rename', 'move', 'download', 'trash', 'restore', 'deleteForever'];
// SPEC-9/R-15, AC-45: Download nhận nhiều mục (tệp nén) nên không chỉ cho một mục.
const SINGLE_ONLY = new Set<ItemAction>(['open', 'preview', 'share', 'rename']);

// Thao tác hợp lệ của một mục theo view. SPEC-9/R-11: mục trong Trash chỉ Khôi phục và Xóa vĩnh viễn.
function actionsFor(item: DriveItem, view: DriveView): ItemAction[] {
  if (view === 'trash') return ['restore', 'deleteForever'];
  const folder = item.kind === 'folder';
  // SPEC-9/R-15: thư mục cũng tải về được, thành tệp nén.
  return ['open', ...(folder ? [] : (['preview'] as const)), 'share', 'rename', 'move', 'download', 'trash'];
}

// SPEC-9/R-21, DSN-3/RZ-21: menu là giao các thao tác hợp lệ của mọi mục đang chọn; nhiều mục thì bỏ thao tác chỉ cho một mục.
export function menuActions(items: DriveItem[], view: DriveView): ItemAction[] {
  if (items.length === 0) return [];
  let common = new Set(actionsFor(items[0], view));
  for (const item of items.slice(1)) {
    const own = new Set(actionsFor(item, view));
    common = new Set([...common].filter((action) => own.has(action)));
  }
  if (items.length > 1) for (const action of SINGLE_ONLY) common.delete(action);
  if (view !== 'trash') common.add(items.every((item) => item.starred) ? 'unstar' : 'star');
  return MENU_ORDER.filter((action) => common.has(action));
}
