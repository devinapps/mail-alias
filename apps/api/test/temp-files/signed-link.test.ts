import { describe, expect, it } from 'vitest';
import { LINK_TTL_MS, signAttachmentLink, verifyAttachmentLink } from '../../src/temp-files/signed-link';

// PLAN-4/TK-43, DSN-1/RZ-64: link tải ký HMAC chứa alias, thư, partId và hạn = tạo + 300 giây; còn dùng khi now < hạn.
const KEY = 'khoa-ky-thu-nghiem';
const T0 = 1_800_000_000_000;
const claims = { aliasId: 'alias-a', messageId: 'm1', partId: '1.2', exp: T0 + 300_000 };

describe('link tải đính kèm (PLAN-4/TK-43)', () => {
  it('SPEC-3/AC-109 (server) hạn là 300 giây: 4 phút 59 giây còn dùng được, 5 phút 0 giây là hết hạn', () => {
    const token = signAttachmentLink(KEY, claims);
    expect(LINK_TTL_MS).toBe(300_000);
    expect(verifyAttachmentLink(KEY, token, T0)).toEqual({ kind: 'ok', claims });
    expect(verifyAttachmentLink(KEY, token, T0 + 299_000)).toEqual({ kind: 'ok', claims });
    expect(verifyAttachmentLink(KEY, token, T0 + 300_000)).toEqual({ kind: 'expired', claims });
    expect(verifyAttachmentLink(KEY, token, T0 + 301_000)).toEqual({ kind: 'expired', claims });
  });

  it('SPEC-3/AC-44 (server) sai khóa, sửa nội dung hay sai dạng là invalid, kể cả khi đã quá hạn', () => {
    const token = signAttachmentLink(KEY, claims);
    const [body, signature] = token.split('.') as [string, string];
    const forged = Buffer.from(JSON.stringify({ ...claims, aliasId: 'alias-b' })).toString('base64url');
    expect(verifyAttachmentLink('khoa-khac', token, T0)).toEqual({ kind: 'invalid' });
    expect(verifyAttachmentLink(KEY, `${forged}.${signature}`, T0)).toEqual({ kind: 'invalid' });
    for (const bad of ['', 'abc', `${token}.x`, `${body}.`]) expect(verifyAttachmentLink(KEY, bad, T0)).toEqual({ kind: 'invalid' });
    expect(verifyAttachmentLink('khoa-khac', token, T0 + 600_000)).toEqual({ kind: 'invalid' });
  });
});
