// PLAN-4/TK-21, SPEC-3/AC-118, DSN-1/DEC-18: bộ sinh dữ liệu cho phép đo SPEC-3/N-01 và SPEC-3/N-02 ở staging.
// Module này chỉ dựng kế hoạch thư (thuần, không I/O) và đẩy từng thư qua `MailboxWriter` do nơi gọi tiêm vào; nó không tự biết địa chỉ nào
// hay Google nào. Chạy thật trên staging (token của hub, tài khoản alias trong DB) là việc của TK-23. Địa chỉ lấy từ cấu hình, không literal.

// SPEC-3/AC-118: hub 30 alias, mỗi alias 200 hội thoại, thư 102 400 byte không kể đính kèm.
export const STAGING_PROFILE = { aliases: 30, conversationsPerAlias: 200, bodyBytes: 102_400 } as const;

export interface StagingMailboxConfig {
  // Người gửi bên ngoài của mọi thư (không phải alias nào, SPEC-3/R-01 không xét From của thư đến).
  senderAddress: string;
  // Địa chỉ các alias thuộc hub; mỗi thư gửi tới đúng một alias ở To.
  aliasAddresses: readonly string[];
}

export interface StagingOptions {
  aliasCount?: number;
  conversationsPerAlias?: number;
  // Số thư mỗi hội thoại; mặc định 1. SPEC-3/AC-118 không nêu, nhiều hơn một dùng để đo ca hội thoại có thư cũ thu gọn (DSN-1/RZ-74).
  messagesPerConversation?: number;
  bodyBytes?: number;
  // Mốc thời gian của thư mới nhất; hội thoại càng sau càng cũ.
  now?: Date;
}

export interface StagingMessage {
  raw: string;
  labelIds: string[];
}

export interface StagingPlan {
  aliasCount: number;
  conversationsPerAlias: number;
  messagesPerConversation: number;
  bodyBytes: number;
  total: number;
  messages(): Generator<StagingMessage>;
}

// Đọc cấu hình từ biến môi trường: PERF_SENDER_ADDRESS và PERF_ALIAS_ADDRESSES (phân tách bằng dấu phẩy).
export function stagingConfigFromEnv(env: Record<string, string | undefined>): StagingMailboxConfig {
  const senderAddress = env.PERF_SENDER_ADDRESS?.trim();
  if (!senderAddress) throw new Error('Thiếu biến môi trường PERF_SENDER_ADDRESS');
  const aliasAddresses = (env.PERF_ALIAS_ADDRESSES ?? '')
    .split(',')
    .map((address) => address.trim())
    .filter((address) => address !== '');
  if (aliasAddresses.length === 0) throw new Error('Thiếu biến môi trường PERF_ALIAS_ADDRESSES');
  return { senderAddress, aliasAddresses };
}

const LINE = 'Noi dung kiem tra hieu nang mail alias, khong phai thu that. ';

// ASCII nên số ký tự bằng số byte; xuống dòng CRLF mỗi 78 ký tự, cắt đúng `bytes` byte.
function bodyOfSize(bytes: number): string {
  const text = LINE.repeat(Math.ceil(bytes / LINE.length)).slice(0, bytes);
  const lines: string[] = [];
  for (let i = 0; i < text.length; i += 78) lines.push(text.slice(i, i + 78));
  return lines.join('\r\n').slice(0, Math.max(0, bytes));
}

export function planStagingMailbox(config: StagingMailboxConfig, options: StagingOptions = {}): StagingPlan {
  const aliasCount = options.aliasCount ?? STAGING_PROFILE.aliases;
  const conversationsPerAlias = options.conversationsPerAlias ?? STAGING_PROFILE.conversationsPerAlias;
  const messagesPerConversation = options.messagesPerConversation ?? 1;
  const bodyBytes = options.bodyBytes ?? STAGING_PROFILE.bodyBytes;
  const now = options.now ?? new Date();
  if (config.aliasAddresses.length < aliasCount) {
    throw new Error(`Cấu hình có ${config.aliasAddresses.length} alias, cần ${aliasCount}`);
  }
  const domain = config.senderAddress.slice(config.senderAddress.lastIndexOf('@') + 1);

  function* messages(): Generator<StagingMessage> {
    const body = bodyOfSize(bodyBytes);
    for (let a = 0; a < aliasCount; a += 1) {
      for (let c = 0; c < conversationsPerAlias; c += 1) {
        let previousId: string | undefined;
        for (let m = 0; m < messagesPerConversation; m += 1) {
          const id = `<perf-${a + 1}-${c + 1}-${m + 1}@${domain}>`;
          // Mỗi thư cách nhau một phút; hội thoại đầu và thư cuối của hội thoại là mới nhất.
          const sentAt = new Date(now.getTime() - (c * messagesPerConversation + (messagesPerConversation - 1 - m)) * 60_000);
          const headers = [
            `From: ${config.senderAddress}`,
            `To: ${config.aliasAddresses[a]}`,
            `Subject: Perf ${a + 1}/${c + 1}`,
            `Date: ${sentAt.toUTCString()}`,
            `Message-ID: ${id}`,
            ...(previousId === undefined ? [] : [`In-Reply-To: ${previousId}`, `References: ${previousId}`]),
            'Content-Type: text/plain; charset=UTF-8',
          ];
          yield { raw: `${headers.join('\r\n')}\r\n\r\n${body}`, labelIds: ['INBOX', 'UNREAD'] };
          previousId = id;
        }
      }
    }
  }

  return {
    aliasCount,
    conversationsPerAlias,
    messagesPerConversation,
    bodyBytes,
    total: aliasCount * conversationsPerAlias * messagesPerConversation,
    messages,
  };
}

// Nơi đích của thư: nơi gọi tiêm vào (Gmail giả trong test, hub staging ở TK-23).
export interface MailboxWriter {
  importMessage(message: StagingMessage): Promise<void>;
}

export async function seedStagingMailbox(writer: MailboxWriter, config: StagingMailboxConfig, options: StagingOptions = {}): Promise<{ imported: number }> {
  let imported = 0;
  for (const message of planStagingMailbox(config, options).messages()) {
    await writer.importMessage(message);
    imported += 1;
  }
  return { imported };
}

// Writer qua Gmail API messages.import; baseUrl bắt buộc, không có mặc định tới Google để không chạy thật nhầm chỗ.
export function gmailImportWriter(input: { baseUrl: string; accessToken: string }): MailboxWriter {
  return {
    async importMessage({ raw, labelIds }) {
      const response = await fetch(`${input.baseUrl}/gmail/v1/users/me/messages/import?internalDateSource=dateHeader`, {
        method: 'POST',
        headers: { authorization: `Bearer ${input.accessToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ raw: Buffer.from(raw, 'utf8').toString('base64url'), labelIds }),
      });
      if (!response.ok) throw new Error(`messages.import trả ${response.status}`);
    },
  };
}
