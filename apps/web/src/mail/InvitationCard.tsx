import { useState } from 'react';
import { useNavigate } from 'react-router';
import { apiFetch } from '../api/client';
import { Button } from '../ui/Button';
import { liveStrings, useStrings } from '../i18n';
import type { LinkAttachment } from './AttachmentCard';

export interface Invitation {
  title: string | null;
  start: string | null;
  messageId: string;
  // SPEC-5/R-20: tệp Google của sự kiện đã có trên lịch alias (API đã lọc host).
  attachments: LinkAttachment[];
}

export const invitationStrings = liveStrings((s) => s.invitation);

// DSN-2/API-11: trường invitation của chi tiết hội thoại hay nội dung thư; sai hình dạng thì coi như không có.
export function invitationOf(raw: unknown): Invitation | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const value = (raw as { invitation?: unknown }).invitation;
  if (typeof value !== 'object' || value === null) return undefined;
  const { title, start, messageId, attachments } = value as Record<string, unknown>;
  if (typeof messageId !== 'string') return undefined;
  const files = Array.isArray(attachments)
    ? attachments.filter((file): file is LinkAttachment => typeof file?.title === 'string' && typeof file?.url === 'string').map((file) => ({ title: file.title, mimeType: typeof file.mimeType === 'string' ? file.mimeType : null, url: file.url }))
    : [];
  return { title: typeof title === 'string' ? title : null, start: typeof start === 'string' ? start : null, messageId, attachments: files };
}

const partsOf = (iso: string, timeZone: string) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  );
  return parts as Record<'year' | 'month' | 'day' | 'hour' | 'minute', string>;
};

interface InvitationCardProps {
  invitation: Invitation;
  timeZone: string;
}

// SPEC-8/R-25: thẻ lời mời trong thư chỉ dẫn tới lịch, không có nút Yes/Maybe/No; bấm link thì API-10 đồng bộ trước rồi trả sự kiện hay ngày.
export function InvitationCard({ invitation, timeZone }: InvitationCardProps) {
  const invitationStrings = useStrings().invitation;
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const when = invitation.start === null ? null : partsOf(invitation.start, timeZone);

  const open = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const response = await apiFetch(`/api/calendar/invitation-target?${new URLSearchParams({ messageId: invitation.messageId })}`);
      const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (!response.ok) {
        const details = body?.details as { message?: unknown } | undefined;
        setError(body?.code === 'CALENDAR_SYNC_DENIED' && typeof details?.message === 'string' ? details.message : invitationStrings.failed);
        setBusy(false);
        return;
      }
      const query = new URLSearchParams();
      if (typeof body?.eventId === 'string') {
        if (when !== null) query.set('date', `${when.year}-${when.month}-${when.day}`);
        query.set('event', body.eventId);
      } else if (typeof body?.date === 'string') {
        // SPEC-8/R-25: vẫn không thấy thì mở lịch đúng ngày đó kèm câu "Lời mời chưa có trên lịch".
        query.set('date', body.date);
        query.set('notice', 'missing');
      } else throw new Error('invitation-target sai hình dạng');
      navigate(`/calendar?${query}`);
    } catch {
      setError(invitationStrings.failed);
      setBusy(false);
    }
  };

  return (
    <section className="invitation-card" aria-label={invitationStrings.heading}>
      <h3>{invitationStrings.heading}</h3>
      {invitation.title !== null && <p>{invitation.title}</p>}
      {when !== null && <p>{`${when.hour}:${when.minute}, ${when.day}/${when.month}/${when.year}`}</p>}
      <Button variant="primary" disabled={busy} onClick={() => void open()}>
        {invitationStrings.open}
      </Button>
      {busy && <p role="status">{invitationStrings.syncing}</p>}
      {error !== undefined && <p role="alert">{error}</p>}
    </section>
  );
}
