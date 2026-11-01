import { describe, expect, it } from 'vitest';
import { MailApiError } from './api';
import { buildSendBody, checkAddFile, composeStrings, hasUnfinishedUploads, parseRecipients, quoteBody, uploadErrorMessage, type UploadItem } from './compose-state';

const MB = 1024 * 1024;
const upload = (size: number, status: UploadItem['status'] = 'done'): UploadItem => ({ key: String(size), file: new File([], 'f'), name: 'f', size, offset: 0, status });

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

  it('SPEC-3/AC-42: buildSendBody mang uploadIds, không có thì bỏ trường', () => {
    const base = { idempotencyKey: 'k', to: 'a@x.test', cc: '', bcc: '', subject: 's', bodyText: 'b' };
    expect(buildSendBody({ ...base, uploadIds: ['u1', 'u2'] }).uploadIds).toEqual(['u1', 'u2']);
    expect(buildSendBody({ ...base, uploadIds: [] })).not.toHaveProperty('uploadIds');
  });

  it('SPEC-3/AC-41: còn tệp đang tải hoặc lỗi thì chưa được gửi', () => {
    expect(hasUnfinishedUploads([upload(1), upload(2, 'uploading')])).toBe(true);
    expect(hasUnfinishedUploads([upload(1), upload(2, 'failed')])).toBe(true);
    expect(hasUnfinishedUploads([upload(1)])).toBe(false);
  });

  it('SPEC-3/AC-29: kiểm giới hạn ở trình duyệt: 25 MB một tệp, tổng thư 25 MB, tổng chưa gửi 50 MB', () => {
    expect(checkAddFile([], 25 * MB)).toBeUndefined();
    expect(checkAddFile([], 25 * MB + 1)).toBe(composeStrings.uploads.fileTooLarge);
    expect(checkAddFile([upload(20 * MB)], 5 * MB + 1)).toBe(composeStrings.uploads.messageTotalExceeded);
    expect(checkAddFile([upload(20 * MB)], 5 * MB)).toBeUndefined();
  });

  it('SPEC-3/AC-29: lỗi tải lên 413 rẽ nhánh theo details.reason', () => {
    expect(uploadErrorMessage(new MailApiError(413, 'PAYLOAD_TOO_LARGE', { reason: 'UNSENT_TOTAL_EXCEEDED' }))).toBe(composeStrings.uploads.unsentExceeded);
    expect(uploadErrorMessage(new MailApiError(413, 'PAYLOAD_TOO_LARGE', { reason: 'MESSAGE_TOTAL_EXCEEDED' }))).toBe(composeStrings.uploads.messageTotalExceeded);
    expect(uploadErrorMessage(new Error('x'))).toBe(composeStrings.uploads.failed);
  });
});
