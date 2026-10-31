import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakeGmail } from '../../apps/api/test/support/fake-gmail';
import {
  gmailImportWriter,
  planStagingMailbox,
  seedStagingMailbox,
  STAGING_PROFILE,
  stagingConfigFromEnv,
  type MailboxWriter,
  type StagingMailboxConfig,
} from './seed-staging-mailbox';

// Địa chỉ dựng lúc chạy từ miền cấu hình (mã không chứa literal địa chỉ; test cũng né để giống cách dùng thật).
const domain = ['perf', 'invalid'].join('.');
const at = (local: string) => `${local}@${domain}`;
const aliasAddresses = (count: number) => Array.from({ length: count }, (_, i) => at(`alias${i + 1}`));
const config = (aliases = 30): StagingMailboxConfig => ({ senderAddress: at('sender'), aliasAddresses: aliasAddresses(aliases) });

const headerOf = (raw: string, name: string) => new RegExp(`^${name}: (.*)$`, 'mi').exec(raw)?.[1];
const bodyOf = (raw: string) => raw.slice(raw.indexOf('\r\n\r\n') + 4);

describe('SPEC-3/AC-118 bộ sinh dữ liệu staging', () => {
  it('SPEC-3/AC-118 mặc định là hub 30 alias, mỗi alias 200 hội thoại, thư 102 400 byte', () => {
    expect(STAGING_PROFILE).toEqual({ aliases: 30, conversationsPerAlias: 200, bodyBytes: 102_400 });
    const plan = planStagingMailbox(config());
    expect(plan).toMatchObject({ aliasCount: 30, conversationsPerAlias: 200, messagesPerConversation: 1, bodyBytes: 102_400, total: 6000 });
    const [first] = plan.messages();
    expect(Buffer.byteLength(bodyOf(first!.raw), 'utf8')).toBe(102_400);
  });

  it('SPEC-3/AC-118 mỗi thư gửi tới đúng một alias cấu hình từ người gửi cấu hình, mỗi alias đủ hội thoại', () => {
    const cfg = config(3);
    const plan = planStagingMailbox(cfg, { aliasCount: 3, conversationsPerAlias: 4, bodyBytes: 500 });
    const messages = [...plan.messages()];
    expect(messages).toHaveLength(12);
    for (const message of messages) {
      expect(cfg.aliasAddresses).toContain(headerOf(message.raw, 'To'));
      expect(headerOf(message.raw, 'From')).toBe(cfg.senderAddress);
      expect(message.labelIds).toEqual(['INBOX', 'UNREAD']);
      expect(Buffer.byteLength(bodyOf(message.raw), 'utf8')).toBe(500);
    }
    for (const alias of cfg.aliasAddresses) {
      const subjects = messages.filter((m) => headerOf(m.raw, 'To') === alias).map((m) => headerOf(m.raw, 'Subject'));
      expect(new Set(subjects).size).toBe(4);
    }
  });

  it('SPEC-3/AC-118 nhiều thư mỗi hội thoại cùng tiêu đề và nối bằng In-Reply-To', () => {
    const plan = planStagingMailbox(config(1), { aliasCount: 1, conversationsPerAlias: 2, messagesPerConversation: 3, bodyBytes: 100 });
    const messages = [...plan.messages()];
    expect(messages).toHaveLength(6);
    const [a, b, c] = messages;
    expect(headerOf(b!.raw, 'Subject')).toBe(headerOf(a!.raw, 'Subject'));
    expect(headerOf(a!.raw, 'In-Reply-To')).toBeUndefined();
    expect(headerOf(b!.raw, 'In-Reply-To')).toBe(headerOf(a!.raw, 'Message-ID'));
    expect(headerOf(c!.raw, 'In-Reply-To')).toBe(headerOf(b!.raw, 'Message-ID'));
  });

  it('SPEC-3/AC-118 báo lỗi khi cấu hình có ít alias hơn số cần dựng', () => {
    expect(() => planStagingMailbox(config(29))).toThrow(/30/);
  });

  it('SPEC-3/AC-118 đọc cấu hình từ biến môi trường và báo lỗi khi thiếu', () => {
    const env = { PERF_SENDER_ADDRESS: at('sender'), PERF_ALIAS_ADDRESSES: ` ${at('a')} , ${at('b')} ` };
    expect(stagingConfigFromEnv(env)).toEqual({ senderAddress: at('sender'), aliasAddresses: [at('a'), at('b')] });
    expect(() => stagingConfigFromEnv({ PERF_ALIAS_ADDRESSES: env.PERF_ALIAS_ADDRESSES })).toThrow(/PERF_SENDER_ADDRESS/);
    expect(() => stagingConfigFromEnv({ PERF_SENDER_ADDRESS: env.PERF_SENDER_ADDRESS })).toThrow(/PERF_ALIAS_ADDRESSES/);
  });

  it('SPEC-3/AC-118 chỉ gọi qua writer được tiêm vào, theo thứ tự alias rồi hội thoại', async () => {
    const written: string[] = [];
    const writer: MailboxWriter = { importMessage: async ({ raw }) => void written.push(headerOf(raw, 'To')!) };
    const result = await seedStagingMailbox(writer, config(2), { aliasCount: 2, conversationsPerAlias: 2, bodyBytes: 50 });
    expect(result).toEqual({ imported: 4 });
    expect(written).toEqual([at('alias1'), at('alias1'), at('alias2'), at('alias2')]);
  });

  describe('qua Gmail giả', () => {
    const fake = new FakeGmail();
    beforeAll(() => fake.start());
    afterAll(() => fake.stop());

    it('SPEC-3/AC-118 nhập thư vào hộp thư hub giả với label INBOX, UNREAD và thời gian giảm dần theo hội thoại', async () => {
      fake.reset();
      const hub = fake.addMailbox(at('hub'), { token: 'staging-token' });
      const writer = gmailImportWriter({ baseUrl: fake.baseUrl, accessToken: 'staging-token' });
      const now = new Date('2026-01-01T00:00:00Z');
      const result = await seedStagingMailbox(writer, config(2), { aliasCount: 2, conversationsPerAlias: 3, bodyBytes: 2048, now });
      expect(result).toEqual({ imported: 6 });
      expect(fake.callCount('messages.import')).toBe(6);
      expect(fake.callCount()).toBe(6);
      const stored = hub.messages();
      expect(stored).toHaveLength(6);
      expect(stored.every((m) => m.labelIds.join() === 'INBOX,UNREAD')).toBe(true);
      expect(Buffer.byteLength(bodyOf(stored[0]!.raw), 'utf8')).toBe(2048);
      const firstAlias = stored.filter((m) => headerOf(m.raw, 'To') === at('alias1')).map((m) => m.internalDate);
      expect(firstAlias).toEqual([...firstAlias].sort((x, y) => y - x));
      expect(new Set(firstAlias).size).toBe(3);
      expect(Math.max(...stored.map((m) => m.internalDate))).toBeLessThanOrEqual(now.getTime());
    });

    it('SPEC-3/AC-118 báo lỗi khi Gmail từ chối một lần nhập', async () => {
      fake.reset();
      fake.addMailbox(at('hub'), { token: 'staging-token' });
      fake.failNext('messages.import', { status: 403 });
      const writer = gmailImportWriter({ baseUrl: fake.baseUrl, accessToken: 'staging-token' });
      await expect(seedStagingMailbox(writer, config(1), { aliasCount: 1, conversationsPerAlias: 1, bodyBytes: 10 })).rejects.toThrow(/403/);
    });
  });
});
