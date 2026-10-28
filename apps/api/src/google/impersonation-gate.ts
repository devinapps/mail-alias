import type { Logger } from 'pino';
import { GOOGLE_FLOW, type GoogleFlow } from './google-flow';

export class ImpersonationDeniedError extends Error {
  readonly code = 'impersonation_denied';

  constructor(readonly flow: GoogleFlow) {
    // Không đưa địa chỉ vào thông báo: lỗi có thể đi tiếp tới phản hồi HTTP; địa chỉ nằm ở dòng log.
    super(`Impersonation refused in flow ${flow}`);
    this.name = 'ImpersonationDeniedError';
  }
}

export interface ImpersonationGateOptions {
  logger: Logger;
  // Hub của chính môi trường này (hub.address), đọc lại mỗi lần xin để hub vừa gỡ mất quyền ngay.
  hubAddresses: () => Iterable<string> | Promise<Iterable<string>>;
  // Quản trị viên directory đặt trong cấu hình môi trường.
  directoryAdmin: string;
  // Hộp thư kiểm tra (SPEC-2/R-07) và hộp thư liên kết của các admin (SPEC-2/R-17) đặt trong cấu hình môi trường.
  probeMailboxes: readonly string[];
  linkedMailboxes: readonly string[];
}

const MAX_ADDRESS_LENGTH = 254;
const MAX_LOGGED_LENGTH = 254;
// Chỉ ASCII, không khoảng trắng: người gọi mạo danh đúng chuỗi thô nên cổng chỉ duyệt chuỗi đã ở dạng chuẩn.
const ADDRESS_SHAPE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

// Chỉ hạ A-Z; toLowerCase() của Unicode biến dấu Kelvin (U+212A) thành "k" nên không dùng.
const asciiLower = (value: string) => value.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));

// Dạng chuẩn của một địa chỉ, hoặc undefined khi chuỗi không phải địa chỉ ASCII gọn (có khoảng trắng, ký tự ngoài ASCII, quá dài, rỗng).
// Chữ hoa ASCII được chấp nhận và so khớp theo chữ thường; mọi mục cấu hình cũng được hạ chữ thường bằng cùng hàm này.
function toCanonical(address: string): string | undefined {
  if (address.length > MAX_ADDRESS_LENGTH || !ADDRESS_SHAPE.test(address)) return undefined;
  return asciiLower(address);
}

// Mục cấu hình (người vận hành gõ tay): bỏ khoảng trắng hai đầu; mục trống hay không phải địa chỉ bị bỏ, không bao giờ khớp.
function configEntries(entries: Iterable<string>): string[] {
  const out: string[] = [];
  for (const entry of entries) {
    const canonical = typeof entry === 'string' ? toCanonical(entry.trim()) : undefined;
    if (canonical !== undefined) out.push(canonical);
  }
  return out;
}

// Dòng log chỉ mang ASCII in được: ký tự khác (kể cả khoảng trắng, ký tự điều khiển) thoát thành \uXXXX, cắt ở MAX_LOGGED_LENGTH.
function toLoggable(mailbox: string): string {
  let out = '';
  for (const char of mailbox.slice(0, MAX_LOGGED_LENGTH)) {
    const code = char.codePointAt(0) as number;
    if (code >= 0x21 && code <= 0x7e) out += char;
    else if (code <= 0xffff) out += `\\u${code.toString(16).padStart(4, '0')}`;
    else out += `\\u{${code.toString(16)}}`;
  }
  return out.slice(0, MAX_LOGGED_LENGTH);
}

// Cấp theo lần: hai lần cấp chồng nhau cho cùng địa chỉ thì gỡ một lần chưa làm mất quyền của lần còn lại.
// Khoá chỉ hạ chữ hoa ASCII; địa chỉ không ở dạng chuẩn không bao giờ qua được assertAllowed nên không khớp được.
class Grants {
  private readonly counts = new Map<string, number>();

  add(address: string): () => void {
    const key = asciiLower(address);
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (this.counts.get(key) ?? 1) - 1;
      if (left <= 0) this.counts.delete(key);
      else this.counts.set(key, left);
    };
  }

  has(address: string): boolean {
    return this.counts.has(address);
  }
}

type Verdict = 'allowed' | 'denied' | 'hub_list_unavailable';

// SPEC-2/R-15, SPEC-4/R-06, DSN-1/RZ-36, DSN-1/RZ-82: cổng mạo danh của một môi trường.
//
// QUYẾT ĐỊNH (chưa được owner xác nhận; đây là cách đọc SPEC-2/R-15 và SPEC-4/R-06): hub của môi trường và admin directory
// được mạo danh ở MỌI luồng; bốn loại hộp thư còn lại (kiểm tra, liên kết, hub ứng viên, nhân viên đang chuyển đổi) chỉ
// trong đúng luồng của chúng. TK-28 và PLAN-3 không được giả định khác khi chưa có xác nhận.
//
// Dạng chuẩn: cổng chỉ duyệt địa chỉ ASCII, không khoảng trắng, đúng dạng địa chỉ; chữ hoa ASCII được chấp nhận và so khớp
// theo chữ thường (Google coi phần chữ không phân biệt hoa thường). Mọi thứ khác bị từ chối, không chuẩn hoá hộ người gọi.
export class ImpersonationGate {
  private readonly directoryAdmin: string;
  private readonly probe: ReadonlySet<string>;
  private readonly linked: ReadonlySet<string>;
  private readonly candidateHubs = new Grants();
  private readonly conversionMailboxes = new Grants();

  constructor(private readonly options: ImpersonationGateOptions) {
    const [directoryAdmin] = configEntries([options.directoryAdmin]);
    if (directoryAdmin === undefined) {
      throw new Error('ImpersonationGate: directoryAdmin must be a non-blank address');
    }
    this.directoryAdmin = directoryAdmin;
    this.probe = new Set(configEntries(options.probeMailboxes));
    this.linked = new Set(configEntries(options.linkedMailboxes));
  }

  // SPEC-2/R-13: hub ứng viên của một lần thêm hoặc bật lại hub; gọi hàm trả về khi lần đó kết thúc.
  grantCandidateHub(address: string): () => void {
    return this.candidateHubs.add(address);
  }

  // SPEC-2/R-18: hộp thư nhân viên trong job chuyển đổi; gọi hàm trả về khi job kết thúc.
  grantConversionMailbox(address: string): () => void {
    return this.conversionMailboxes.add(address);
  }

  // Ném ImpersonationDeniedError và ghi log (không mang bí mật) khi mailbox ngoài allowlist của luồng.
  async assertAllowed(flow: GoogleFlow, mailbox: string): Promise<void> {
    const address = toCanonical(mailbox);
    const verdict: Verdict = address === undefined ? 'denied' : await this.decide(flow, address);
    if (verdict === 'allowed') return;
    // Lỗi của nguồn danh sách hub không đưa vào log: có thể mang chuỗi kết nối.
    this.options.logger.warn(
      verdict === 'hub_list_unavailable'
        ? { flow, mailbox: toLoggable(mailbox), reason: verdict }
        : { flow, mailbox: toLoggable(mailbox) },
      'Impersonation request refused',
    );
    throw new ImpersonationDeniedError(flow);
  }

  // Xét admin directory và allowlist riêng của luồng trước; chỉ đọc danh sách hub khi cần, nên nguồn danh sách hub hỏng
  // không làm hỏng các luồng không cần nó.
  private async decide(flow: GoogleFlow, address: string): Promise<Verdict> {
    if (address === this.directoryAdmin || this.flowSetHas(flow, address)) return 'allowed';
    try {
      for (const hub of configEntries(await this.options.hubAddresses())) {
        if (hub === address) return 'allowed';
      }
    } catch {
      return 'hub_list_unavailable';
    }
    return 'denied';
  }

  private flowSetHas(flow: GoogleFlow, address: string): boolean {
    switch (flow) {
      case GOOGLE_FLOW.probe:
        return this.probe.has(address);
      case GOOGLE_FLOW.linked_mailbox:
        return this.linked.has(address);
      case GOOGLE_FLOW.candidate_hub:
        return this.candidateHubs.has(address);
      case GOOGLE_FLOW.conversion:
        return this.conversionMailboxes.has(address);
      default:
        return false;
    }
  }
}
