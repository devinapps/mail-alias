import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { SafeLink } from '../security/SafeLink';
import { SafeText } from '../security/SafeText';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/ErrorBanner';
import { CancelDialog, PartialResult, RsvpButtons, actionErrorText } from './EventActions';
import { EventForm } from './EventForm';
import { addMeet as putMeet, type MeetInfo } from './api';
import { RemoveMeetDialog, SendUpdatePrompt } from './MeetActions';
import { dialDigits, meetLink } from './meet-link';
import { liveStrings, useStrings } from '../i18n';
import { type LinkAttachment, LinkAttachmentCard } from '../mail/AttachmentCard';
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
      {href !== null && <SafeLink href={href}>{eventDetailStrings.join}</SafeLink>}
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

  return (
    <aside className="cal-detail" aria-label={event?.title}>
      <Button onClick={onClose}>{eventDetailStrings.close}</Button>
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
          <h3>
            <SafeText value={event.title} />
          </h3>
          <p>{formatRange(event, timeZone)}</p>
          {/* SPEC-8/R-03: chỉ người tổ chức thấy nút sửa và hủy. */}
          {event.isOrganizer && mode !== 'cancel-partial' && (
            <div className="cal-form-actions">
              <Button onClick={() => setMode('edit')}>{eventActionStrings.edit}</Button>
              <Button onClick={() => setMode('cancel')}>{eventActionStrings.cancelEvent}</Button>
            </div>
          )}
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
          {/* SPEC-8/R-12 bảng quyết định: nút trả lời chỉ khi alias là khách và không là người tổ chức. */}
          {event.isGuest && !event.isOrganizer && <RsvpButtons eventId={event.id} initial={event.myResponse} />}
          {event.location !== null && (
            <p>
              {eventDetailStrings.location}: <SafeText value={event.location} />
            </p>
          )}
          {event.description !== null && <p className="cal-description">{event.description}</p>}
          {/* SPEC-8/R-27: tệp người tổ chức gắn; API đã lọc host Google. */}
          {(event.attachments ?? []).length > 0 && (
            <section className="attachments">
              <h3 className="attachments-title">{conversationStrings.attachmentsTitle(event.attachments!.length)}</h3>
              <ul aria-label={conversationStrings.attachments} className="attachments-grid">
                {event.attachments!.map((file) => (
                  <li key={file.url}>
                    <LinkAttachmentCard file={file} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p>
            {eventDetailStrings.organizer}: <SafeText value={event.organizer} />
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
          {event.meet !== null ? (
            <>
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
            </>
          ) : (
            <div className="cal-meet">
              <p>{eventDetailStrings.noMeet}</p>
              {/* SPEC-8/R-21: không tạo cuộc họp cho sự kiện của người khác; nút thêm chỉ cho người tổ chức. */}
              {event.isOrganizer && <Button onClick={() => void addMeet()}>{eventDetailStrings.addMeet}</Button>}
              {meetError !== null && <ErrorBanner message={meetError} />}
              {/* SPEC-8/R-20, F-05 bước 2: gỡ xong nhắc gửi cập nhật cho khách. */}
              {meetDialog === 'removed' && <SendUpdatePrompt onSendUpdate={() => setMode('edit')} />}
            </div>
          )}
        </>
      )}
    </aside>
  );
}
