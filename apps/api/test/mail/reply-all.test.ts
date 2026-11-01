import { describe, expect, it } from 'vitest';
import { replyRecipients, type ReplyHeaders } from '../../src/mail/compose-prefill';

// PLAN-4/TK-36, DSN-1/RZ-58: Reply all gộp người gửi (hoặc Reply-To), To và Cc của thư gốc.
const ALIAS = 'alias@example.test';
const headers = (partial: Partial<ReplyHeaders>): ReplyHeaders => ({ from: [], replyTo: [], to: [], cc: [], sentByAlias: false, ...partial });

describe('Reply all (PLAN-4/TK-36)', () => {
  it('SPEC-3/AC-27: thư từ X tới alias và Y, Cc Z và Y cho To là X, Y; Cc là Z; không có alias; Y một lần', () => {
    const result = replyRecipients(headers({ from: ['x@example.test'], to: [ALIAS, 'y@example.test'], cc: ['z@example.test', 'Y@Example.test'] }), ALIAS, true);
    expect(result).toEqual({ to: ['x@example.test', 'y@example.test'], cc: ['z@example.test'] });
  });

  it('SPEC-3/AC-98: Reply-To R thay người gửi E; To là R và Y; E và alias không có', () => {
    const result = replyRecipients(headers({ from: ['e@example.test'], replyTo: ['r@example.test'], to: [ALIAS, 'y@example.test'] }), ALIAS, true);
    expect(result).toEqual({ to: ['r@example.test', 'y@example.test'], cc: [] });
    expect([...result.to, ...result.cc]).not.toContain('e@example.test');
  });
});
