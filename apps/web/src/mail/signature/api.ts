import { mailFetch } from '../api';

// DSN-1/API-100..API-104. Alias luôn lấy từ phiên ở server: không gửi địa chỉ hay id alias (SPEC-3/R-33).
export interface SignatureData {
  // HTML đã lọc ở server; mọi nơi hiện nó lọc lại ở client (SignatureBlock.renderSignatureHtml).
  html: string;
  autoInsert: boolean;
  logo: { sha256: string; type: string } | null;
}

export const logoSrc = (sha256: string): string => `/api/mail/signature/logo/${sha256}`;

export async function fetchSignature(): Promise<SignatureData> {
  const body = (await (await mailFetch('/api/mail/signature')).json()) as Partial<SignatureData> | null;
  if (typeof body?.html !== 'string' || typeof body.autoInsert !== 'boolean') throw new Error('Phản hồi chữ ký sai hình dạng');
  return { html: body.html, autoInsert: body.autoInsert, logo: body.logo ?? null };
}

export interface SavedSignature {
  html: string;
  autoInsert: boolean;
  stripped: boolean;
}

export async function saveSignature(html: string, autoInsert: boolean): Promise<SavedSignature> {
  const response = await mailFetch('/api/mail/signature', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ html, autoInsert }) });
  const body = (await response.json()) as Partial<SavedSignature>;
  return { html: typeof body.html === 'string' ? body.html : html, autoInsert, stripped: body.stripped === true };
}

export async function uploadLogo(file: File): Promise<string> {
  const response = await mailFetch('/api/mail/signature/logo', { method: 'PUT', headers: { 'content-type': file.type }, body: file });
  const body = (await response.json()) as { sha256?: unknown };
  if (typeof body.sha256 !== 'string') throw new Error('Phản hồi logo thiếu sha256');
  return body.sha256;
}
