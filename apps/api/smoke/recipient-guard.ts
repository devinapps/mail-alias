export class RecipientNotAllowedError extends Error {
  constructor(readonly recipients: string[]) {
    super(`Người nhận ngoài alias test của hub test: ${recipients.join(', ')}`);
    this.name = 'RecipientNotAllowedError';
  }
}

// SPEC-4/R-22, SPEC-4/R-01, DSN-1/RZ-98: smoke test chỉ gửi tới alias test của hub test;
// kiểm mọi người nhận trước khi gửi, ngoài đó thì ném lỗi và không gửi.
export class RecipientGuard {
  private readonly allowed: Set<string>;

  constructor(hubTestAliases: Iterable<string>) {
    this.allowed = new Set([...hubTestAliases].map(normalize));
  }

  check(recipients: string[]): void {
    const rejected = recipients.filter((r) => !this.allowed.has(normalize(r)));
    if (rejected.length > 0) throw new RecipientNotAllowedError(rejected);
  }

  wrap<M extends { to: string[] }, R>(send: (msg: M) => Promise<R>): (msg: M) => Promise<R> {
    return async (msg) => {
      this.check(msg.to);
      return send(msg);
    };
  }
}

function normalize(address: string): string {
  return address.trim().toLowerCase();
}
