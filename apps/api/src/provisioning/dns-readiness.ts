// SPEC-3/R-28, DSN-1/RZ-72: điều kiện DNS trước khi alias ready (SPEC-2/R-07). Việc nối vào đường giao alias thuộc PLAN khác (Notes của PLAN-4).
// Hai cổng tiêm vào: resolver DNS và thăm dò "MX này có nhận người nhận X không" (cách thăm dò chưa nêu trong DSN-1, xem Notes của PLAN-4).
export interface DnsResolverPort {
  resolveMx(domain: string): Promise<string[]>;
  // Mỗi bản ghi TXT là một chuỗi đã ghép các đoạn.
  resolveTxt(domain: string): Promise<string[]>;
}

export interface MxProbePort {
  acceptsRecipient(mx: string, address: string): Promise<boolean>;
}

export type DnsReadiness =
  | { ready: true }
  | { ready: false; reason: 'no_mx' }
  | { ready: false; reason: 'mx_not_google'; mx: string }
  | { ready: false; reason: 'spf_count'; count: number }
  | { ready: false; reason: 'mx_rejects_alias'; mx: string };

// "MX của Google": host thuộc google.com hoặc googlemail.com (aspmx.l.google.com, aspmx2.googlemail.com...).
const GOOGLE_MX_SUFFIXES = ['.google.com', '.googlemail.com'];

const normalizeHost = (host: string): string => host.trim().toLowerCase().replace(/\.$/, '');
const isGoogleMx = (host: string): boolean => GOOGLE_MX_SUFFIXES.some((suffix) => normalizeHost(host).endsWith(suffix));
const isSpf = (record: string): boolean => /^v=spf1(\s|$)/i.test(record.trim());

// Thứ tự: MX → SPF → thăm dò từng MX, dừng ở điều kiện đầu tiên không đạt để không thăm dò khi đã biết chưa giao được. Domain không có MX nào
// không đạt: "mọi MX là của Google" không được đúng chỉ vì danh sách rỗng.
export async function checkDnsReadiness(address: string, ports: { resolver: DnsResolverPort; probe: MxProbePort }): Promise<DnsReadiness> {
  const domain = address.slice(address.lastIndexOf('@') + 1).trim().toLowerCase();
  const mxHosts = await ports.resolver.resolveMx(domain);
  if (mxHosts.length === 0) return { ready: false, reason: 'no_mx' };
  const foreign = mxHosts.find((mx) => !isGoogleMx(mx));
  if (foreign !== undefined) return { ready: false, reason: 'mx_not_google', mx: foreign };

  const spfCount = (await ports.resolver.resolveTxt(domain)).filter(isSpf).length;
  if (spfCount !== 1) return { ready: false, reason: 'spf_count', count: spfCount };

  for (const mx of mxHosts) {
    if (!(await ports.probe.acceptsRecipient(mx, address))) return { ready: false, reason: 'mx_rejects_alias', mx };
  }
  return { ready: true };
}
