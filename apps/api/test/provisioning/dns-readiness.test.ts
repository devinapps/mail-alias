import { describe, expect, it } from 'vitest';
import { checkDnsReadiness, type DnsResolverPort, type MxProbePort } from '../../src/provisioning/dns-readiness';
import { testAddress } from '../support/accounts';

// PLAN-4/TK-58, SPEC-3/R-28, DSN-1/RZ-72: điều kiện DNS trước khi alias ready, qua cổng resolver và cổng thăm dò MX tiêm vào.
const ALIAS = testAddress('dns-alias');
const GOOGLE_MX = ['aspmx.l.google.com', 'alt1.aspmx.l.google.com'];

interface Zone {
  mx: string[];
  txt: string[];
}

const resolverFor = (zones: Record<string, Zone>): DnsResolverPort => ({
  resolveMx: async (domain) => zones[domain]?.mx ?? [],
  resolveTxt: async (domain) => zones[domain]?.txt ?? [],
});

// Cổng thăm dò ghi lại từng lần hỏi và trả theo bảng `accepts` (mặc định nhận).
const probeWith = (accepts: (mx: string) => boolean = () => true) => {
  const asked: { mx: string; address: string }[] = [];
  const port: MxProbePort = {
    acceptsRecipient: async (mx, address) => {
      asked.push({ mx, address });
      return accepts(mx);
    },
  };
  return { port, asked };
};

const domainOf = (address: string) => address.slice(address.lastIndexOf('@') + 1);

describe('kiểm DNS trước khi alias ready', () => {
  it('SPEC-3/AC-57 domain có 2 bản ghi v=spf1 không đạt, và không thăm dò MX nào', async () => {
    const probe = probeWith();
    const resolver = resolverFor({ [domainOf(ALIAS)]: { mx: GOOGLE_MX, txt: ['v=spf1 include:_spf.google.com ~all', 'v=spf1 -all'] } });

    expect(await checkDnsReadiness(ALIAS, { resolver, probe: probe.port })).toEqual({ ready: false, reason: 'spf_count', count: 2 });
    expect(probe.asked).toHaveLength(0);
  });

  it('SPEC-3/AC-57 domain có 0 bản ghi v=spf1 không đạt (TXT khác không tính)', async () => {
    const probe = probeWith();
    const resolver = resolverFor({ [domainOf(ALIAS)]: { mx: GOOGLE_MX, txt: ['google-site-verification=abc', 'v=spf10 not-spf'] } });

    expect(await checkDnsReadiness(ALIAS, { resolver, probe: probe.port })).toEqual({ ready: false, reason: 'spf_count', count: 0 });
  });

  it('SPEC-3/AC-57 domain có MX chỉ Google, 1 bản ghi SPF và mọi MX nhận alias thì đạt; mỗi MX được hỏi đúng địa chỉ alias', async () => {
    const probe = probeWith();
    const resolver = resolverFor({ [domainOf(ALIAS)]: { mx: GOOGLE_MX, txt: ['V=SPF1 include:_spf.google.com ~all'] } });

    expect(await checkDnsReadiness(ALIAS, { resolver, probe: probe.port })).toEqual({ ready: true });
    expect(probe.asked).toEqual(GOOGLE_MX.map((mx) => ({ mx, address: ALIAS })));
  });

  it('SPEC-3/AC-57 một MX không nhận alias thì không đạt và nêu MX đó', async () => {
    const probe = probeWith((mx) => mx !== 'alt1.aspmx.l.google.com');
    const resolver = resolverFor({ [domainOf(ALIAS)]: { mx: GOOGLE_MX, txt: ['v=spf1 include:_spf.google.com ~all'] } });

    expect(await checkDnsReadiness(ALIAS, { resolver, probe: probe.port })).toEqual({ ready: false, reason: 'mx_rejects_alias', mx: 'alt1.aspmx.l.google.com' });
  });

  it('SPEC-3/R-28 một MX không phải của Google thì không đạt, và không thăm dò MX nào', async () => {
    const probe = probeWith();
    const resolver = resolverFor({ [domainOf(ALIAS)]: { mx: [...GOOGLE_MX, 'mail.other-host.test'], txt: ['v=spf1 include:_spf.google.com ~all'] } });

    expect(await checkDnsReadiness(ALIAS, { resolver, probe: probe.port })).toEqual({ ready: false, reason: 'mx_not_google', mx: 'mail.other-host.test' });
    expect(probe.asked).toHaveLength(0);
  });

  it('SPEC-3/R-28 MX của Google nhận diện không phân biệt hoa thường và dấu chấm cuối; host giả tên google.com.evil không tính', async () => {
    const resolver = (mx: string[]) => resolverFor({ [domainOf(ALIAS)]: { mx, txt: ['v=spf1 -all'] } });
    expect(await checkDnsReadiness(ALIAS, { resolver: resolver(['ASPMX.L.GOOGLE.COM.', 'aspmx2.googlemail.com']), probe: probeWith().port })).toEqual({ ready: true });
    expect(await checkDnsReadiness(ALIAS, { resolver: resolver(['aspmx.l.google.com.evil.test']), probe: probeWith().port })).toMatchObject({ ready: false, reason: 'mx_not_google' });
    expect(await checkDnsReadiness(ALIAS, { resolver: resolver(['notgoogle.com']), probe: probeWith().port })).toMatchObject({ ready: false, reason: 'mx_not_google' });
  });

  it('SPEC-3/R-28 domain không có bản ghi MX nào không đạt (không coi "mọi MX" là đúng khi rỗng)', async () => {
    const resolver = resolverFor({ [domainOf(ALIAS)]: { mx: [], txt: ['v=spf1 -all'] } });

    expect(await checkDnsReadiness(ALIAS, { resolver, probe: probeWith().port })).toEqual({ ready: false, reason: 'no_mx' });
  });
});
