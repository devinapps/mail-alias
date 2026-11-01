import { describe, expect, it } from 'vitest';
import { buildSendBody, parseRecipients, quoteBody } from './compose-state';

describe('trạng thái soạn thư', () => {
  it('SPEC-3/AC-20: tách người nhận theo dấu phẩy hay chấm phẩy, đánh dấu địa chỉ sai', () => {
    expect(parseRecipients('a@x.test, b@x.test; abc@')).toEqual({ addresses: ['a@x.test', 'b@x.test', 'abc@'], invalid: ['abc@'] });
    expect(parseRecipients('  ')).toEqual({ addresses: [], invalid: [] });
  });

  it('SPEC-3/AC-26: Reply luôn gửi reply.mode, thư mới không có reply', () => {
    const base = { idempotencyKey: 'k', to: 'a@x.test', cc: '', bcc: '', subject: 's', bodyText: 'b' };
    expect(buildSendBody({ ...base, reply: { messageId: 'm', mode: 'reply' } }).reply).toEqual({ messageId: 'm', mode: 'reply' });
    expect(buildSendBody(base)).not.toHaveProperty('reply');
  });

  it('SPEC-3/AC-26: phần trích văn bản có tiền tố "> " từng dòng; HTML đã làm sạch thành văn bản thuần', () => {
    const quote = { from: 'X', to: [], cc: [], date: 'd', subject: 's' };
    expect(quoteBody('reply', { ...quote, contentType: 'text', content: 'a\nb' })).toContain('> a\n> b');
    expect(quoteBody('reply', { ...quote, contentType: 'html', content: '<p>Xin <b>chào</b></p>' })).toContain('> Xin chào');
  });
});
