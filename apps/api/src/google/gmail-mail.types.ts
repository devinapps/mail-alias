import type { GoogleFlow } from './google-flow';

// PLAN-4/TK-02, DSN-1/CMP-05: kiểu của client Gmail cho mail. Chỉ khai báo trường mà mail dùng; Gmail có thể trả thêm trường khác.

// Hộp thư được mạo danh cùng luồng của lời gọi (cổng mạo danh xét theo cặp này ở MỖI lời gọi, DSN-1/RZ-36).
export interface GmailMailboxRef {
  flow: GoogleFlow;
  mailbox: string;
}

export interface GmailMailClientOptions {
  // Ghi đè được chỉ để test với máy chủ Gmail giả cục bộ.
  baseUrl?: string;
  // Hạn tổng cho mỗi lời gọi HTTP (ms).
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export interface GmailHeader {
  name: string;
  value: string;
}

export interface GmailPayload {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: { size?: number; data?: string; attachmentId?: string };
  parts?: GmailPayload[];
}

export interface GmailMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  historyId?: string;
  // Mili giây dạng chuỗi, thời điểm hub nhận (không phải header Date).
  internalDate?: string;
  sizeEstimate?: number;
  payload?: GmailPayload;
}

export interface GmailMessageRef {
  id: string;
  threadId: string;
}

export interface GmailListOptions {
  labelIds?: string[];
  q?: string;
  maxResults?: number;
  pageToken?: string;
  includeSpamTrash?: boolean;
}

export interface GmailListPage {
  messages: GmailMessageRef[];
  nextPageToken?: string;
  resultSizeEstimate?: number;
}

// Một phần tử của lệnh batch: thư, hoặc lỗi có kiểu của riêng thư đó (các thư khác không bị ảnh hưởng).
export type GmailBatchItem<E = Error> = { id: string; message: GmailMessage } | { id: string; error: E };

export type GmailHistoryType = 'messageAdded' | 'messageDeleted' | 'labelAdded' | 'labelRemoved';

export interface GmailHistoryOptions {
  startHistoryId: string;
  historyTypes?: GmailHistoryType[];
  labelId?: string;
  maxResults?: number;
  pageToken?: string;
}

export interface GmailHistoryMessageChange {
  message: GmailMessage;
}

export interface GmailHistoryLabelChange extends GmailHistoryMessageChange {
  labelIds: string[];
}

export interface GmailHistoryRecord {
  id: string;
  messages?: GmailMessageRef[];
  messagesAdded?: GmailHistoryMessageChange[];
  messagesDeleted?: GmailHistoryMessageChange[];
  labelsAdded?: GmailHistoryLabelChange[];
  labelsRemoved?: GmailHistoryLabelChange[];
}

export interface GmailHistoryPage {
  history?: GmailHistoryRecord[];
  nextPageToken?: string;
  historyId: string;
}

export interface GmailModifyOptions {
  addLabelIds?: string[];
  removeLabelIds?: string[];
}

export interface GmailSendOptions {
  threadId?: string;
}

export interface GmailImportOptions {
  labelIds?: string[];
  threadId?: string;
  internalDateSource?: 'receivedTime' | 'dateHeader';
  neverMarkSpam?: boolean;
}

export interface GmailSendAs {
  sendAsEmail: string;
  displayName?: string;
  replyToAddress?: string;
  isPrimary?: boolean;
  isDefault?: boolean;
  verificationStatus?: string;
}
