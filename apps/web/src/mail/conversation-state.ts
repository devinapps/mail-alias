import { mailFetch } from './api';
import type { ContentType } from './MessageBody';
import type { MailView } from './view-route';

// Trạng thái, kiểu dữ liệu và lời gọi API của màn hình hội thoại (DSN-1/API-61..64, SPEC-3/R-09, R-16).
// Chuỗi giao diện và các lời gọi API nằm ở đây vì apps/web/src/i18n/vi.ts và api.ts nằm ngoài Files của TK-19;
// "This message is not available.", "Try again", "Sent" và "Mark unread" là nguyên văn SPEC-3 chỉ định.
export const conversationStrings = {
  loading: 'Đang tải…',
  // SPEC-3/R-04, R-09: cùng một câu cho thư không thuộc alias, không tồn tại hay id sai định dạng.
  notAvailable: 'This message is not available.',
  // SPEC-3/R-09: lỗi Google tạm thời không được hiện thành hội thoại rỗng.
  loadError: 'Chưa tải được hội thoại. Google đang tạm thời gặp lỗi.',
  bodyError: 'Chưa tải được nội dung thư này.',
  tryAgain: 'Try again',
  sent: 'Sent',
  markUnread: 'Mark unread',
  markUnreadError: 'Chưa đánh dấu chưa đọc được. Hãy thử lại.',
  noSubject: '(Không có tiêu đề)',
  from: 'Từ:',
  to: 'Tới:',
  cc: 'Cc:',
  date: 'Ngày:',
  attachments: 'Đính kèm',
  // SPEC-5/R-14 (0.6.0), ASM-03.
  attachmentsTitle: (count: number) => `Đính kèm (${count})`,
  download: 'Tải về',
  downloadError: 'Không tải được tệp. Hãy thử lại.',
} as const;

export interface AttachmentData {
  id: string;
  name: string;
  size: number;
  mimeType: string;
}

export interface MessageData {
  id: string;
  sent: boolean;
  expanded: boolean;
  internalDate: number;
  sender: { name: string; address: string };
  snippet: string;
  to?: string[];
  cc?: string[];
  date?: string;
  subject?: string;
  content?: string;
  // SPEC-3/R-21, R-22: 'html' là HTML đã làm sạch ở server; thiếu hay giá trị lạ coi là 'text' (an toàn hơn).
  contentType?: ContentType;
  attachments?: AttachmentData[];
}

export interface ThreadDetailData {
  threadId: string;
  messages: MessageData[];
}

export interface MessageBodyData {
  id: string;
  content: string;
  contentType?: ContentType;
  attachments: AttachmentData[];
}

const toContentType = (value: unknown): ContentType => (value === 'html' ? 'html' : 'text');

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string');

function isAttachment(value: unknown): value is AttachmentData {
  return isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string' && typeof value.size === 'number' && typeof value.mimeType === 'string';
}
const isAttachments = (value: unknown): value is AttachmentData[] => Array.isArray(value) && value.every(isAttachment);

function isMessage(value: unknown): value is MessageData {
  if (!isRecord(value)) return false;
  const base =
    typeof value.id === 'string' &&
    typeof value.sent === 'boolean' &&
    typeof value.expanded === 'boolean' &&
    // Số ngoài phạm vi ngày giờ (ví dụ 1e20) làm toISOString ném lúc dựng thẻ; bị từ chối ở đây để màn hình hiện "Try again".
    typeof value.internalDate === 'number' &&
    Number.isFinite(new Date(value.internalDate).getTime()) &&
    isRecord(value.sender) &&
    typeof value.sender.name === 'string' &&
    typeof value.sender.address === 'string' &&
    typeof value.snippet === 'string' &&
    (value.to === undefined || isStrings(value.to)) &&
    (value.cc === undefined || isStrings(value.cc)) &&
    (value.date === undefined || typeof value.date === 'string') &&
    (value.subject === undefined || typeof value.subject === 'string');
  // Thư mở rộng luôn có nội dung và danh sách đính kèm (DSN-1/API-61).
  return base && (!value.expanded || (typeof value.content === 'string' && isAttachments(value.attachments)));
}

// Phản hồi sai hình dạng (kể cả hội thoại không có thư nào) ném để màn hình hiện "Try again" chứ không hiện hội thoại rỗng.
export function parseThreadDetail(body: unknown): ThreadDetailData {
  if (!isRecord(body) || typeof body.threadId !== 'string' || !Array.isArray(body.messages) || body.messages.length === 0 || !body.messages.every(isMessage)) {
    throw new Error('Phản hồi hội thoại sai hình dạng');
  }
  return { threadId: body.threadId, messages: body.messages };
}

export function parseMessageBody(body: unknown): MessageBodyData {
  if (!isRecord(body) || typeof body.id !== 'string' || typeof body.content !== 'string' || !isAttachments(body.attachments)) {
    throw new Error('Phản hồi nội dung thư sai hình dạng');
  }
  // Thiếu contentType thì giữ thiếu (conversation-state.test.ts của TK-19 so sánh nguyên đối tượng); reducer coi thiếu là 'text'.
  return { id: body.id, content: body.content, ...(body.contentType !== undefined && { contentType: toContentType(body.contentType) }), attachments: body.attachments };
}

// Địa chỉ hội thoại: /mail/thread/:threadId, thêm ?focus=<id thư> để mở rộng chính thư đó (SPEC-3/R-09) và view=<view> của danh sách đã mở nó (tải lại trang giữ đúng view). Id đi qua URL ở dạng mã hóa.
export function conversationPath(threadId: string, focus?: string, view?: MailView): string {
  const query = new URLSearchParams();
  if (view !== undefined) query.set('view', view);
  if (focus !== undefined) query.set('focus', focus);
  const text = query.toString();
  return `/mail/thread/${encodeURIComponent(threadId)}${text === '' ? '' : `?${text}`}`;
}

// SPEC-3/R-20: kích thước đính kèm, một chữ số thập phân bỏ ".0", dấu phẩy thập phân của tiếng Việt.
export function formatSize(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const text = unit === 0 ? String(value) : String(Math.round(value * 10) / 10).replace('.', ',');
  return `${text} ${units[unit]}`;
}

export type BodyStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface Card {
  id: string;
  sent: boolean;
  open: boolean;
  body: BodyStatus;
  internalDate: number;
  sender: { name: string; address: string };
  snippet: string;
  to?: string[];
  cc?: string[];
  date?: string;
  content?: string;
  contentType: ContentType;
  attachments?: AttachmentData[];
}

export type ConversationState =
  | { status: 'loading' }
  | { status: 'notFound' }
  | { status: 'error' }
  | { status: 'ready'; subject: string; cards: Card[] };

export type ConversationAction =
  | { type: 'retry' }
  | { type: 'loaded'; detail: ThreadDetailData }
  | { type: 'notFound' }
  | { type: 'failed' }
  | { type: 'toggle'; id: string }
  | { type: 'bodyRetry'; id: string }
  | { type: 'bodyLoaded'; body: MessageBodyData }
  | { type: 'bodyFailed'; id: string };

export const initialConversationState: ConversationState = { status: 'loading' };

const toCard = ({ id, sent, expanded, internalDate, sender, snippet, to, cc, date, content, contentType, attachments }: MessageData): Card => ({
  id,
  contentType: toContentType(contentType),
  sent,
  open: expanded,
  body: expanded ? 'ready' : 'idle',
  internalDate,
  sender,
  snippet,
  ...(to !== undefined && { to }),
  ...(cc !== undefined && { cc }),
  ...(date !== undefined && { date }),
  ...(content !== undefined && { content }),
  ...(attachments !== undefined && { attachments }),
});

const mapCard = (state: ConversationState, id: string, change: (card: Card) => Card): ConversationState =>
  state.status === 'ready' ? { ...state, cards: state.cards.map((card) => (card.id === id ? change(card) : card)) } : state;

export function conversationReducer(state: ConversationState, action: ConversationAction): ConversationState {
  switch (action.type) {
    case 'retry':
      return initialConversationState;
    case 'loaded':
      return {
        status: 'ready',
        subject: action.detail.messages.find((message) => message.expanded)?.subject ?? '',
        cards: action.detail.messages.map(toCard),
      };
    case 'notFound':
      return { status: 'notFound' };
    case 'failed':
      return { status: 'error' };
    case 'toggle':
      // SPEC-3/R-09: thư thu gọn mở được khi bấm; chưa có nội dung (hoặc lần trước lỗi) thì bắt đầu tải.
      return mapCard(state, action.id, (card) =>
        card.open ? { ...card, open: false } : { ...card, open: true, body: card.body === 'idle' || card.body === 'error' ? 'loading' : card.body },
      );
    case 'bodyRetry':
      return mapCard(state, action.id, (card) => ({ ...card, body: 'loading' }));
    case 'bodyLoaded':
      return mapCard(state, action.body.id, (card) => ({ ...card, body: 'ready', content: action.body.content, contentType: toContentType(action.body.contentType), attachments: action.body.attachments }));
    case 'bodyFailed':
      return mapCard(state, action.id, (card) => ({ ...card, body: 'error' }));
  }
}

// DSN-1/API-61. `view` bắt buộc (hội thoại chỉ dựng từ thư của view đang mở; thiếu hay sai thì server trả 400). 404 (mọi lý do, SPEC-3/R-04) và 5xx là MailApiError do mailFetch ném; màn hình phân loại theo mã.
export async function fetchThreadDetail(threadId: string, view: MailView, focus?: string): Promise<unknown> {
  const query = new URLSearchParams({ view });
  if (focus !== undefined) query.set('focus', focus);
  return (await mailFetch(`/api/mail/threads/${encodeURIComponent(threadId)}?${query}`)).json();
}

// DSN-1/API-62: nội dung và đính kèm của một thư thu gọn khi bấm mở.
export async function fetchMessageBody(messageId: string): Promise<unknown> {
  return (await mailFetch(`/api/mail/messages/${encodeURIComponent(messageId)}/body`)).json();
}

// DSN-1/API-63, API-64, RZ-60: trạng thái đọc nằm ở server, trả 204.
export async function markThreadRead(threadId: string): Promise<void> {
  await mailFetch(`/api/mail/threads/${encodeURIComponent(threadId)}/read`, { method: 'POST' });
}

export async function markThreadUnread(threadId: string): Promise<void> {
  await mailFetch(`/api/mail/threads/${encodeURIComponent(threadId)}/unread`, { method: 'POST' });
}
