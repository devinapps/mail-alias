import { describe, expect, it } from 'vitest';
import { UNDO_TTL_MS, signUndoToken, verifyUndoToken } from '../../src/mail/undo-token';

// PLAN-4/TK-25, DSN-1/RZ-61, API-67: Undo token ký HMAC, hạn 10 giây tính ở server, giây thứ 10 còn dùng được.
const KEY = 'khoa-ky-thu-nghiem';
const T0 = 1_800_000_000_000;
const payload = { aliasId: 'alias-a', threadId: 'thread-1', at: T0 };

describe('undo token (PLAN-4/TK-25)', () => {
  it('SPEC-3/AC-103 (server) token còn dùng được ở đúng giây thứ 10 và hết hạn sau đó (11 giây là hết)', () => {
    const token = signUndoToken(KEY, payload);
    expect(UNDO_TTL_MS).toBe(10_000);
    expect(verifyUndoToken(KEY, token, T0)).toEqual({ kind: 'ok', payload });
    expect(verifyUndoToken(KEY, token, T0 + 10_000)).toEqual({ kind: 'ok', payload });
    expect(verifyUndoToken(KEY, token, T0 + 10_001)).toEqual({ kind: 'expired', payload });
    expect(verifyUndoToken(KEY, token, T0 + 11_000)).toEqual({ kind: 'expired', payload });
  });

  it('SPEC-3/R-17 token sai chữ ký, sai khóa, sửa nội dung hay không đúng dạng đều là invalid, kể cả khi đã quá hạn', () => {
    const token = signUndoToken(KEY, payload);
    const [body, signature] = token.split('.') as [string, string];
    const forged = Buffer.from(JSON.stringify({ ...payload, aliasId: 'alias-b' })).toString('base64url');
    expect(verifyUndoToken('khoa-khac', token, T0)).toEqual({ kind: 'invalid' });
    expect(verifyUndoToken(KEY, `${forged}.${signature}`, T0)).toEqual({ kind: 'invalid' });
    expect(verifyUndoToken(KEY, `${body}.`, T0)).toEqual({ kind: 'invalid' });
    expect(verifyUndoToken(KEY, 'abc', T0)).toEqual({ kind: 'invalid' });
    expect(verifyUndoToken(KEY, '', T0)).toEqual({ kind: 'invalid' });
    expect(verifyUndoToken('khoa-khac', token, T0 + 60_000)).toEqual({ kind: 'invalid' });
  });
});
