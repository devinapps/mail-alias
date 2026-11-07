import { describe, expect, it } from 'vitest';
import { RecipientGuard, RecipientNotAllowedError } from '../../smoke/recipient-guard';
import { TEST_MARK, isTestMarked, withTestMark } from '../../src/common/test-mark';

// Google giả: ghi lại mọi thư thật sự được gửi đi.
function fakeGmail() {
  const delivered: string[][] = [];
  return {
    delivered,
    send: async (msg: { to: string[]; subject: string }) => {
      delivered.push(msg.to);
      return { id: `m${delivered.length}` };
    },
  };
}

const hubTestAliases = ['alias-a@hub-test.example.test', 'alias-b@hub-test.example.test'];
const productionMailbox = 'user@prod-hub.example.test';
const outsideCompany = 'someone@outside.example.org';

describe('RecipientGuard', () => {
  it('SPEC-4/AC-03 chạy hết mọi bước: không thư nào tới hộp thư ngoài hub test, kể cả production và ngoài công ty', async () => {
    const gmail = fakeGmail();
    const send = new RecipientGuard(hubTestAliases).wrap(gmail.send);
    const steps = [
      [hubTestAliases[0]],
      [hubTestAliases[1], productionMailbox],
      [outsideCompany],
      [hubTestAliases[1], hubTestAliases[0]],
      ['ALIAS-A@Hub-Test.example.test'],
    ];
    const outcomes: string[] = [];
    for (const to of steps) {
      try {
        await send({ to, subject: withTestMark('smoke') });
        outcomes.push('sent');
      } catch (e) {
        expect(e).toBeInstanceOf(RecipientNotAllowedError);
        outcomes.push('blocked');
      }
    }
    expect(outcomes).toEqual(['sent', 'blocked', 'blocked', 'sent', 'sent']);
    const delivered = gmail.delivered.flat();
    for (const to of delivered) expect(hubTestAliases).toContain(to.toLowerCase());
    expect(delivered).not.toContain(productionMailbox);
    expect(delivered).not.toContain(outsideCompany);
  });
});

describe('TEST_MARK', () => {
  it('ghi dấu làm tiền tố và nhận ra tên có dấu', () => {
    const name = withTestMark('Alias tạm');
    expect(name.startsWith(TEST_MARK)).toBe(true);
    expect(isTestMarked(name)).toBe(true);
    expect(isTestMarked('Alias tạm')).toBe(false);
  });
});
