import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { apiFetch } from '../api/client';
import { PartialResult, actionErrorText } from '../calendar/EventActions';
import { rsvpEvent, type RsvpResponse } from '../calendar/api';
import { Button } from '../ui/Button';
import { liveStrings, useStrings } from '../i18n';
import { usePreferences } from '../ui/preferences';
import { type LinkAttachment, LinkChip } from './AttachmentCard';

// DSN-2/API-11: sự kiện tương ứng trên lịch alias (null khi chưa đồng bộ hay đọc lịch lỗi).
export interface InvitationEvent {
  id: string;
  isOrganizer: boolean;
  isGuest: boolean;
  myResponse: string | null;
  meet: { code: string; joinUrl: string } | null;
}

export interface Invitation {
  title: string | null;
  start: string | null;
  end: string | null;
  allDay: boolean;
  location: string | null;
  organizer: string | null;
  organizerIsAlias: boolean;
  cancelled: boolean;
  messageId: string;
  event: InvitationEvent | null;
  // SPEC-5/R-20: tệp Google của sự kiện đã có trên lịch alias (API đã lọc host).
  attachments: LinkAttachment[];
}

export const invitationStrings = liveStrings((s) => s.invitation);

const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function eventOf(value: unknown): InvitationEvent | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== 'string') return null;
  const meet = v.meet as Record<string, unknown> | null | undefined;
  return {
    id: v.id,
    isOrganizer: v.isOrganizer === true,
    isGuest: v.isGuest === true,
    myResponse: str(v.myResponse),
    meet: meet && typeof meet.joinUrl === 'string' && typeof meet.code === 'string' ? { code: meet.code, joinUrl: meet.joinUrl } : null,
  };
}

// DSN-2/API-11: trường invitation của chi tiết hội thoại hay nội dung thư; sai hình dạng thì coi như không có.
export function invitationOf(raw: unknown): Invitation | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const value = (raw as { invitation?: unknown }).invitation;
  if (typeof value !== 'object' || value === null) return undefined;
  const v = value as Record<string, unknown>;
  if (typeof v.messageId !== 'string') return undefined;
  const files = Array.isArray(v.attachments)
    ? v.attachments
        .filter((file): file is LinkAttachment => typeof file?.title === 'string' && typeof file?.url === 'string')
        .map((file) => ({ title: file.title, mimeType: str(file.mimeType), url: file.url }))
        // SPEC-5/R-20: tệp trùng cả tên và link chỉ có một chip.
        .filter((file, index, all) => all.findIndex((other) => other.title === file.title && other.url === file.url) === index)
    : [];
  return {
    title: str(v.title),
    start: str(v.start),
    end: str(v.end),
    allDay: v.allDay === true,
    location: str(v.location),
    organizer: str(v.organizer),
    organizerIsAlias: v.organizerIsAlias === true,
    cancelled: v.cancelled === true,
    messageId: v.messageId,
    event: eventOf(v.event),
    attachments: files,
  };
}

const partsOf = (iso: string, timeZone: string, locale: string) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat(locale, { timeZone, weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  );
  return parts as Record<'weekday' | 'year' | 'month' | 'day' | 'hour' | 'minute', string>;
};

// SPEC-8/R-25, R-14: "Thứ Năm 19/11/2026 · 14:30 – 15:30" theo múi giờ công ty; cả ngày thì chỉ ngày.
function whenText(invitation: Invitation, timeZone: string, locale: string): string | null {
  if (invitation.start === null) return null;
  if (invitation.allDay) {
    const [y, m, d] = invitation.start.split('-');
    return `${d}/${m}/${y}`;
  }
  const start = partsOf(invitation.start, timeZone, locale);
  const weekday = start.weekday.charAt(0).toUpperCase() + start.weekday.slice(1);
  const end = invitation.end === null ? null : partsOf(invitation.end, timeZone, locale);
  return `${weekday} ${start.day}/${start.month}/${start.year} · ${start.hour}:${start.minute}${end === null ? '' : ` – ${end.hour}:${end.minute}`}`;
}

// SPEC-8/R-25: thứ tự Yes, No, Maybe (SRC-97#L24).
const ANSWERS: { value: RsvpResponse; label: string }[] = [
  { value: 'accepted', label: 'Yes' },
  { value: 'declined', label: 'No' },
  { value: 'tentative', label: 'Maybe' },
];

interface InvitationCardProps {
  invitation: Invitation;
  timeZone: string;
  // Trả lời đã phải đồng bộ (sự kiện chưa có trên lịch): nơi gọi tải lại để có Meet và chip (SPEC-8/AC-114).
  onSynced?: () => void;
}

// SPEC-8/R-25 (1.0.0), DSN-2/RZ-25: thẻ lời mời hai cột ở đầu thư. Mọi giá trị là text node (R-16).
export function InvitationCard({ invitation, timeZone, onSynced }: InvitationCardProps) {
  const strings = useStrings();
  const invitationStrings = strings.invitation;
  const locale = usePreferences().lang === 'en' ? 'en-US' : 'vi-VN';
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [mine, setMine] = useState<string | null>(invitation.event?.myResponse ?? null);
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [partialId, setPartialId] = useState<string | null>(null);
  const sending = useRef(false);
  const [pending, setPending] = useState(false);
  const event = invitation.event;
  const canAnswer = !invitation.cancelled && (event === null ? !invitation.organizerIsAlias : event.isGuest && !event.isOrganizer);
  const when = whenText(invitation, timeZone, locale);

  const target = async (): Promise<Record<string, unknown> | null> => {
    const response = await apiFetch(`/api/calendar/invitation-target?${new URLSearchParams({ messageId: invitation.messageId })}`);
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) {
      const details = body?.details as { message?: unknown } | undefined;
      throw new Error(body?.code === 'CALENDAR_SYNC_DENIED' && typeof details?.message === 'string' ? details.message : invitationStrings.failed);
    }
    return body;
  };

  const open = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const body = await target();
      const query = new URLSearchParams();
      if (typeof body?.eventId === 'string') {
        if (invitation.start !== null && !invitation.allDay) {
          const p = partsOf(invitation.start, timeZone, 'en-GB');
          query.set('date', `${p.year}-${p.month}-${p.day}`);
        } else if (invitation.start !== null) query.set('date', invitation.start);
        query.set('event', body.eventId);
      } else if (typeof body?.date === 'string') {
        // SPEC-8/R-25: vẫn không thấy thì mở lịch đúng ngày đó kèm câu "Lời mời chưa có trên lịch".
        query.set('date', body.date);
        query.set('notice', 'missing');
      } else throw new Error(invitationStrings.failed);
      navigate(`/calendar?${query}`);
    } catch (failure) {
      setError(failure instanceof Error && failure.message !== '' ? failure.message : invitationStrings.failed);
      setBusy(false);
    }
  };

  // SPEC-8/R-25: khóa trong lúc gửi; bấm câu đang chọn không gửi; chưa có sự kiện thì đồng bộ trước (API-10) rồi API-06.
  const answer = async (value: RsvpResponse) => {
    if (sending.current || mine === value) return;
    sending.current = true;
    setPending(true);
    setAnswerError(null);
    try {
      let id = event?.id;
      let synced = false;
      if (id === undefined) {
        const body = await target();
        if (typeof body?.eventId !== 'string') throw new Error();
        id = body.eventId;
        synced = true;
      }
      const result = await rsvpEvent(id, value);
      setMine(result.myResponse);
      setPartialId(result.outcome === 'partial' ? id : null);
      if (synced) onSynced?.();
    } catch (failure) {
      setAnswerError(actionErrorText(failure));
    } finally {
      sending.current = false;
      setPending(false);
    }
  };

  return (
    <section className="invitation-card" aria-label={invitationStrings.heading}>
      <div className="invitation-main" data-testid="invitation-main">
        {invitation.cancelled && <p className="invitation-cancelled">{invitationStrings.cancelled}</p>}
        {when !== null && <p className="invitation-when">{when}</p>}
        {invitation.title !== null && <h3 className="invitation-title">{invitation.title}</h3>}
        {invitation.location !== null && (
          <p className="invitation-meta">
            {invitationStrings.location}: {invitation.location}
          </p>
        )}
        {invitation.organizer !== null && (
          <p className="invitation-meta">
            {invitationStrings.organizer}: {invitation.organizer}
          </p>
        )}
        {canAnswer && (
          <div className="invitation-answers" role="group" aria-label={strings.eventActions.rsvp}>
            {ANSWERS.map(({ value, label }) => (
              <Button key={value} aria-pressed={mine === value} disabled={pending} onClick={() => void answer(value)}>
                {label}
              </Button>
            ))}
          </div>
        )}
        {answerError !== null && (
          <p role="alert" className="invitation-error">
            {answerError}
          </p>
        )}
        {partialId !== null && <PartialResult eventId={partialId} onResent={() => setPartialId(null)} />}
      </div>
      <div className="invitation-side" data-testid="invitation-side">
        {!invitation.cancelled && event?.meet && (
          <>
            <a className="ui-button invitation-meet" data-variant="primary" href={event.meet.joinUrl} target="_blank" rel="noopener noreferrer">
              {invitationStrings.joinMeet}
            </a>
            <p className="invitation-code">{event.meet.code}</p>
          </>
        )}
        {!invitation.cancelled && invitation.attachments.length > 0 && (
          <>
            <p className="invitation-files-title">{invitationStrings.files}</p>
            <ul className="invitation-files" aria-label={invitationStrings.files}>
              {invitation.attachments.map((file) => (
                <li key={`${file.title}|${file.url}`}>
                  <LinkChip file={file} />
                </li>
              ))}
            </ul>
          </>
        )}
        <Button variant="secondary" disabled={busy} onClick={() => void open()}>
          {invitationStrings.open}
        </Button>
        {busy && <p role="status">{invitationStrings.syncing}</p>}
        {error !== undefined && <p role="alert">{error}</p>}
      </div>
    </section>
  );
}
