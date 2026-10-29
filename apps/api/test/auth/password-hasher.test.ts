import * as argon2 from 'argon2';
import * as bcrypt from 'bcryptjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PasswordHasher } from '../../src/auth/password-hasher';

// argon2.verify thật, bọc để đếm lời gọi (đường địa chỉ không tồn tại phải thật sự chạy verify).
vi.mock('argon2', async (importOriginal) => {
  const actual = await importOriginal<typeof import('argon2')>();
  return { ...actual, verify: vi.fn(actual.verify) };
});

// Phần tham số của chuỗi PHC: `$argon2id$v=19$m=..,p=..,t=..$` (trước salt).
const paramsOf = (hash: string): string => hash.split('$').slice(1, 4).join('$');

describe('PasswordHasher (DSN-1/RZ-03, DSN-1/DM-05)', () => {
  const hasher = new PasswordHasher();

  afterEach(() => {
    vi.mocked(argon2.verify).mockClear();
  });

  it('DSN-1/RZ-03 băm Argon2id thành chuỗi PHC có salt ngẫu nhiên, verify đúng và sai', async () => {
    const first = await hasher.hash('Aa1!aaaa');
    const second = await hasher.hash('Aa1!aaaa');

    expect(first).toMatch(/^\$argon2id\$v=19\$[mtp]=\d+,[mtp]=\d+,[mtp]=\d+\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);
    expect(first.split('$')[4]).not.toBe(second.split('$')[4]);
    expect(first).not.toBe(second);
    expect(first).not.toContain('Aa1!aaaa');
    await expect(hasher.verify(first, 'Aa1!aaaa')).resolves.toBe(true);
    await expect(hasher.verify(first, 'Bb2@bbbb')).resolves.toBe(false);
  });

  it('DSN-1/RZ-03 verify nhận băm bcrypt của app cũ (bcryptjs) và needsRehash báo phải băm lại', async () => {
    const legacy = await bcrypt.hash('Old1234!', 4);

    await expect(hasher.verify(legacy, 'Old1234!')).resolves.toBe(true);
    await expect(hasher.verify(legacy, 'Old1234?')).resolves.toBe(false);
    expect(hasher.needsRehash(legacy)).toBe(true);
  });

  it('DSN-1/RZ-03 needsRehash chỉ false với Argon2id theo tham số hiện tại', async () => {
    const current = await hasher.hash('Aa1!aaaa');
    const weaker = await argon2.hash('Aa1!aaaa', { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
    const argon2i = await argon2.hash('Aa1!aaaa', { type: argon2.argon2i });

    expect(hasher.needsRehash(current)).toBe(false);
    expect(paramsOf(weaker)).not.toBe(paramsOf(current));
    expect(hasher.needsRehash(weaker)).toBe(true);
    expect(hasher.needsRehash(argon2i)).toBe(true);
  });

  it('DSN-1/RZ-03 chuỗi băm không theo định dạng nào đã biết thì verify là false', async () => {
    await expect(hasher.verify('Aa1!aaaa', 'Aa1!aaaa')).resolves.toBe(false);
    await expect(hasher.verify('', '')).resolves.toBe(false);
  });

  it('DSN-1/RZ-03 chuỗi băm có tiền tố đã biết nhưng hỏng (băm cũ chuyển sang bị hỏng) thì verify là false, không ném lỗi', async () => {
    for (const broken of [
      '$argon2id$garbage',
      '$argon2id$v=19$m=65536,t=3,p=4$AAAA$BBBB',
      `$2a$04$${'!'.repeat(53)}`,
      `$2a$99$${'a'.repeat(53)}`,
    ]) {
      await expect(hasher.verify(broken, 'Aa1!aaaa'), broken).resolves.toBe(false);
    }
  });

  it('DSN-1/RZ-03 đường địa chỉ không tồn tại chạy argon2.verify trên băm giả cùng tham số và luôn false', async () => {
    const current = await hasher.hash('Aa1!aaaa');
    const verify = vi.mocked(argon2.verify);
    verify.mockClear();

    await expect(hasher.verifyUnknownAccount('Aa1!aaaa')).resolves.toBe(false);

    expect(verify).toHaveBeenCalledTimes(1);
    const [dummy, password] = verify.mock.calls[0]!;
    expect(password).toBe('Aa1!aaaa');
    expect(paramsOf(dummy)).toBe(paramsOf(current));
  });
});
