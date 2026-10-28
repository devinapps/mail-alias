import { describe, expect, it } from 'vitest';
import { parseConfig } from './config.loader';
import { SecretsError, loadSecrets, loadSecretsOrExit, secretParameterName, type SsmClient } from './secrets';

// Client SSM giả: kho tham số trong bộ nhớ, ghi lại mỗi lần gọi để kiểm tra WithDecryption.
class FakeSsm implements SsmClient {
  readonly calls: { Name: string; WithDecryption: boolean }[] = [];
  constructor(readonly store: Record<string, string | undefined>) {}
  async getParameter(input: { Name: string; WithDecryption: boolean }) {
    this.calls.push(input);
    const value = this.store[input.Name];
    return { Parameter: value === undefined ? undefined : { Name: input.Name, Value: value } };
  }
}

// Cấu hình chỉ chứa tên tham số, không chứa giá trị bí mật (SPEC-4/R-05).
const REFS = { signing_key: '/staging/secrets/signing-key' };
const MISSING_SIGNING_KEY =
  'Không đọc được bí mật signing_key từ tham số SSM /staging/secrets/signing-key: tham số không tồn tại hoặc rỗng';

describe('DSN-1/RZ-81 bí mật được đọc từ SSM mỗi lần khởi động', () => {
  // Mức bộ nạp: chưa có người dùng cuối của khóa ký, nên "app dùng K2" mới được chứng minh ở phần bộ nạp, chưa ở đường chạy thật.
  it('SPEC-4/AC-16 RZ-81: mỗi lần gọi đọc lại giá trị mới nhất từ SSM, không cache giữa các lần (K1 rồi K2 với cùng cấu hình)', async () => {
    const ssm = new FakeSsm({ '/staging/secrets/signing-key': 'K1' });

    const first = await loadSecrets(REFS, ssm, ['signing_key']);
    expect(first).toEqual({ signing_key: 'K1' });

    // Vận hành cập nhật kho bí mật; không đổi code, không đổi cấu hình.
    ssm.store['/staging/secrets/signing-key'] = 'K2';
    const afterRestart = await loadSecrets(REFS, ssm, ['signing_key']);

    expect(afterRestart).toEqual({ signing_key: 'K2' });
    expect(REFS).toEqual({ signing_key: '/staging/secrets/signing-key' });
  });

  it('RZ-81: giải mã SecureString khi đọc, mỗi bí mật đọc đúng một lần theo thứ tự cấu hình qua tên tham số của nó', async () => {
    const ssm = new FakeSsm({ '/staging/secrets/signing-key': 'K1', '/staging/secrets/db-password': 'P1' });

    await loadSecrets({ signing_key: '/staging/secrets/signing-key', db_password: '/staging/secrets/db-password' }, ssm, [
      'signing_key',
      'db_password',
    ]);

    expect(ssm.calls).toEqual([
      { Name: '/staging/secrets/signing-key', WithDecryption: true },
      { Name: '/staging/secrets/db-password', WithDecryption: true },
    ]);
  });
});

describe('DSN-1/RZ-81 cấu hình chỉ chứa tên tham số SSM', () => {
  it('RZ-81: tên tham số hợp lệ có dạng /<env>/secrets/<tên>', () => {
    expect(secretParameterName.parse('/staging/secrets/signing-key')).toBe('/staging/secrets/signing-key');
    expect(secretParameterName.parse('/production/secrets/google/client-secret')).toBe(
      '/production/secrets/google/client-secret',
    );
  });

  it.each([
    ['một giá trị bí mật trần', 'K1-raw-secret-value'],
    ['tham số ngoài prefix secrets', '/staging/settings/invite_proof_enabled'],
    ['thiếu tên sau prefix', '/staging/secrets/'],
    ['chuỗi rỗng', ''],
    ['đoạn .. thoát khỏi prefix', '/staging/secrets/../x'],
    ['đoạn .. ở cuối', '/staging/secrets/..'],
    ['đoạn . đứng riêng', '/staging/secrets/./x'],
    ['đoạn . ở cuối', '/staging/secrets/a/.'],
  ])('RZ-81: từ chối %s', (_label, value) => {
    expect(secretParameterName.safeParse(value).success).toBe(false);
  });
});

describe('DSN-1/IC-07 thiếu bí mật thì không khởi động, không lộ giá trị', () => {
  it('IC-07: tham số không tồn tại thì lỗi nêu tên khóa và tên tham số', async () => {
    const error = await loadSecrets(REFS, new FakeSsm({}), ['signing_key']).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(SecretsError);
    expect((error as SecretsError).message).toBe(MISSING_SIGNING_KEY);
    expect((error as SecretsError).keys).toEqual(['signing_key']);
  });

  it('IC-07: tham số có giá trị rỗng bị coi là thiếu', async () => {
    const ssm = new FakeSsm({ '/staging/secrets/signing-key': '' });

    await expect(loadSecrets(REFS, ssm, ['signing_key'])).rejects.toThrow(MISSING_SIGNING_KEY);
  });

  it('IC-07: client SSM ném lỗi chứa giá trị thì thông báo chỉ giữ tên khóa, tên tham số và loại lỗi', async () => {
    const ssm: SsmClient = {
      async getParameter() {
        const error = new Error('AccessDenied while reading value hunter2-secret');
        error.name = 'AccessDeniedException';
        throw error;
      },
    };

    const error = await loadSecrets(REFS, ssm, ['signing_key']).catch((e: unknown) => e);

    expect((error as SecretsError).message).toBe(
      'Không đọc được bí mật signing_key từ tham số SSM /staging/secrets/signing-key: AccessDeniedException',
    );
    expect(String(error)).not.toContain('hunter2-secret');
    expect((error as SecretsError).stack).not.toContain('hunter2-secret');
  });

  it('IC-07: nhiều bí mật lỗi thì thông báo nêu đủ từng khóa', async () => {
    const error = await loadSecrets(
      { signing_key: '/staging/secrets/signing-key', db_password: '/staging/secrets/db-password' },
      new FakeSsm({}),
      ['signing_key', 'db_password'],
    ).catch((e: unknown) => e);

    expect((error as SecretsError).keys).toEqual(['signing_key', 'db_password']);
    expect((error as SecretsError).message.split('\n')).toEqual([
      MISSING_SIGNING_KEY,
      'Không đọc được bí mật db_password từ tham số SSM /staging/secrets/db-password: tham số không tồn tại hoặc rỗng',
    ]);
  });

  it('IC-07: loadSecretsOrExit thoát với mã 1 và ghi thông báo khi thiếu, trả bí mật khi đủ', async () => {
    const logs: string[] = [];
    const exit = ((code: number) => {
      throw new Error(`exit ${code}`);
    }) as (code: number) => never;

    await expect(loadSecretsOrExit(REFS, new FakeSsm({}), ['signing_key'], { exit, log: (m) => logs.push(m) })).rejects.toThrow('exit 1');
    expect(logs).toEqual([MISSING_SIGNING_KEY]);

    const ok = await loadSecretsOrExit(REFS, new FakeSsm({ '/staging/secrets/signing-key': 'K1' }), ['signing_key'], {
      exit,
    });
    expect(ok).toEqual({ signing_key: 'K1' });
  });
});

describe('SPEC-4/R-05, DSN-1/RZ-81 tham chiếu cấu hình phải là tên tham số SSM, kiểm trước khi gọi SSM', () => {
  const RAW = 'K1-raw-secret-value';
  const NOT_A_NAME = 'giá trị cấu hình của signing_key không phải tên tham số SSM';

  it('RZ-81: giá trị bí mật trần đặt trong cấu hình bị từ chối, lỗi chỉ nêu tên khóa, không gọi SSM', async () => {
    const ssm = new FakeSsm({ [RAW]: 'whatever' });

    const error = await loadSecrets({ signing_key: RAW }, ssm, ['signing_key']).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(SecretsError);
    expect((error as SecretsError).message).toBe(NOT_A_NAME);
    expect((error as SecretsError).keys).toEqual(['signing_key']);
    expect((error as SecretsError).message).not.toContain(RAW);
    expect(String(error)).not.toContain(RAW);
    expect((error as SecretsError).stack).not.toContain(RAW);
    expect(ssm.calls).toHaveLength(0);
  });

  it('RZ-81: một tham chiếu sai làm cả lần tải thất bại trước khi gọi SSM cho các khóa hợp lệ', async () => {
    const ssm = new FakeSsm({ '/staging/secrets/db-password': 'P1' });

    const error = await loadSecrets(
      { db_password: '/staging/secrets/db-password', signing_key: RAW },
      ssm,
      ['db_password', 'signing_key'],
    ).catch((e: unknown) => e);

    expect((error as SecretsError).message).toBe(NOT_A_NAME);
    expect(ssm.calls).toHaveLength(0);
  });

  it('RZ-81: loadSecretsOrExit thoát với mã 1 và không ghi giá trị bí mật trần ra log', async () => {
    const logs: string[] = [];
    const exit = ((code: number) => {
      throw new Error(`exit ${code}`);
    }) as (code: number) => never;

    await expect(
      loadSecretsOrExit({ signing_key: RAW }, new FakeSsm({}), ['signing_key'], { exit, log: (m) => logs.push(m) }),
    ).rejects.toThrow('exit 1');

    expect(logs).toEqual([NOT_A_NAME]);
    expect(logs.join('\n')).not.toContain(RAW);
  });
});

describe('DSN-1/IC-07 bí mật bắt buộc thiếu thì không khởi động', () => {
  it('IC-07: khóa bắt buộc vắng trong cấu hình thì lỗi nêu tên khóa, không gọi SSM', async () => {
    const ssm = new FakeSsm({});

    const error = await loadSecrets({}, ssm, ['signing_key']).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(SecretsError);
    expect((error as SecretsError).message).toBe('Thiếu bí mật bắt buộc signing_key trong cấu hình');
    expect((error as SecretsError).keys).toEqual(['signing_key']);
    expect(ssm.calls).toHaveLength(0);
  });

  it('IC-07: khóa không bắt buộc vắng trong cấu hình thì không phải lỗi', async () => {
    const values = await loadSecrets(REFS, new FakeSsm({ '/staging/secrets/signing-key': 'K1' }), ['signing_key']);

    expect(values).toEqual({ signing_key: 'K1' });
  });

  it.each([
    ['chỉ có dấu cách', '   '],
    ['chỉ có xuống dòng và tab', '\n\t'],
  ])('IC-07: giá trị SSM %s bị coi là thiếu', async (_label, value) => {
    const ssm = new FakeSsm({ '/staging/secrets/signing-key': value });

    await expect(loadSecrets(REFS, ssm, ['signing_key'])).rejects.toThrow(MISSING_SIGNING_KEY);
  });

  it('IC-07: loadSecretsOrExit thoát với mã 1 và nêu tên khóa khi thiếu khóa bắt buộc', async () => {
    const logs: string[] = [];
    const exit = ((code: number) => {
      throw new Error(`exit ${code}`);
    }) as (code: number) => never;

    await expect(
      loadSecretsOrExit({}, new FakeSsm({}), ['signing_key'], { exit, log: (m) => logs.push(m) }),
    ).rejects.toThrow('exit 1');

    expect(logs).toEqual(['Thiếu bí mật bắt buộc signing_key trong cấu hình']);
  });
});

describe('SPEC-4/R-05 tệp cấu hình không chứa giá trị bí mật', () => {
  it('R-05: schema cấu hình từ chối khóa lạ như signing_key, giá trị bí mật không có chỗ trong tệp', () => {
    const text = `
ops:
  mailbox: ops@example.test
release:
  lock_stale_after: 15m
web:
  origin: https://app.example.test
http:
  body_limit_bytes: 1048576
signing_key: K1
`;
    expect(() => parseConfig(text)).toThrow('Khóa cấu hình không được biết: signing_key');
  });
});
