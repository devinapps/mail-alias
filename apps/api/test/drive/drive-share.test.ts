import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { AliasDriveRootRepository } from '../../src/drive/alias-root/alias-root.repository';
import { AliasDriveRootService } from '../../src/drive/alias-root/alias-root.service';
import { DriveController } from '../../src/drive/drive.controller';
import { DriveReadService } from '../../src/drive/drive-read.service';
import { DriveClient } from '../../src/google/drive.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeDrive, type FakeDrivePermission } from '../support/fake-drive';
import { FakeGmail } from '../support/fake-gmail';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-10/TK-11, DSN-3/API-13: chia sẻ, xem và gỡ quyền qua HTTP thật, PostgreSQL thật, máy chủ Drive và Gmail giả.
const PASSWORD = 'Aa1!aaaa';
type Fixture = { params?: Record<string, string>; status?: number; body?: Record<string, unknown> };
const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, '../../../../fixtures', name), 'utf8')) as Fixture;
const shareRequest = fixture('drive-share.request.json');
const shareResponse = fixture('drive-share.response.json');
const sameHub = fixture('drive-share.same-hub.response.json');

interface Alias {
  id: string;
  address: string;
  cookie: string;
}
interface Permission {
  id: string;
  email: string | null;
  role: string;
  isOwner: boolean;
}
interface PermissionList {
  permissions: Permission[];
  emailSent: boolean;
}

// Phần chữ (base64 đã giải) và header của một thư đã gửi.
function readMail(raw: string): { headers: string; text: string } {
  const split = raw.indexOf('\r\n\r\n');
  const headers = raw.slice(0, split).replace(/\r\n\s+/g, ' ');
  return { headers, text: Buffer.from(raw.slice(split + 4).replace(/\s/g, ''), 'base64').toString('utf8') };
}
const decodeSubject = (headers: string): string =>
  /^Subject: (.*)$/m
    .exec(headers)![1]!
    .replace(/=\?UTF-8\?B\?([^?]*)\?=\s*/gi, (_, b64: string) => Buffer.from(b64, 'base64').toString('utf8'))
    .trim();

describe('chia sẻ Drive của alias: /api/drive/items/:id/permissions (PLAN-10/TK-11)', () => {
  const fake = new FakeDrive();
  const gmail = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let roots: AliasDriveRootService;
  let hubAddress: string;
  let a: Alias;
  let b: Alias;
  let sequence = 0;

  beforeAll(async () => {
    await fake.start();
    await gmail.start();
    harness = await startHarness();
    pool = harness.pool;
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0042_drive.sql'), 'utf8'));
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await gmail.stop();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    gmail.reset();
    const client = new DriveClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: fake.baseUrl });
    roots = new AliasDriveRootService(new AliasDriveRootRepository(pool), client);
    Object.assign(harness.app.get(DriveReadService) as object, { client, roots });
    const mailClient = new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: gmail.baseUrl });
    Object.assign((harness.app.get(DriveController) as unknown as { shares: { mailer: object } }).shares.mailer, { client: mailClient });
    hubAddress = testAddress(`hub-s-${(sequence += 1)}-${Date.now()}`);
    fake.hubAddress = hubAddress;
    const hubId = await seedHub(pool, { address: hubAddress });
    a = await alias(hubId, 'alias-a', 'Lan Anh');
    b = await alias(hubId, 'alias-b', 'Bao');
    gmail.addMailbox(hubAddress).setSendAs([{ sendAsEmail: a.address, verificationStatus: 'accepted' }]);
  });

  async function alias(hubId: string, label: string, displayName: string): Promise<Alias> {
    const { account } = await seedAccount(pool, { hubId, address: testAddress(`${label}-${sequence}-${Date.now()}`), password: PASSWORD, displayName });
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: account.address, password: PASSWORD }) });
    expect(response.status).toBe(200);
    return { id: account.id, address: account.address, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
  }
  const path = (id: string) => `/api/drive/items/${encodeURIComponent(id)}/permissions`;
  const call = (method: string, url: string, body?: unknown, who: Alias = a) =>
    fetch(`${harness.baseUrl}${url}`, { method, headers: { 'content-type': 'application/json', cookie: who.cookie }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const share = (id: string, body: unknown) => call('POST', path(id), body);
  const list = async (id: string): Promise<Permission[]> => {
    const response = await call('GET', path(id));
    expect(response.status).toBe(200);
    return ((await response.json()) as PermissionList).permissions;
  };
  const seedFile = async (name = 'bao-cao.pdf') => {
    const root = await roots.ensure(a.id);
    return fake.seed({ name, parents: [root], appProperties: { owner: a.id }, mimeType: 'application/pdf' });
  };
  const sent = () => gmail.mailbox(hubAddress).sent;
  const nonOwner = (permissions: FakeDrivePermission[]) => permissions.filter((p) => p.role !== 'owner');

  it('SPEC-9/AC-34 hợp đồng fixtures/drive-share.*: chia sẻ cho "khach@example.com" quyền Viewer kèm lời nhắn; danh sách đọc lại có khách, thư từ địa chỉ A, Google không gửi thư', async () => {
    const file = await seedFile('bao-cao-quy.pdf');
    const response = await share(file.id, shareRequest.body);
    expect(response.status).toBe(shareResponse.status);
    const body = (await response.json()) as PermissionList;
    const expected = shareResponse.body as unknown as PermissionList;
    expect(Object.keys(body)).toEqual(Object.keys(expected));
    expect(body.permissions.map((p) => Object.keys(p))).toEqual(expected.permissions.map((p) => Object.keys(p)));
    expect(body.permissions.map((p) => ({ ...p, id: '' }))).toEqual(expected.permissions.map((p) => ({ ...p, id: '' })));
    expect(body.emailSent).toBe(true);
    expect((await list(file.id)).find((p) => p.email === 'khach@example.com')?.role).toBe('reader');
    // Google không gửi thư thông báo.
    expect(fake.calls.find((c) => c.operation === 'permissions.create')!.query.sendNotificationEmail).toBe('false');
    expect(sent()).toHaveLength(1);
    const mail = readMail(sent()[0]!.raw);
    expect(mail.headers).toMatch(new RegExp(`^From: .*<${a.address}>`, 'm'));
    expect(mail.headers).toMatch(new RegExp(`^Reply-To: ${a.address}`, 'm'));
    expect(mail.headers).toMatch(/^To: khach@example\.com/m);
    expect(decodeSubject(mail.headers)).toBe('Lan Anh shared "bao-cao-quy.pdf" with you');
    expect(mail.text).toContain(file.id);
    expect(mail.text).toContain('Viewer');
    expect(mail.text).toContain('Gửi anh báo cáo');
    expect(mail.text).toContain(a.address);
    expect(mail.headers + mail.text).not.toContain(hubAddress);
  });

  it('SPEC-9/AC-35 vai trò "Owner" hoặc địa chỉ "khong-hop-le" bị từ chối, danh sách quyền không đổi', async () => {
    const file = await seedFile();
    const before = structuredClone(fake.file(file.id)!.permissions);
    expect((await share(file.id, { email: 'khach@example.com', role: 'Owner', note: '' })).status).toBe(422);
    expect((await share(file.id, { email: 'khach@example.com', role: 'owner', note: '' })).status).toBe(422);
    expect((await share(file.id, { email: 'khong-hop-le', role: 'reader', note: '' })).status).toBe(422);
    expect(fake.file(file.id)!.permissions).toEqual(before);
    expect(fake.callCount('permissions.create')).toBe(0);
    expect(sent()).toHaveLength(0);
  });

  it('SPEC-9/AC-36 Drive nhận yêu cầu chia sẻ nhưng đọc lại không có quyền mới: báo chia sẻ lỗi, không thư', async () => {
    const file = await seedFile();
    // Drive giả trả quyền vừa tạo nhưng không lưu nó.
    Object.defineProperty(fake.file(file.id)!.permissions, 'push', { value: () => 0 });
    const response = await share(file.id, shareRequest.body);
    expect(response.status).toBe(502);
    expect(((await response.json()) as { code: string }).code).toBe('NOT_APPLIED');
    expect(sent()).toHaveLength(0);
  });

  it('SPEC-9/AC-37 Drive lưu địa chỉ khác dạng đã gõ: xác nhận hiện địa chỉ Drive đã lưu', async () => {
    const file = await seedFile();
    const permissions = fake.file(file.id)!.permissions;
    // Drive giả lưu "khach@googlemail.com" thành "khach@gmail.com".
    Object.defineProperty(permissions, 'push', {
      value: (...entries: FakeDrivePermission[]) => Array.prototype.push.apply(permissions, entries.map((p) => ({ ...p, emailAddress: p.emailAddress.replace('googlemail', 'gmail') }))),
    });
    // Phản hồi của create lấy từ object trước khi đổi; đọc lại thấy dạng đã lưu.
    const response = await share(file.id, { email: 'Khach@GoogleMail.com', role: 'writer', note: '' });
    expect(response.status).toBe(200);
    const body = (await response.json()) as PermissionList;
    expect(body.permissions.filter((p) => !p.isOwner).map((p) => [p.email, p.role])).toEqual([['khach@gmail.com', 'writer']]);
  });

  it('SPEC-9/AC-38 cấp quyền được nhưng gửi thư lỗi: báo riêng quyền đã cấp, thư chưa gửi', async () => {
    const file = await seedFile();
    gmail.failNext('messages.send', { status: 500 });
    const response = await share(file.id, shareRequest.body);
    expect(response.status).toBe(200);
    const body = (await response.json()) as PermissionList;
    expect(body.emailSent).toBe(false);
    expect(body.permissions.some((p) => p.email === 'khach@example.com')).toBe(true);
    expect(nonOwner(fake.file(file.id)!.permissions).map((p) => p.emailAddress)).toEqual(['khach@example.com']);
  });

  it('SPEC-9/AC-39 file có quyền của khách: chủ lưu trữ ghi rõ, đứng cuối; gỡ quyền khách thì đọc lại không còn khách', async () => {
    const file = await seedFile();
    expect((await share(file.id, shareRequest.body)).status).toBe(200);
    const permissions = await list(file.id);
    expect(permissions.map((p) => p.isOwner)).toEqual([false, true]);
    expect(permissions[1]).toMatchObject({ email: null, role: 'owner', isOwner: true });
    const guest = permissions[0]!;
    const response = await call('DELETE', `${path(file.id)}/${guest.id}`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as PermissionList;
    expect(body.permissions.map((p) => p.isOwner)).toEqual([true]);
    expect((await list(file.id)).some((p) => p.email === 'khach@example.com')).toBe(false);
    // Quyền chủ lưu trữ không gỡ được.
    const owner = (await list(file.id))[0]!;
    expect((await call('DELETE', `${path(file.id)}/${owner.id}`)).status).toBe(422);
    expect(fake.file(file.id)!.permissions).toHaveLength(1);
  });

  it('SPEC-9/AC-40 quyền của khách đã bị gỡ: gỡ lần nữa không báo lỗi', async () => {
    const file = await seedFile();
    const guest = ((await (await share(file.id, shareRequest.body)).json()) as PermissionList).permissions.find((p) => !p.isOwner)!;
    expect((await call('DELETE', `${path(file.id)}/${guest.id}`)).status).toBe(200);
    const again = await call('DELETE', `${path(file.id)}/${guest.id}`);
    expect(again.status).toBe(200);
    expect(((await again.json()) as PermissionList).permissions.map((p) => p.isOwner)).toEqual([true]);
  });

  it('SPEC-9/AC-41 chia sẻ cho alias B cùng hub: thông báo không có gì được chia sẻ; không thư; danh sách quyền không đổi; không gọi Google', async () => {
    const file = await seedFile();
    const before = structuredClone(fake.file(file.id)!.permissions);
    fake.calls.length = 0;
    for (const email of [b.address, ` ${b.address.toUpperCase()} `, hubAddress]) {
      const response = await share(file.id, { email, role: 'reader', note: '' });
      expect(response.status).toBe(sameHub.status);
      const body = (await response.json()) as Record<string, unknown>;
      expect({ code: body.code, details: body.details }).toEqual(sameHub.body);
    }
    expect(fake.calls).toHaveLength(0);
    expect(fake.file(file.id)!.permissions).toEqual(before);
    expect(sent()).toHaveLength(0);
  });

  it('SPEC-9/AC-84 Google trả mục quyền của chủ sở hữu khi A chia sẻ: không ghi nhận quyền mới, báo không có gì được chia sẻ', async () => {
    const file = await seedFile();
    // Địa chỉ người nhận là một tên khác của hộp thư chủ: Google trả lại quyền owner.
    fake.file(file.id)!.permissions[0]!.emailAddress = 'ten-khac-cua-hub@example.com';
    const response = await share(file.id, { email: 'ten-khac-cua-hub@example.com', role: 'reader', note: '' });
    expect(response.status).toBe(sameHub.status);
    const body = (await response.json()) as Record<string, unknown>;
    expect({ code: body.code, details: body.details }).toEqual(sameHub.body);
    expect(fake.file(file.id)!.permissions.map((p) => p.role)).toEqual(['owner']);
    expect(sent()).toHaveLength(0);
  });

  it('SPEC-9/AC-91 Drive lưu quyền của "Khach@Example.com" dưới dạng "khach@example.com": gỡ được theo id quyền, đọc lại không còn', async () => {
    const file = await seedFile();
    const shared = (await (await share(file.id, { email: 'Khach@Example.com', role: 'reader', note: '' })).json()) as PermissionList;
    const guest = shared.permissions.find((p) => !p.isOwner)!;
    expect(guest.email).toBe('khach@example.com');
    const response = await call('DELETE', `${path(file.id)}/${guest.id}`);
    expect(response.status).toBe(200);
    expect(fake.calls.filter((c) => c.operation === 'permissions.delete').map((c) => c.path.split('/').pop())).toEqual([guest.id]);
    expect(nonOwner(fake.file(file.id)!.permissions)).toEqual([]);
  });
});
