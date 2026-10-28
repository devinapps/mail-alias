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

const normalize = (address: string) => address.trim().toLowerCase();

// Cấp theo lần: hai lần cấp chồng nhau cho cùng địa chỉ thì gỡ một lần chưa làm mất quyền của lần còn lại.
class Grants {
  private readonly counts = new Map<string, number>();

  add(address: string): () => void {
    const key = normalize(address);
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
    return this.counts.has(normalize(address));
  }
}

// SPEC-2/R-15, SPEC-4/R-06, DSN-1/RZ-36, DSN-1/RZ-82: cổng mạo danh của một môi trường.
// Hub của môi trường và admin directory được mạo danh ở mọi luồng; bốn loại hộp thư còn lại chỉ trong luồng của chúng.
export class ImpersonationGate {
  private readonly directoryAdmin: string;
  private readonly probe: ReadonlySet<string>;
  private readonly linked: ReadonlySet<string>;
  private readonly candidateHubs = new Grants();
  private readonly conversionMailboxes = new Grants();

  constructor(private readonly options: ImpersonationGateOptions) {
    this.directoryAdmin = normalize(options.directoryAdmin);
    this.probe = new Set(options.probeMailboxes.map(normalize));
    this.linked = new Set(options.linkedMailboxes.map(normalize));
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
    if (await this.isAllowed(flow, mailbox)) return;
    this.options.logger.warn({ flow, mailbox }, 'Impersonation request refused');
    throw new ImpersonationDeniedError(flow);
  }

  private async isAllowed(flow: GoogleFlow, mailbox: string): Promise<boolean> {
    const address = normalize(mailbox);
    if (address === this.directoryAdmin) return true;
    for (const hub of await this.options.hubAddresses()) {
      if (normalize(hub) === address) return true;
    }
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
