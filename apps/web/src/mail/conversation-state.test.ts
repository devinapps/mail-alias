import { describe, expect, it } from 'vitest';
import {
  conversationPath,
  conversationReducer,
  conversationStrings,
  formatSize,
  initialConversationState,
  parseMessageBody,
  parseThreadDetail,
  type ConversationState,
} from './conversation-state';

const collapsed = (id: string, sent = false) => ({ id, sent, expanded: false, internalDate: 1_000, sender: { name: 'X', address: 'x@example.test' }, snippet: `Đoạn ${id}` });
const expanded = (id: string) => ({
  ...collapsed(id),
  expanded: true,
  to: ['an@example.test'],
  cc: [],
  date: 'Tue, 27 Oct 2026 09:30:00 +0700',
  subject: 'Tiêu đề',
  content: `Nội dung ${id}`,
  attachments: [{ id: '1', name: 'bao-gia.pdf', size: 2048, mimeType: 'application/pdf' }],
});

describe('conversation-state', () => {
  it('SPEC-3/AC-18: parseThreadDetail giữ thứ tự thư của server và cờ mở rộng; chỉ thư mở rộng có nội dung', () => {
    const detail = parseThreadDetail({ threadId: 'T1', messages: [collapsed('m1'), collapsed('m2', true), expanded('m3')] });
    expect(detail.messages.map((m) => [m.id, m.expanded, m.sent])).toEqual([
      ['m1', false, false],
      ['m2', false, true],
      ['m3', true, false],
    ]);
    expect(detail.messages[2]?.content).toBe('Nội dung m3');
    expect(detail.messages[0]?.content).toBeUndefined();
  });

  it('SPEC-3/AC-19 (hành vi phụ): internalDate ngoài phạm vi ngày giờ (1e20, -1e20) bị từ chối, 0 và ngày hợp lệ được nhận', () => {
    for (const bad of [1e20, -1e20]) expect(() => parseThreadDetail({ threadId: 'T1', messages: [{ ...collapsed('m1'), internalDate: bad }] }), String(bad)).toThrow();
    expect(parseThreadDetail({ threadId: 'T1', messages: [{ ...collapsed('m1'), internalDate: 0 }] }).messages).toHaveLength(1);
  });

  it('SPEC-3/AC-69 (hành vi phụ): conversationPath mang view và focus trong query; không view thì giữ dạng cũ', () => {
    expect(conversationPath('T1', undefined, 'sent')).toBe('/mail/thread/T1?view=sent');
    expect(conversationPath('T1', 'm1', 'spam')).toBe('/mail/thread/T1?view=spam&focus=m1');
  });

  it('SPEC-3/AC-19: phản hồi sai hình dạng bị từ chối để màn hình hiện "Try again" thay vì hội thoại rỗng', () => {
    expect(() => parseThreadDetail({ threadId: 'T1', messages: [] })).toThrow();
    expect(() => parseThreadDetail({ threadId: 'T1' })).toThrow();
    expect(() => parseThreadDetail({ threadId: 'T1', messages: [{ id: 'm1', sent: false, expanded: false }] })).toThrow();
    expect(() => parseThreadDetail(null)).toThrow();
    expect(() => parseMessageBody({ id: 'm1' })).toThrow();
    expect(parseMessageBody({ id: 'm1', content: 'Nội dung', attachments: [] })).toEqual({ id: 'm1', content: 'Nội dung', attachments: [] });
  });

  it('SPEC-3/AC-69: conversationPath mã hóa id thư và đặt focus vào query', () => {
    expect(conversationPath('T1')).toBe('/mail/thread/T1');
    expect(conversationPath('T1', 'm1')).toBe('/mail/thread/T1?focus=m1');
    expect(conversationPath('@@')).toBe('/mail/thread/%40%40');
    expect(conversationPath('a/b', '@@')).toBe('/mail/thread/a%2Fb?focus=%40%40');
  });

  it('SPEC-3/R-20: kích thước đính kèm hiện theo B, KB, MB', () => {
    expect(formatSize(0)).toBe('0 B');
    expect(formatSize(1023)).toBe('1023 B');
    expect(formatSize(2048)).toBe('2 KB');
    expect(formatSize(1536)).toBe('1,5 KB');
    expect(formatSize(5 * 1024 * 1024)).toBe('5 MB');
  });

  it('SPEC-3/R-09: bấm thư thu gọn mở nó và chờ nội dung; nội dung về thì hiện; bấm lần nữa thì thu gọn', () => {
    const detail = parseThreadDetail({ threadId: 'T1', messages: [collapsed('m1'), expanded('m2')] });
    let state: ConversationState = conversationReducer(initialConversationState, { type: 'loaded', detail });
    expect(state.status === 'ready' && state.cards.map((c) => [c.id, c.open, c.body])).toEqual([
      ['m1', false, 'idle'],
      ['m2', true, 'ready'],
    ]);
    state = conversationReducer(state, { type: 'toggle', id: 'm1' });
    expect(state.status === 'ready' && state.cards[0]).toMatchObject({ open: true, body: 'loading' });
    state = conversationReducer(state, { type: 'bodyLoaded', body: { id: 'm1', content: 'Nội dung m1', attachments: [] } });
    expect(state.status === 'ready' && state.cards[0]).toMatchObject({ open: true, body: 'ready', content: 'Nội dung m1' });
    state = conversationReducer(state, { type: 'toggle', id: 'm1' });
    expect(state.status === 'ready' && state.cards[0]?.open).toBe(false);
  });

  it('SPEC-3/R-09: lỗi tải nội dung một thư giữ thư mở và cho thử lại', () => {
    const detail = parseThreadDetail({ threadId: 'T1', messages: [collapsed('m1'), expanded('m2')] });
    let state = conversationReducer(initialConversationState, { type: 'loaded', detail });
    state = conversationReducer(state, { type: 'toggle', id: 'm1' });
    state = conversationReducer(state, { type: 'bodyFailed', id: 'm1' });
    expect(state.status === 'ready' && state.cards[0]).toMatchObject({ open: true, body: 'error' });
    state = conversationReducer(state, { type: 'bodyRetry', id: 'm1' });
    expect(state.status === 'ready' && state.cards[0]).toMatchObject({ open: true, body: 'loading' });
  });

  it('SPEC-3/R-09: câu "This message is not available." và nút "Try again" đúng nguyên văn spec', () => {
    expect(conversationStrings.notAvailable).toBe('This message is not available.');
    expect(conversationStrings.tryAgain).toBe('Try again');
    expect(conversationStrings.sent).toBe('Sent');
    expect(conversationStrings.markUnread).toBe('Mark unread');
  });
});
