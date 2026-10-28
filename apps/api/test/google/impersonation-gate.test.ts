import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../../src/common/logging/logger';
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
      mailbox: 'hub-prod@inapps.net',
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
      expect(line).toMatchObject({ level: 40, mailbox: 'nv@inapps.net' });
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
      expect(line).toMatchObject({ msg: 'Impersonation request refused', mailbox: 'ceo@inapps.net' });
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

  it('SPEC-2/AC-47: so khớp địa chỉ không phân biệt hoa thường và bỏ khoảng trắng hai đầu, nhưng không khớp địa chỉ gần giống', async () => {
    const { gate } = productionGate();

    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, '  HUB-A@Inapps.NET ')).resolves.toBeUndefined();
    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, 'hub-a@inapps.net.evil.example')).rejects.toBeInstanceOf(
      ImpersonationDeniedError,
    );
    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, 'xhub-a@inapps.net')).rejects.toBeInstanceOf(
      ImpersonationDeniedError,
    );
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
    expect(Object.keys(line).sort()).toEqual(['flow', 'level', 'mailbox', 'msg', 'pid', 'hostname', 'time'].sort());
    expect(out.raw()).not.toMatch(/token|secret|password|\[REDACTED\]/i);
  });
});
