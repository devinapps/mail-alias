import type { Pool } from 'pg';
import { testAddress } from '../support/accounts';
import type { FakeDrive } from '../support/fake-drive';
import type { FakeGmail } from '../support/fake-gmail';
import type { MailHubFixture } from '../support/mail-fixtures';

// PLAN-5/TK-36, DSN-1/RZ-90, SPEC-4/R-14: sổ đăng ký loại đối tượng DÙNG CHUNG cho mọi SPEC. Mỗi loại khai cách dựng đối tượng của một alias, các thao tác
// đọc, sửa, chia sẻ, xóa và id lạ; `isolation.suite.ts` chạy cùng một bộ khẳng định cho mọi loại. SPEC thêm loại mới (lịch, Drive, tài liệu) chỉ gọi
// `registerObjectKind` với khai báo của mình, không viết lại khẳng định.

export interface Person {
  id: string;
  address: string;
  cookie: string;
}
export interface HttpRequest {
  method: string;
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
}
export type Category = 'read' | 'modify' | 'share' | 'delete';
export const CATEGORIES: readonly Category[] = ['read', 'modify', 'share', 'delete'];

// Phần bộ khẳng định cấp cho khai báo loại: dựng dữ liệu và gọi API như alias thật.
export interface IsolationContext {
  pool: Pool;
  fake: FakeGmail;
  // Hub H1 của alias A và B; hub H2 của alias D.
  hubs: { h1: MailHubFixture; h2: MailHubFixture };
  // Thư nằm ở hộp thư hub (Gmail giả), chỉ mục và trạng thái do `owner` sở hữu; `raw` thay thân thư (ví dụ có đính kèm).
  seedMail(input: { hub: MailHubFixture; id: string; owner: Person; raw?: string }): Promise<{ message: string; thread: string }>;
  call(who: Person, request: HttpRequest): Promise<{ status: number; body: string }>;
  // PLAN-10/TK-19: Drive giả chung của hai hub; tệp gắn thẻ `owner` nằm dưới thư mục gốc của alias (SPEC-9/R-03), trả id Drive.
  drive: FakeDrive;
  seedDriveFile(owner: Person): Promise<string>;
}

export interface ObjectKind {
  name: string;
  // 'alias': đối tượng thuộc một alias, alias khác (cùng hub hay khác hub) phải nhận như id không tồn tại.
  // 'hub': đối tượng cấp hub không alias nào được thấy: mọi alias nhận 404.
  scope: 'alias' | 'hub';
  // Status mà id không tồn tại trả (mặc định 404); loại trả mã khác cho mọi id (ví dụ xóa bản soạn 204) khai ở đây, và vẫn không được lệch giữa id của người khác và id lạ.
  missingStatus?: number;
  // scope 'alias': dựng đối tượng của `owner` thuộc `hub` và trả id dùng trong đường dẫn.
  create?(context: IsolationContext, owner: Person, hub: MailHubFixture): Promise<string>;
  missingId?: string;
  malformedId?: string;
  // `control`: chính chủ gọi phải thành công (<400) và không đổi trạng thái; chứng minh đường dẫn của thao tác là thật, không phải 404 vì sai route.
  operations: Array<{ name: string; category: Category; control?: boolean; request(id: string): HttpRequest }>;
  // Nhóm thao tác loại này không có route; lý do bắt buộc để thiếu không phải là bỏ sót.
  notApplicable?: Partial<Record<Category, string>>;
  // Trạng thái của loại này (đọc DB): so trước và sau khi alias không sở hữu gọi.
  snapshot?(pool: Pool, drive: FakeDrive): Promise<unknown>;
}

const attachmentMail = (hubAddress: string, id: string): string =>
  [
    `From: ${testAddress('nguoi-gui')}`,
    `To: ${hubAddress}`,
    'Subject: Co dinh kem',
    `Message-ID: <${id}@example.invalid>`,
    'Content-Type: multipart/mixed; boundary="OUTER"',
    '',
    '--OUTER',
    'Content-Type: text/plain; charset=UTF-8',
    '',
    'Noi dung van ban',
    '--OUTER',
    'Content-Type: application/pdf; name="b.pdf"',
    'Content-Disposition: attachment; filename="b.pdf"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from('PDF-CUA-CHU').toString('base64'),
    '--OUTER--',
    '',
  ].join('\r\n');

let counter = 0;
const nextId = (label: string): string => `${label}-${(counter += 1)}`;
const ZERO_UUID = '00000000-0000-4000-8000-000000000000';

const mailState = async (pool: Pool): Promise<unknown> => ({
  state: (await pool.query('SELECT * FROM alias_message_state ORDER BY alias_id, gmail_message_id')).rows,
  index: (await pool.query('SELECT * FROM message_index ORDER BY id')).rows,
  ledger: (await pool.query('SELECT * FROM mail_send_ledger ORDER BY alias_id, draft_id')).rows,
});
const stagedState = async (pool: Pool): Promise<unknown> => (await pool.query('SELECT * FROM staged_file ORDER BY id')).rows;

// PLAN-10/TK-19: trạng thái Drive là sao đánh dấu trong DB và mọi tệp trong Drive giả đã dựng cho sổ.
const seededDrive: string[] = [];
const driveState = async (pool: Pool, drive: FakeDrive): Promise<unknown> => ({
  star: (await pool.query('SELECT * FROM drive_star ORDER BY account_id, file_id')).rows,
  files: seededDrive.map((id) => drive.file(id) ?? null),
});
const seedDrive = async (context: IsolationContext, owner: Person): Promise<string> => {
  const id = await context.seedDriveFile(owner);
  seededDrive.push(id);
  return id;
};

const createUpload = async (context: IsolationContext, owner: Person, draftId: string): Promise<string> => {
  const created = await context.call(owner, { method: 'POST', path: '/api/mail/uploads', body: { draftId, name: 'tep.txt', size: 4 } });
  if (created.status !== 201) throw new Error(`Tạo tệp tạm lỗi ${created.status}: ${created.body}`);
  return (JSON.parse(created.body) as { uploadId: string }).uploadId;
};

export const OBJECT_KINDS: ObjectKind[] = [
  {
    // SPEC-3: thư (theo id thư).
    name: 'thư',
    scope: 'alias',
    create: async (context, owner, hub) => (await context.seedMail({ hub, id: nextId('msg'), owner, raw: attachmentMail(hub.address, 'x') })).message,
    missingId: '999999',
    malformedId: '@@',
    operations: [
      { name: 'đọc nội dung', category: 'read', control: true, request: (id) => ({ method: 'GET', path: `/api/mail/messages/${id}/body` }) },
      { name: 'mở màn soạn trả lời', category: 'read', control: true, request: (id) => ({ method: 'GET', path: `/api/mail/messages/${id}/compose?mode=forward` }) },
      { name: 'cấp link tải đính kèm', category: 'share', control: true, request: (id) => ({ method: 'POST', path: `/api/mail/messages/${id}/attachments/1/link` }) },
    ],
    notApplicable: { modify: 'sửa và xóa thư đi qua hội thoại', delete: 'sửa và xóa thư đi qua hội thoại' },
    snapshot: mailState,
  },
  {
    // SPEC-3: hội thoại (theo id hội thoại).
    name: 'hội thoại',
    scope: 'alias',
    create: async (context, owner, hub) => (await context.seedMail({ hub, id: nextId('thr'), owner })).thread,
    missingId: '999999',
    malformedId: '!!!',
    operations: [
      { name: 'mở', category: 'read', control: true, request: (id) => ({ method: 'GET', path: `/api/mail/threads/${id}?view=inbox` }) },
      { name: 'đánh dấu đã đọc', category: 'modify', request: (id) => ({ method: 'POST', path: `/api/mail/threads/${id}/read` }) },
      { name: 'đánh dấu chưa đọc', category: 'modify', request: (id) => ({ method: 'POST', path: `/api/mail/threads/${id}/unread` }) },
      { name: 'chuyển về Inbox', category: 'modify', request: (id) => ({ method: 'POST', path: `/api/mail/threads/${id}/move-to-inbox` }) },
      { name: 'Not spam', category: 'modify', request: (id) => ({ method: 'POST', path: `/api/mail/threads/${id}/not-spam` }) },
      { name: 'xóa vào thùng rác', category: 'delete', request: (id) => ({ method: 'POST', path: `/api/mail/threads/${id}/trash`, body: { view: 'inbox' } }) },
      { name: 'khôi phục', category: 'delete', request: (id) => ({ method: 'POST', path: `/api/mail/threads/${id}/restore` }) },
    ],
    notApplicable: { share: 'hội thoại không có thao tác chia sẻ; chia sẻ đính kèm thuộc loại thư' },
    snapshot: mailState,
  },
  {
    // SPEC-3/SPEC-4: tệp đính kèm tải qua link ký (F trong SPEC-4/AC-41).
    name: 'tệp đính kèm (link tải)',
    scope: 'alias',
    create: async (context, owner, hub) => {
      const { message } = await context.seedMail({ hub, id: nextId('att'), owner, raw: attachmentMail(hub.address, 'y') });
      const minted = await context.call(owner, { method: 'POST', path: `/api/mail/messages/${message}/attachments/1/link` });
      if (minted.status !== 200) throw new Error(`Cấp link lỗi ${minted.status}: ${minted.body}`);
      return (JSON.parse(minted.body) as { url: string }).url.replace('/api/files/', '');
    },
    missingId: 'khong-phai-token',
    malformedId: '!!!',
    operations: [{ name: 'tải tệp', category: 'read', control: true, request: (id) => ({ method: 'GET', path: `/api/files/${id}` }) }],
    notApplicable: { modify: 'tệp không có route sửa', share: 'tệp không có route chia sẻ', delete: 'tệp không có route xóa' },
    snapshot: mailState,
  },
  {
    // SPEC-3: tệp tạm (tải lên khi soạn thư).
    name: 'tệp tạm',
    scope: 'alias',
    create: (context, owner) => createUpload(context, owner, nextId('draft')),
    missingId: ZERO_UUID,
    malformedId: '!!!',
    operations: [
      { name: 'hỏi offset', category: 'read', control: true, request: (id) => ({ method: 'HEAD', path: `/api/mail/uploads/${id}` }) },
      { name: 'ghi tiếp', category: 'modify', request: (id) => ({ method: 'PATCH', path: `/api/mail/uploads/${id}`, body: 'ABCD', headers: { 'content-type': 'application/offset+octet-stream', 'upload-offset': '0' } }) },
      { name: 'xóa', category: 'delete', request: (id) => ({ method: 'DELETE', path: `/api/mail/uploads/${id}` }) },
    ],
    notApplicable: { share: 'tệp tạm không có route chia sẻ' },
    snapshot: stagedState,
  },
  {
    // SPEC-3: bản soạn (theo draftId); xóa bản soạn không lộ sự tồn tại nên 204 cho mọi id.
    name: 'bản soạn',
    scope: 'alias',
    missingStatus: 204,
    create: async (context, owner) => {
      const draftId = nextId('draft');
      await createUpload(context, owner, draftId);
      return draftId;
    },
    missingId: 'draft-khong-co',
    malformedId: '!!!',
    operations: [{ name: 'xóa bản soạn', category: 'delete', request: (id) => ({ method: 'DELETE', path: `/api/mail/drafts/${id}` }) }],
    notApplicable: { read: 'bản soạn chưa có route đọc', modify: 'bản soạn chưa có route sửa', share: 'bản soạn không có route chia sẻ' },
    snapshot: stagedState,
  },
  {
    // SPEC-9: mục Drive của alias (theo id Drive). SPEC-9/AC-08: id của alias khác trả như id không tồn tại.
    name: 'mục Drive',
    scope: 'alias',
    create: (context, owner) => seedDrive(context, owner),
    missingId: 'khong-co-muc-nay',
    malformedId: '!!!',
    operations: [
      { name: 'xem trước', category: 'read', control: true, request: (id) => ({ method: 'GET', path: `/api/drive/items/${id}/preview` }) },
      { name: 'cấp link tải', category: 'share', control: true, request: (id) => ({ method: 'POST', path: '/api/drive/downloads', body: { ids: [id] } }) },
      // PLAN-10/TK-07, DSN-3/API-04, API-05: đổi tên, di chuyển, tạo thư mục con, gắn sao.
      { name: 'đổi tên', category: 'modify', request: (id) => ({ method: 'PATCH', path: `/api/drive/items/${id}`, body: { name: 'ten-moi' } }) },
      { name: 'di chuyển', category: 'modify', request: (id) => ({ method: 'PATCH', path: `/api/drive/items/${id}`, body: { parentId: 'khong-co-thu-muc' } }) },
      // POST /api/drive/folders nhắm id qua parentId trong thân: cha của alias khác trả như id lạ.
      { name: 'tạo thư mục con', category: 'modify', request: (id) => ({ method: 'POST', path: '/api/drive/folders', body: { parentId: id, name: 'con' } }) },
      { name: 'gắn sao', category: 'modify', request: (id) => ({ method: 'PATCH', path: `/api/drive/items/${id}`, body: { starred: true } }) },
      // PLAN-10/TK-09, DSN-3/API-08: mở phiên tải nhắm thư mục qua parentId trong thân: cha của alias khác trả như id lạ, không mở phiên Google.
      { name: 'mở phiên tải lên', category: 'modify', request: (id) => ({ method: 'POST', path: '/api/drive/uploads', body: { parentId: id, name: 'moi.pdf', size: 1 } }) },
      // PLAN-10/TK-11, DSN-3/API-13, SPEC-9/P-04: xem quyền, chia sẻ, gỡ quyền.
      { name: 'xem quyền', category: 'read', control: true, request: (id) => ({ method: 'GET', path: `/api/drive/items/${id}/permissions` }) },
      { name: 'chia sẻ', category: 'share', request: (id) => ({ method: 'POST', path: `/api/drive/items/${id}/permissions`, body: { email: 'khach@example.com', role: 'reader', note: '' } }) },
      { name: 'gỡ quyền', category: 'delete', request: (id) => ({ method: 'DELETE', path: `/api/drive/items/${id}/permissions/khong-co-quyen` }) },
    ],
    snapshot: driveState,
  },
  {
    // PLAN-10/TK-08, DSN-3/API-06, API-07: thao tác Trash theo lô trả 200 với id hỏng nằm trong `failed`;
    // id của alias khác phải nằm trong `failed` y như id không tồn tại (cùng status, cùng khóa thân).
    name: 'mục Drive (lô Trash)',
    scope: 'alias',
    missingStatus: 200,
    create: (context, owner) => seedDrive(context, owner),
    missingId: 'khong-co-muc-nay',
    malformedId: '!!!',
    operations: [
      { name: 'chuyển vào Trash', category: 'modify', request: (id) => ({ method: 'POST', path: '/api/drive/items/trash', body: { ids: [id] } }) },
      { name: 'khôi phục', category: 'modify', request: (id) => ({ method: 'POST', path: '/api/drive/items/restore', body: { ids: [id] } }) },
      { name: 'xóa vĩnh viễn', category: 'delete', request: (id) => ({ method: 'POST', path: '/api/drive/items/delete-forever', body: { ids: [id] } }) },
    ],
    notApplicable: { read: 'đọc ở loại mục Drive', share: 'chia sẻ ở loại mục Drive' },
    snapshot: driveState,
  },
  {
    // PLAN-10/TK-09, DSN-3/API-09: phiên tải lên của alias (drive_upload_session); phiên của alias khác trả như id lạ.
    name: 'phiên tải Drive',
    scope: 'alias',
    create: async (context, owner) => {
      // Cha là thư mục gốc của chủ (cha của tệp vừa gieo).
      const folder = context.drive.file(await seedDrive(context, owner))!.parents[0]!;
      const opened = await context.call(owner, { method: 'POST', path: '/api/drive/uploads', body: { parentId: folder, name: 'tai.pdf', size: 1 } });
      if (opened.status !== 201) throw new Error(`Mở phiên tải lỗi ${opened.status}: ${opened.body}`);
      return (JSON.parse(opened.body) as { sessionId: string }).sessionId;
    },
    missingId: ZERO_UUID,
    malformedId: '!!!',
    operations: [{ name: 'xác nhận tải xong', category: 'modify', request: (id) => ({ method: 'POST', path: `/api/drive/uploads/${id}/complete`, body: {} }) }],
    notApplicable: { read: 'phiên tải không có route đọc', share: 'phiên tải không chia sẻ được', delete: 'phiên tải không có route xóa; job dọn đánh failed sau 24 giờ' },
    snapshot: async (pool, drive) => ({ sessions: (await pool.query('SELECT * FROM drive_upload_session ORDER BY id')).rows, drive: await driveState(pool, drive) }),
  },
  {
    // SPEC-9: link nội dung Drive (token ký do chính chủ cấp).
    name: 'link nội dung Drive',
    scope: 'alias',
    create: async (context, owner) => {
      const id = await seedDrive(context, owner);
      const minted = await context.call(owner, { method: 'POST', path: '/api/drive/downloads', body: { ids: [id] } });
      if (minted.status !== 200) throw new Error(`Cấp link Drive lỗi ${minted.status}: ${minted.body}`);
      return (JSON.parse(minted.body) as { url: string }).url.replace('/api/drive/content/', '');
    },
    missingId: 'khong-phai-token',
    malformedId: '!!!',
    operations: [{ name: 'tải nội dung', category: 'read', control: true, request: (id) => ({ method: 'GET', path: `/api/drive/content/${id}` }) }],
    notApplicable: { modify: 'link không có route sửa', share: 'link không có route chia sẻ', delete: 'link không có route xóa' },
    snapshot: driveState,
  },
  {
    // SPEC-4/AC-42: thư mục gốc Drive của hub là đối tượng cấp hub. Chưa có route Drive (PLAN-5 mục 8): các đường dẫn này là 404 của Nest; khi route xuất hiện,
    // test buộc nó trả 404 cho mọi alias, và quét route trong bộ khẳng định buộc mọi route /api/drive phải có loại đăng ký.
    name: 'thư mục gốc Drive của hub',
    scope: 'hub',
    operations: [
      { name: 'đọc thư mục gốc', category: 'read', request: () => ({ method: 'GET', path: '/api/drive/root' }) },
      { name: 'đọc theo id hub', category: 'read', request: () => ({ method: 'GET', path: '/api/drive/hub/root' }) },
    ],
    notApplicable: { modify: 'cấp hub: không có thao tác của alias', share: 'cấp hub: không có thao tác của alias', delete: 'cấp hub: không có thao tác của alias' },
  },
];

// Loại do SPEC khác đăng ký thêm (lịch, Drive, tài liệu): gọi ở đầu `isolation.test.ts`, trước `defineIsolationSuite`.
export function registerObjectKind(kind: ObjectKind): void {
  if (OBJECT_KINDS.some((existing) => existing.name === kind.name)) throw new Error(`Loại đối tượng đã đăng ký: ${kind.name}`);
  OBJECT_KINDS.push(kind);
}
