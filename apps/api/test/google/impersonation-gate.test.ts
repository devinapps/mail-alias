import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { maskAddress } from '../../src/common/logging/address-mask';
import { createLogger,SENSITIVE_KEY_PATTERN } from '../../src/common/logging/logger';
import { GOOGLE_FLOW, type GoogleFlow } from '../../src/google/google-flow';
import { ImpersonationDeniedError, ImpersonationGate } from '../../src/google/impersonation-gate';

function capture() {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      chunks.push(chunk.toString());
      done();
    },
  });
  return {
    stream,
    raw: () => chunks.join(''),
    lines: () =>
      chunks
        .join('')
        .split('\n')
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

const ALL_FLOWS = Object.values(GOOGLE_FLOW) as GoogleFlow[];

// Môi trường production: một hub, một admin directory, một hộp thư kiểm tra, hai hộp thư liên kết (hai admin).
function productionGate(hubs: string[] = ['hub-a@inapps.net']) {
  const out = capture();
  const gate = new ImpersonationGate({
    logger: createLogger({ stream: out.stream }),
    hubAddresses: () => hubs,
    directoryAdmin: 'dir.admin@inapps.net',
    probeMailboxes: ['probe@inapps.net'],
    linkedMailboxes: ['lan.admin@inapps.net', 'an.admin@inapps.net'],
  });
  return { gate, out };
}

describe('ImpersonationGate', () => {
  it('SPEC-4/AC-119: backend staging xin token mạo danh hub chỉ có trong danh sách hub production thì bị từ chối và có đúng một dòng log', async () => {
    const out = capture();
    const staging = new ImpersonationGate({
      logger: createLogger({ stream: out.stream }),
      hubAddresses: () => ['hub-staging@inapps.net'],
      directoryAdmin: 'dir.admin.staging@inapps.net',
      probeMailboxes: ['probe.staging@inapps.net'],
      linkedMailboxes: [],
    });
    // Cùng địa chỉ này là hub hợp lệ của gate production.
    const production = productionGate(['hub-prod@inapps.net']);
    await expect(production.gate.assertAllowed(GOOGLE_FLOW.hub, 'hub-prod@inapps.net')).resolves.toBeUndefined();

    await expect(staging.assertAllowed(GOOGLE_FLOW.hub, 'hub-prod@inapps.net')).rejects.toBeInstanceOf(
      ImpersonationDeniedError,
    );

    expect(out.lines()).toHaveLength(1);
    expect(out.lines()[0]).toMatchObject({
      level: 40,
      msg: 'Impersonation request refused',
      flow: 'hub',
      mailbox: maskAddress('hub-prod@inapps.net'),
    });
  });

  it('SPEC-4/AC-119: hub của chính môi trường được cấp và không có dòng log nào', async () => {
    const out = capture();
    const staging = new ImpersonationGate({
      logger: createLogger({ stream: out.stream }),
      hubAddresses: () => ['hub-staging@inapps.net'],
      directoryAdmin: 'dir.admin.staging@inapps.net',
      probeMailboxes: [],
      linkedMailboxes: [],
    });

    await expect(staging.assertAllowed(GOOGLE_FLOW.hub, 'hub-staging@inapps.net')).resolves.toBeUndefined();
    expect(out.raw()).toBe('');
  });

  it('SPEC-4/AC-119: danh sách hub được đọc lại ở mỗi lần xin (hub vừa gỡ khỏi môi trường bị từ chối)', async () => {
    const hubs = ['hub-a@inapps.net'];
    const { gate } = productionGate(hubs);
    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, 'hub-a@inapps.net')).resolves.toBeUndefined();

    hubs.length = 0;

    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, 'hub-a@inapps.net')).rejects.toBeInstanceOf(
      ImpersonationDeniedError,
    );
  });

  it('SPEC-4/AC-119: danh sách hub lấy bất đồng bộ (từ kho dữ liệu) cũng được kiểm', async () => {
    const out = capture();
    const gate = new ImpersonationGate({
      logger: createLogger({ stream: out.stream }),
      hubAddresses: async () => ['hub-a@inapps.net'],
      directoryAdmin: 'dir.admin@inapps.net',
      probeMailboxes: [],
      linkedMailboxes: [],
    });

    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, 'hub-a@inapps.net')).resolves.toBeUndefined();
    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, 'hub-b@inapps.net')).rejects.toBeInstanceOf(
      ImpersonationDeniedError,
    );
  });

  it('SPEC-4/AC-120: hộp thư nhân viên không thuộc hub, admin directory hay bốn loại hộp thư thì bị từ chối ở mọi luồng và ghi log mỗi lần', async () => {
    const { gate, out } = productionGate();

    for (const flow of ALL_FLOWS) {
      await expect(gate.assertAllowed(flow, 'nv@inapps.net')).rejects.toMatchObject({
        name: 'ImpersonationDeniedError',
        code: 'impersonation_denied',
        flow,
      });
    }

    expect(out.lines()).toHaveLength(ALL_FLOWS.length);
    expect(out.lines().map((line) => line.flow)).toEqual(ALL_FLOWS);
    for (const line of out.lines()) {
      expect(line).toMatchObject({ level: 40, mailbox: maskAddress('nv@inapps.net') });
    }
  });

  it('SPEC-4/AC-120: hộp thư nhân viên chỉ được cấp khi đang trong job chuyển đổi, và bị từ chối lại khi job kết thúc', async () => {
    const { gate } = productionGate();

    const release = gate.grantConversionMailbox('nv@inapps.net');
    await expect(gate.assertAllowed(GOOGLE_FLOW.conversion, 'nv@inapps.net')).resolves.toBeUndefined();
    // Cấp cho luồng chuyển đổi thì luồng khác vẫn từ chối.
    await expect(gate.assertAllowed(GOOGLE_FLOW.probe, 'nv@inapps.net')).rejects.toBeInstanceOf(ImpersonationDeniedError);
    await expect(gate.assertAllowed(GOOGLE_FLOW.candidate_hub, 'nv@inapps.net')).rejects.toBeInstanceOf(
      ImpersonationDeniedError,
    );

    release();

    await expect(gate.assertAllowed(GOOGLE_FLOW.conversion, 'nv@inapps.net')).rejects.toBeInstanceOf(
      ImpersonationDeniedError,
    );
  });

  it('SPEC-4/AC-121: hộp thư kiểm tra trong cấu hình production được cấp token trong luồng kiểm tra (SPEC-2/R-07), không có dòng log', async () => {
    const { gate, out } = productionGate();

    await expect(gate.assertAllowed(GOOGLE_FLOW.probe, 'probe@inapps.net')).resolves.toBeUndefined();
    expect(out.raw()).toBe('');
  });

  it('SPEC-4/AC-121: hộp thư kiểm tra bị từ chối ngoài luồng kiểm tra', async () => {
    const { gate, out } = productionGate();

    const others = ALL_FLOWS.filter((flow) => flow !== GOOGLE_FLOW.probe);
    for (const flow of others) {
      await expect(gate.assertAllowed(flow, 'probe@inapps.net')).rejects.toMatchObject({ flow });
    }
    expect(out.lines().map((line) => line.flow)).toEqual(others);
  });

  it('SPEC-4/AC-121: hộp thư kiểm tra của môi trường khác (không có trong cấu hình môi trường này) bị từ chối', async () => {
    const { gate } = productionGate();

    await expect(gate.assertAllowed(GOOGLE_FLOW.probe, 'probe.staging@inapps.net')).rejects.toBeInstanceOf(
      ImpersonationDeniedError,
    );
  });

  it('SPEC-2/AC-47: "ceo@inapps.net" không thuộc danh sách nào thì bị từ chối ở mọi luồng và ghi log', async () => {
    const { gate, out } = productionGate();
    gate.grantCandidateHub('new-hub@inapps.net');
    gate.grantConversionMailbox('nv@inapps.net');

    for (const flow of ALL_FLOWS) {
      await expect(gate.assertAllowed(flow, 'ceo@inapps.net')).rejects.toMatchObject({
        code: 'impersonation_denied',
        flow,
      });
    }

    expect(out.lines()).toHaveLength(ALL_FLOWS.length);
    for (const line of out.lines()) {
      expect(line).toMatchObject({ msg: 'Impersonation request refused', mailbox: maskAddress('ceo@inapps.net') });
    }
  });

  it('SPEC-2/AC-47: admin directory được mạo danh ở mọi luồng', async () => {
    const { gate, out } = productionGate();

    for (const flow of ALL_FLOWS) {
      await expect(gate.assertAllowed(flow, 'dir.admin@inapps.net')).resolves.toBeUndefined();
    }
    expect(out.raw()).toBe('');
  });

  it('SPEC-2/AC-47: hộp thư liên kết chỉ được mạo danh trong luồng hộp thư liên kết (SPEC-2/R-17), mỗi admin một hộp thư', async () => {
    const { gate, out } = productionGate();

    await expect(gate.assertAllowed(GOOGLE_FLOW.linked_mailbox, 'lan.admin@inapps.net')).resolves.toBeUndefined();
    await expect(gate.assertAllowed(GOOGLE_FLOW.linked_mailbox, 'an.admin@inapps.net')).resolves.toBeUndefined();
    expect(out.raw()).toBe('');

    for (const flow of ALL_FLOWS.filter((f) => f !== GOOGLE_FLOW.linked_mailbox)) {
      await expect(gate.assertAllowed(flow, 'lan.admin@inapps.net')).rejects.toMatchObject({ flow });
    }
    // Hộp thư kiểm tra không dùng được trong luồng hộp thư liên kết.
    await expect(gate.assertAllowed(GOOGLE_FLOW.linked_mailbox, 'probe@inapps.net')).rejects.toMatchObject({
      flow: 'linked_mailbox',
    });
  });

  it('SPEC-2/AC-47: hub ứng viên chỉ được cấp trong luồng thêm hoặc bật lại hub và bị gỡ khi lần đó kết thúc (SPEC-2/R-13)', async () => {
    const { gate, out } = productionGate();

    await expect(gate.assertAllowed(GOOGLE_FLOW.candidate_hub, 'new-hub@inapps.net')).rejects.toMatchObject({
      flow: 'candidate_hub',
    });

    const release = gate.grantCandidateHub('new-hub@inapps.net');
    await expect(gate.assertAllowed(GOOGLE_FLOW.candidate_hub, 'new-hub@inapps.net')).resolves.toBeUndefined();
    // Ngoài luồng thêm hub thì vẫn từ chối.
    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, 'new-hub@inapps.net')).rejects.toMatchObject({ flow: 'hub' });
    await expect(gate.assertAllowed(GOOGLE_FLOW.conversion, 'new-hub@inapps.net')).rejects.toMatchObject({
      flow: 'conversion',
    });

    release();
    release(); // gỡ lần hai không lỗi, không ảnh hưởng

    await expect(gate.assertAllowed(GOOGLE_FLOW.candidate_hub, 'new-hub@inapps.net')).rejects.toMatchObject({
      flow: 'candidate_hub',
    });
    expect(out.lines().map((line) => line.flow)).toEqual(['candidate_hub', 'hub', 'conversion', 'candidate_hub']);
  });

  it('SPEC-2/AC-47: hai lần thêm hub trùng địa chỉ chồng nhau, gỡ một lần chưa làm mất quyền của lần còn lại', async () => {
    const { gate } = productionGate();

    const first = gate.grantCandidateHub('new-hub@inapps.net');
    const second = gate.grantCandidateHub('new-hub@inapps.net');
    first();

    await expect(gate.assertAllowed(GOOGLE_FLOW.candidate_hub, 'new-hub@inapps.net')).resolves.toBeUndefined();

    second();

    await expect(gate.assertAllowed(GOOGLE_FLOW.candidate_hub, 'new-hub@inapps.net')).rejects.toBeInstanceOf(
      ImpersonationDeniedError,
    );
  });

  it('SPEC-2/AC-47: chữ hoa ASCII được chấp nhận và so khớp theo chữ thường (cả địa chỉ trong cấu hình viết hoa), nhưng không khớp địa chỉ gần giống', async () => {
    const out = capture();
    const gate = new ImpersonationGate({
      logger: createLogger({ stream: out.stream }),
      hubAddresses: () => ['Hub-A@Inapps.NET'],
      directoryAdmin: 'Dir.Admin@Inapps.net',
      probeMailboxes: ['PROBE@inapps.net'],
      linkedMailboxes: [],
    });

    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, 'HUB-A@Inapps.NET')).resolves.toBeUndefined();
    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, 'dir.admin@inapps.net')).resolves.toBeUndefined();
    await expect(gate.assertAllowed(GOOGLE_FLOW.probe, 'Probe@inapps.net')).resolves.toBeUndefined();
    expect(out.raw()).toBe('');
    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, 'hub-a@inapps.net.evil.example')).rejects.toBeInstanceOf(
      ImpersonationDeniedError,
    );
    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, 'xhub-a@inapps.net')).rejects.toBeInstanceOf(
      ImpersonationDeniedError,
    );
  });

  it('SPEC-4/AC-119: địa chỉ có khoảng trắng hoặc ký tự điều khiển ở hai đầu bị từ chối (người gọi sẽ mạo danh đúng chuỗi thô)', async () => {
    const { gate, out } = productionGate();
    const padded = ['  hub-a@inapps.net ', ' hub-a@inapps.net', 'hub-a@inapps.net ', 'hub-a@inapps.net\n', '\thub-a@inapps.net'];

    for (const mailbox of padded) {
      await expect(gate.assertAllowed(GOOGLE_FLOW.hub, mailbox)).rejects.toBeInstanceOf(ImpersonationDeniedError);
    }
    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, ' dir.admin@inapps.net')).rejects.toBeInstanceOf(
      ImpersonationDeniedError,
    );
    expect(out.lines()).toHaveLength(padded.length + 1);
  });

  it.each([
    ['dấu Kelvin (U+212A) hạ chữ thường thành k', 'hub-\u212A@inapps.net'],
    ['chữ rộng toàn phần (NFKC thành ASCII)', '\uFF48\uFF55\uFF42-a@inapps.net'],
    ['chữ a Cyrillic giống Latin', 'hub-\u0430@inapps.net'],
    ['chữ s dài U+017F', 'hub-a@inapp\u017F.net'],
    ['dấu kết hợp (NFC khác NFD)', 'hub-a\u0301@inapps.net'],
  ])('SPEC-4/AC-119: địa chỉ không phải ASCII bị từ chối, không so khớp qua chuẩn hoá Unicode: %s', async (_name, mailbox) => {
    const { gate } = productionGate(['hub-k@inapps.net', 'hub-a@inapps.net']);

    for (const flow of ALL_FLOWS) {
      await expect(gate.assertAllowed(flow, mailbox)).rejects.toMatchObject({ code: 'impersonation_denied', flow });
    }
  });

  it('SPEC-4/AC-119: địa chỉ cộng thêm (plus-addressing) của hub hay admin directory vẫn bị từ chối', async () => {
    const { gate } = productionGate();

    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, 'hub-a+x@inapps.net')).rejects.toBeInstanceOf(
      ImpersonationDeniedError,
    );
    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, 'dir.admin+x@inapps.net')).rejects.toBeInstanceOf(
      ImpersonationDeniedError,
    );
  });

  it('SPEC-4/AC-119: danh sách hub không đọc được (ném đồng bộ hoặc từ chối bất đồng bộ) thì từ chối đóng, đúng một dòng log và không mang thông báo lỗi của nguồn', async () => {
    const loaders: Array<() => never | Promise<never>> = [
      () => {
        throw new Error('db password=hunter2 down');
      },
      () => Promise.reject(new Error('db password=hunter2 down')),
    ];

    for (const hubAddresses of loaders) {
      const out = capture();
      const gate = new ImpersonationGate({
        logger: createLogger({ stream: out.stream }),
        hubAddresses,
        directoryAdmin: 'dir.admin@inapps.net',
        probeMailboxes: [],
        linkedMailboxes: [],
      });

      await expect(gate.assertAllowed(GOOGLE_FLOW.hub, 'hub-a@inapps.net')).rejects.toMatchObject({
        name: 'ImpersonationDeniedError',
        code: 'impersonation_denied',
        flow: 'hub',
      });

      expect(out.lines()).toHaveLength(1);
      expect(out.lines()[0]).toMatchObject({
        level: 40,
        msg: 'Impersonation request refused',
        flow: 'hub',
        mailbox: maskAddress('hub-a@inapps.net'),
      });
      expect(out.raw()).not.toMatch(/hunter2|db password|down/);
    }
  });

  it('SPEC-4/AC-119: danh sách hub không đọc được thì luồng kiểm tra, hộp thư liên kết, hub ứng viên, chuyển đổi và admin directory vẫn chạy và không đọc danh sách hub', async () => {
    for (const fail of [
      () => {
        throw new Error('down');
      },
      () => Promise.reject(new Error('down')),
    ]) {
      let reads = 0;
      const out = capture();
      const gate = new ImpersonationGate({
        logger: createLogger({ stream: out.stream }),
        hubAddresses: () => {
          reads += 1;
          return fail();
        },
        directoryAdmin: 'dir.admin@inapps.net',
        probeMailboxes: ['probe@inapps.net'],
        linkedMailboxes: ['lan.admin@inapps.net'],
      });
      gate.grantCandidateHub('new-hub@inapps.net');
      gate.grantConversionMailbox('nv@inapps.net');

      await expect(gate.assertAllowed(GOOGLE_FLOW.probe, 'probe@inapps.net')).resolves.toBeUndefined();
      await expect(gate.assertAllowed(GOOGLE_FLOW.linked_mailbox, 'lan.admin@inapps.net')).resolves.toBeUndefined();
      await expect(gate.assertAllowed(GOOGLE_FLOW.candidate_hub, 'new-hub@inapps.net')).resolves.toBeUndefined();
      await expect(gate.assertAllowed(GOOGLE_FLOW.conversion, 'nv@inapps.net')).resolves.toBeUndefined();
      await expect(gate.assertAllowed(GOOGLE_FLOW.hub, 'dir.admin@inapps.net')).resolves.toBeUndefined();

      expect(reads).toBe(0);
      expect(out.raw()).toBe('');
    }
  });

  it('SPEC-4/AC-119: cấu hình môi trường thiếu admin directory (rỗng hoặc toàn khoảng trắng hay không phải địa chỉ) thì không dựng được cổng', () => {
    for (const directoryAdmin of ['', '   ', 'not-an-address', 'dir.admin\u212A@inapps.net']) {
      expect(
        () =>
          new ImpersonationGate({
            logger: createLogger({ stream: capture().stream }),
            hubAddresses: () => [],
            directoryAdmin,
            probeMailboxes: [],
            linkedMailboxes: [],
          }),
      ).toThrow(/directoryAdmin/);
    }
  });

  it('SPEC-4/AC-119: mục trống trong hộp thư kiểm tra, hộp thư liên kết và danh sách hub bị bỏ qua nên hộp thư trống không bao giờ được cấp', async () => {
    const out = capture();
    const gate = new ImpersonationGate({
      logger: createLogger({ stream: out.stream }),
      hubAddresses: () => ['', '  ', 'hub-a@inapps.net'],
      directoryAdmin: 'dir.admin@inapps.net',
      probeMailboxes: ['', ' ', 'probe@inapps.net'],
      linkedMailboxes: ['', '\t', 'lan.admin@inapps.net'],
    });

    for (const flow of ALL_FLOWS) {
      for (const blank of ['', '   ']) {
        await expect(gate.assertAllowed(flow, blank)).rejects.toMatchObject({ code: 'impersonation_denied', flow });
      }
    }
    expect(out.lines()).toHaveLength(ALL_FLOWS.length * 2);
    // Mục hợp lệ cùng danh sách vẫn dùng được.
    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, 'hub-a@inapps.net')).resolves.toBeUndefined();
    await expect(gate.assertAllowed(GOOGLE_FLOW.probe, 'probe@inapps.net')).resolves.toBeUndefined();
    await expect(gate.assertAllowed(GOOGLE_FLOW.linked_mailbox, 'lan.admin@inapps.net')).resolves.toBeUndefined();
  });

  it('SPEC-4/AC-119: dòng log từ chối cắt hộp thư ở 254 ký tự', async () => {
    const { gate, out } = productionGate();
    const long = `${'a'.repeat(1000)}@inapps.net`;

    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, long)).rejects.toBeInstanceOf(ImpersonationDeniedError);

    const [line] = out.lines();
    expect(line.mailbox).toBe('a'.repeat(254));
  });

  it('SPEC-4/AC-119: dòng log từ chối chỉ mang ký tự ASCII in được, ký tự khác được thoát', async () => {
    const { gate, out } = productionGate();

    for (const mailbox of ['hub-\u212A@inapps.net', ' hub-a@inapps.net\n', 'x\u{1F600}@inapps.net']) {
      await expect(gate.assertAllowed(GOOGLE_FLOW.hub, mailbox)).rejects.toBeInstanceOf(ImpersonationDeniedError);
    }

    expect(out.lines().map((line) => line.mailbox)).toEqual([
      maskAddress('hub-\\u212a@inapps.net'),
      maskAddress('\\u0020hub-a@inapps.net\\u000a'),
      maskAddress('x\\u{1f600}@inapps.net'),
    ]);
  });

  it('SPEC-2/AC-47: luồng không biết (giá trị ngoài GOOGLE_FLOW) thì chỉ được hub và admin directory', async () => {
    const { gate } = productionGate();
    const unknownFlow = 'bogus' as GoogleFlow;

    await expect(gate.assertAllowed(unknownFlow, 'hub-a@inapps.net')).resolves.toBeUndefined();
    await expect(gate.assertAllowed(unknownFlow, 'probe@inapps.net')).rejects.toBeInstanceOf(ImpersonationDeniedError);
  });

  it('SPEC-4/AC-119: dòng log từ chối chỉ mang luồng và hộp thư, không mang mật khẩu, token hay bí mật', async () => {
    const { gate, out } = productionGate();

    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, 'ceo@inapps.net')).rejects.toBeInstanceOf(ImpersonationDeniedError);

    const [line] = out.lines();
    expect(line).toMatchObject({ flow: 'hub', mailbox: maskAddress('ceo@inapps.net') });
    expect(Object.keys(line).filter((key) => SENSITIVE_KEY_PATTERN.test(key))).toEqual([]);
    expect(out.raw()).not.toMatch(/token|secret|password|\[REDACTED\]/i);
  });
});
