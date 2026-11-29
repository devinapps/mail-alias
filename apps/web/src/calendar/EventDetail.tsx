import { useEffect, useState, type ReactNode } from 'react';
import { AlignLeft, MapPin, Paperclip, Pencil, Trash2, Users, Video, X } from 'lucide-react';
import { apiFetch } from '../api/client';
import { SafeLink } from '../security/SafeLink';
import { SafeText } from '../security/SafeText';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { ErrorBanner } from '../ui/ErrorBanner';
import { CancelDialog, PartialResult, RsvpButtons, actionErrorText } from './EventActions';
import { EventForm } from './EventForm';
import { addMeet as putMeet, type MeetInfo } from './api';
import { RemoveMeetDialog, SendUpdatePrompt } from './MeetActions';
import { dialDigits, meetLink } from './meet-link';
import { liveStrings, useStrings } from '../i18n';
import { type LinkAttachment, LinkChip } from '../mail/AttachmentCard';
import '../mail/conversation.css';

// Chữ của chi tiết sự kiện; "Không có cuộc họp video" là chữ của SPEC-8/AC-64.
export const eventDetailStrings = liveStrings((s) => s.eventDetail);

type Meet = MeetInfo;

// DSN-2/API-02: hình dạng theo fixtures/calendar-event-detail.response.json.
interface EventDetailData {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  description: string | null;
  organizer: string;
  guests: { address: string; response: string }[];
  isOrganizer: boolean;
  isGuest: boolean;
  myResponse: string | null;
  recurrence: string | null;
  meet: Meet | null;
  attachments?: LinkAttachment[];
}

// SPEC-8/R-21: dấu cuộc họp trên lưới cho sự kiện có Meet.
export function MeetMarker() {
  const eventDetailStrings = useStrings().eventDetail;
  return (
    <span role="img" aria-label={eventDetailStrings.meetMarker} className="cal-meet-marker">
      ▶
    </span>
  );
}

function formatRange(event: EventDetailData, timeZone: string): string {
  if (event.allDay) return event.start === event.end ? event.start : `${event.start} – ${event.end}`;
  const format = new Intl.DateTimeFormat('vi-VN', {
    timeZone,
    dateStyle: 'short',
    timeStyle: 'short',
  });
  return `${format.format(new Date(event.start))} – ${format.format(new Date(event.end))}`;
}

// SPEC-8/R-21, F-05 bước 3: phần Meet của chi tiết sự kiện.
function MeetSection({ meet }: { meet: Meet }) {
  const eventDetailStrings = useStrings().eventDetail;
  const href = meetLink(meet.code);
  const dial = meet.dialIn.map((number) => dialDigits(number, '').number).filter((number) => number !== '');
  const pin = meet.pin === null ? '' : dialDigits('', meet.pin).pin;
  return (
    <div className="cal-meet">
      {/* SPEC-8/R-21: Join mở tab mới rel="noopener noreferrer" (SafeLink); link dựng lại từ mã (SPEC-8/R-17). */}
      {href !== null && (
        <SafeLink href={href} className="ui-button invitation-meet">
          {eventDetailStrings.joinMeet}
        </SafeLink>
      )}
      {meet.source === 'text' && <p>{eventDetailStrings.fromText}</p>}
      <p>
        {eventDetailStrings.meetingCode}: <SafeText value={meet.code} />
      </p>
      {/* Dạng link quay số chưa chốt (PLAN-9 Notes): chỉ hiện chữ số, không có tel:. */}
      {dial.map((number) => (
        <p key={number}>
          {eventDetailStrings.dialIn}: <span>{number}</span>
        </p>
      ))}
      {pin !== '' && (
        <p>
          {eventDetailStrings.pin}: <span>{pin}</span>
        </p>
      )}
      <p>{eventDetailStrings.admitNote}</p>
    </div>
  );
}

interface EventDetailProps {
  id: string;
  timeZone: string;
  onClose: () => void;
  // Sự kiện đã sửa hay hủy: màn hình tải lại lưới; không truyền thì chỉ đóng.
  onChanged?: () => void;
}

// DSN-2/CMP-09: chi tiết sự kiện đọc DSN-2/API-02; mọi giá trị lời mời là text node (SPEC-8/R-16).
export function EventDetail({ id, timeZone, onClose, onChanged = onClose }: EventDetailProps) {
  const eventDetailStrings = useStrings().eventDetail;
  const eventActionStrings = useStrings().eventActions;
  const meetActionStrings = useStrings().meetActions;
  const conversationStrings = useStrings().conversation;
  const [mode, setMode] = useState<'view' | 'edit' | 'cancel' | 'cancel-partial'>('view');
  const [event, setEvent] = useState<EventDetailData | null>(null);
  const [failed, setFailed] = useState(false);
  const [meetError, setMeetError] = useState<string | null>(null);
  const [meetDialog, setMeetDialog] = useState<'none' | 'remove' | 'removed'>('none');
  const [attempt, setAttempt] = useState(0);
  const [mine, setMine] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    apiFetch(`/api/calendar/events/${encodeURIComponent(id)}`)
      .then(async (response) => {
        if (!response.ok) throw new Error(`API-02 ${response.status}`);
        const body = (await response.json()) as Partial<EventDetailData> | null;
        if (typeof body?.title !== 'string' || typeof body.start !== 'string' || typeof body.end !== 'string' || !Array.isArray(body.guests)) throw new Error('Phản hồi chi tiết sai hình dạng');
        return body as EventDetailData;
      })
      .then(
        (data) => alive && setEvent(data),
        () => alive && setFailed(true),
      );
    return () => {
      alive = false;
    };
  }, [id, attempt]);

  // DSN-2/API-08: người tổ chức thêm Meet; server đọc lại và trả link. SPEC-8/R-20: 429 hiện câu chờ, sự kiện giữ nguyên.
  const addMeet = async () => {
    setMeetError(null);
    try {
      const { meet } = await putMeet(id);
      setMeetDialog('none');
      setEvent((current) => current && { ...current, meet });
    } catch (failure) {
      setMeetError(actionErrorText(failure));
    }
  };

  if (event !== null && mode === 'edit')
    return <EventForm start={event.start} timeZone={timeZone} event={event} onClose={() => setMode('view')} onSaved={onChanged} />;

  const going = event !== null && event.isGuest && !event.isOrganizer;
  return (
    <aside className="cal-detail" aria-label={event?.title}>
      <div className="cal-detail-bar">
        {/* SPEC-8/R-03, R-28: chỉ người tổ chức thấy nút sửa và hủy. */}
        {event !== null && event.isOrganizer && mode !== 'cancel-partial' && (
          <>
            <IconButton label={eventActionStrings.edit} icon={<Pencil size={18} aria-hidden="true" />} onClick={() => setMode('edit')} />
            <IconButton label={eventActionStrings.cancelEvent} icon={<Trash2 size={18} aria-hidden="true" />} onClick={() => setMode('cancel')} />
          </>
        )}
        <IconButton label={eventDetailStrings.close} icon={<X size={18} aria-hidden="true" />} onClick={onClose} />
      </div>
      {failed && (
        <ErrorBanner
          message={eventDetailStrings.loadError}
          retryLabel={eventDetailStrings.retry}
          onRetry={() => {
            setFailed(false);
            setAttempt((value) => value + 1);
          }}
        />
      )}
      {event !== null && (
        <>
          <h3 className="cal-detail-title">
            <SafeText value={event.title} />
          </h3>
          <p className="cal-detail-when">{formatRange(event, timeZone)}</p>
          {mode === 'cancel' && (
            <CancelDialog
              eventId={event.id}
              guestCount={event.guests.length}
              address={event.organizer}
              recurring={event.recurrence !== null}
              onClose={() => setMode('view')}
              onCancelled={(partial) => (partial ? setMode('cancel-partial') : onChanged())}
            />
          )}
          {mode === 'cancel-partial' && <PartialResult eventId={event.id} onResent={onChanged} />}
          {/* SPEC-8/R-28: mỗi dòng có biểu tượng; dòng không có dữ liệu thì ẩn. */}
          {event.meet !== null ? (
            <DetailRow name="meet" icon={<Video size={18} />}>
              <MeetSection meet={event.meet} />
              {/* SPEC-8/R-21: chỉ người tổ chức gỡ, và chỉ Meet tạo qua conferenceData. */}
              {event.isOrganizer && event.meet.source === 'conference' && (
                <Button onClick={() => setMeetDialog('remove')}>{meetActionStrings.removeMeet}</Button>
              )}
              {meetDialog === 'remove' && (
                <RemoveMeetDialog
                  eventId={event.id}
                  onClose={() => setMeetDialog('none')}
                  onRemoved={() => {
                    setMeetDialog('removed');
                    setEvent((current) => current && { ...current, meet: null });
                  }}
                />
              )}
            </DetailRow>
          ) : (
            <DetailRow name="meet" icon={<Video size={18} />}>
              <div className="cal-meet">
                <p>{eventDetailStrings.noMeet}</p>
                {/* SPEC-8/R-21: không tạo cuộc họp cho sự kiện của người khác; nút thêm chỉ cho người tổ chức. */}
                {event.isOrganizer && <Button onClick={() => void addMeet()}>{eventDetailStrings.addMeet}</Button>}
                {meetError !== null && <ErrorBanner message={meetError} />}
                {/* SPEC-8/R-20, F-05 bước 2: gỡ xong nhắc gửi cập nhật cho khách. */}
                {meetDialog === 'removed' && <SendUpdatePrompt onSendUpdate={() => setMode('edit')} />}
              </div>
            </DetailRow>
          )}
          {event.location !== null && event.location !== '' && (
            <DetailRow name="location" icon={<MapPin size={18} />}>
              <p>
                <SafeText value={event.location} />
              </p>
            </DetailRow>
          )}
          <DetailRow name="guests" icon={<Users size={18} />}>
            {event.guests.length > 0 && <p className="cal-detail-count">{guestSummary(event.guests, mine, event.myResponse, eventDetailStrings)}</p>}
            <p>
              <SafeText value={event.organizer} /> · {eventDetailStrings.organizer}
            </p>
            {event.guests.length > 0 && (
              <ul aria-label={eventDetailStrings.guests}>
                {event.guests.map((guest) => (
                  <li key={guest.address}>
                    <SafeText value={guest.address} />
                  </li>
                ))}
              </ul>
            )}
          </DetailRow>
          {event.description !== null && event.description !== '' && (
            <DetailRow name="description" icon={<AlignLeft size={18} />}>
              <p className="cal-description">{event.description}</p>
            </DetailRow>
          )}
          {/* SPEC-8/R-27 (2.1.0): tệp dạng chip; API đã lọc host Google. */}
          {(event.attachments ?? []).length > 0 && (
            <DetailRow name="files" icon={<Paperclip size={18} />}>
              <ul aria-label={conversationStrings.attachments} className="cal-detail-files">
                {event.attachments!.map((file) => (
                  <li key={file.url}>
                    <LinkChip file={file} />
                  </li>
                ))}
              </ul>
            </DetailRow>
          )}
          {/* SPEC-8/R-12, R-28: chân "Tham gia?" chỉ khi alias là khách và không là người tổ chức. */}
          {going && (
            <div className="cal-detail-footer">
              <span>{eventDetailStrings.going}</span>
              <RsvpButtons eventId={event.id} initial={event.myResponse} onAnswered={setMine} />
            </div>
          )}
        </>
      )}
    </aside>
  );
}

function DetailRow({ name, icon, children }: { name: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div className="cal-detail-row" data-row={name}>
      <span className="cal-detail-icon" aria-hidden="true">
        {icon}
      </span>
      <div className="cal-detail-content">{children}</div>
    </div>
  );
}

// SPEC-8/R-28 (SRC-101): "N khách · a Yes · b No · c Maybe · d đang chờ", bỏ số 0; câu trả lời mới của alias thay câu cũ.
function guestSummary(
  guests: { response: string }[],
  mine: string | null,
  initial: string | null,
  strings: { guestCount: (n: number) => string; waiting: string },
): string {
  const counts: Record<string, number> = { accepted: 0, declined: 0, tentative: 0, needsAction: 0 };
  for (const guest of guests) counts[guest.response in counts ? guest.response : 'needsAction']! += 1;
  if (mine !== null && initial !== null && mine !== initial) {
    counts[initial in counts ? initial : 'needsAction']! -= 1;
    counts[mine]! += 1;
  }
  const parts = [strings.guestCount(guests.length)];
  for (const [key, label] of [['accepted', 'Yes'], ['declined', 'No'], ['tentative', 'Maybe'], ['needsAction', strings.waiting]] as const) {
    if (counts[key]! > 0) parts.push(`${counts[key]} ${label}`);
  }
  return parts.join(' · ');
}
