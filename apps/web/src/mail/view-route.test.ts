import { describe, expect, it } from 'vitest';
import { mailViews, parseView, viewPath } from './view-route';

describe('view của địa chỉ trang', () => {
  it('SPEC-3/AC-07: view "abc" trở về Inbox', () => {
    expect(parseView('abc')).toBe('inbox');
  });

  it('SPEC-3/AC-07: tên label Gmail, khác chữ hoa, rỗng, thiếu và khóa của Object đều trở về Inbox', () => {
    for (const raw of ['DRAFT', 'INBOX', 'Sent', '', ' spam', 'constructor', '__proto__', undefined]) {
      expect(parseView(raw)).toBe('inbox');
    }
  });

  it('năm view cố định được giữ nguyên', () => {
    expect([...mailViews]).toEqual(['inbox', 'sent', 'spam', 'trash', 'imported']);
    for (const view of mailViews) expect(parseView(view)).toBe(view);
  });

  it('địa chỉ trang của mỗi view quay lại đúng view đó', () => {
    expect(viewPath('inbox')).toBe('/inbox');
    for (const view of mailViews) expect(parseView(viewPath(view).split('/').pop())).toBe(view);
  });
});
