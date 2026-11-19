import { useRef, useState, type FormEvent } from 'react';
import { apiFetch } from '../api/client';
import { sessionStore } from '../auth/session-store';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/ErrorBanner';
import { shareEventFiles, updateEvent, type Scope } from './api';
import { AttachFileDialog, type PickedFile } from './AttachFileDialog';
import { PartialResult, ScopeChoice, actionErrorText } from './EventActions';
import { liveStrings, useStrings } from '../i18n';

// Chữ của form tạo sự kiện; câu thiếu trường là chữ tạm của PLAN-9/TK-08 (chờ owner), câu end trước start lấy từ fixtures/calendar-create.invalid.response.json.
export const eventFormStrings = liveStrings((s) => s.eventForm);

const pad = (value: number) => String(value).padStart(2, '0');

// "YYYY-MM-DDTHH:mm" cộng một giờ, tính như giờ đồng hồ.
function plusHour(local: string): string {
  const date = new Date(`${local}:00Z`);
  date.setUTCHours(date.getUTCHours() + 1);
  return date.toISOString().slice(0, 16);
}

// SPEC-8/R-14: giờ đồng hồ "YYYY-MM-DDTHH:mm" theo múi giờ công ty thành ISO có độ lệch, vd "+07:00".
function withOffset(local: string, timeZone: string): string {
  const guess = new Date(`${local}:00Z`);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(guess)
      .map((part) => [part.type, part.value]),
  );
  const wall = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
  const minutes = Math.round((wall - guess.getTime()) / 60_000);
  const sign = minutes < 0 ? '-' : '+';
  return `${local}:00${sign}${pad(Math.floor(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}`;
}

// Giờ ISO có độ lệch thành giờ đồng hồ "YYYY-MM-DDTHH:mm" theo múi giờ công ty; ngày cả ngày giữ nguyên.
function toLocal(value: string, timeZone: string): string {
  if (value.length === 10) return value;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(value))
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

type Frequency = '' | 'DAILY' | 'WEEKLY' | 'MONTHLY';

// SPEC-8/R-29: mỗi sự kiện gắn tối đa 5 tệp.
const MAX_FILES = 5;

// SPEC-8/R-29: chip tệp đã gắn (kiểu LinkChip) kèm nút gỡ.
// Tệp cũ không có fileId giữ bằng url (DSN-2/API-04 0.7.0, SRC-106); fileId của nó là khóa nội bộ `url:<url>`.
type FormFile = PickedFile & { url?: string };
const refOf = (file: FormFile) => (file.url !== undefined ? { url: file.url } : { fileId: file.fileId });

function FileChip({ file, onRemove }: { file: FormFile; onRemove: () => void }) {
  const strings = useStrings().eventForm;
  return (
    <span className="link-chip" data-testid="file-chip" title={file.name}>
      <span className="link-chip-name">{file.name}</span>
      <button type="button" className="cal-file-remove" aria-label={strings.removeFile(file.name)} onClick={onRemove}>
        ✕
      </button>
    </span>
  );
}

// SPEC-8/R-29, DSN-2/API-12: chia sẻ tệp lỗi là kết quả một phần; "Thử lại chia sẻ" khóa khi đang gửi, chỉ cấp cho khách hiện tại (server quyết).
function ShareResult({ eventId, failed: initial }: { eventId: string; failed: string[] }) {
  const strings = useStrings().eventForm;
  const [failed, setFailed] = useState(initial);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const retry = async () => {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    try {
      setFailed((await shareEventFiles(eventId)).failed);
    } catch {
      // Giữ thông báo và nút thử lại.
    } finally {
      busy.current = false;
      setSending(false);
    }
  };
  if (failed.length === 0) return <p role="status">{strings.shareDone}</p>;
  return (
    <div role="alert" className="ui-error-banner">
      <p>{strings.shareFailed(failed.join(', '))}</p>
      <Button onClick={() => void retry()} disabled={sending}>
        {strings.retryShare}
      </Button>
    </div>
  );
}

// Sự kiện đang sửa (DSN-2/API-02); recurrence khác null là sự kiện lặp.
export interface EditableEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  description: string | null;
  guests: { address: string }[];
  recurrence: string | null;
  // DSN-2/API-02 0.7.0: tệp đã gắn, fileId để form sửa giữ tệp cũ (SPEC-8/R-29).
  attachments?: { title: string; mimeType: string | null; url: string; fileId?: string | null }[];
}

interface EventFormProps {
  // Giờ của ô được bấm: "YYYY-MM-DDTHH:mm", hoặc "YYYY-MM-DD" cho ô cả ngày (DSN-2 `?new=`).
  start: string;
  timeZone: string;
  // Có thì form sửa sự kiện này (DSN-2/API-04) thay vì tạo.
  event?: EditableEvent;
  onClose: () => void;
  onSaved: () => void;
}

// DSN-2/CMP-09, SPEC-8/F-01: form tạo sự kiện gọi DSN-2/API-03.
export function EventForm({ start: initialStart, timeZone, event: editing, onClose, onSaved }: EventFormProps) {
  const eventFormStrings = useStrings().eventForm;
  const initialAllDay = editing?.allDay ?? initialStart.length === 10;
  const [title, setTitle] = useState(editing?.title ?? '');
  const [allDay, setAllDay] = useState(initialAllDay);
  const [start, setStart] = useState(editing ? toLocal(editing.start, timeZone) : initialStart);
  const [end, setEnd] = useState(editing ? toLocal(editing.end, timeZone) : initialAllDay ? initialStart : plusHour(initialStart));
  const [guests, setGuests] = useState(editing?.guests.map((guest) => guest.address).join(', ') ?? '');
  const [location, setLocation] = useState(editing?.location ?? '');
  const [description, setDescription] = useState(editing?.description ?? '');
  const [frequency, setFrequency] = useState<Frequency>('');
  const [endBy, setEndBy] = useState<'date' | 'count'>('count');
  const [until, setUntil] = useState('');
  const [count, setCount] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [partialId, setPartialId] = useState<string | null>(null);
  const [shared, setShared] = useState<{ eventId: string; failed: string[] } | null>(null);
  const existing = editing?.attachments ?? [];
  // SPEC-8/R-29, SRC-106: mọi tệp cũ hiện sẵn thành chip; tệp không có fileId giữ bằng url.
  const [files, setFiles] = useState<FormFile[]>(() =>
    existing.map((file) => (file.fileId ? { fileId: file.fileId, name: file.title, kind: 'file' } : { fileId: `url:${file.url}`, url: file.url, name: file.title, kind: 'file' })),
  );
  const [filesTouched, setFilesTouched] = useState(existing.length > 0);
  const [picking, setPicking] = useState(false);
  const [addMeet, setAddMeet] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const session = sessionStore.get();
  const address = session.kind === 'active' ? session.session.address : null;

  const toggleAllDay = (checked: boolean) => {
    setAllDay(checked);
    setStart(checked ? start.slice(0, 10) : `${start.slice(0, 10)}T09:00`);
    setEnd(checked ? end.slice(0, 10) : `${end.slice(0, 10)}T10:00`);
  };

  // SPEC-8/R-05: thiếu hoặc sai thì báo trên form và không lưu; end = start hợp lệ.
  const invalid = (): string | null => {
    if (title.trim() === '') return eventFormStrings.missingTitle;
    if (start === '') return eventFormStrings.missingStart;
    if (end === '') return eventFormStrings.missingEnd;
    if (end < start) return eventFormStrings.endBeforeStart;
    if (frequency !== '' && (endBy === 'date' ? until === '' : !/^[1-9]\d{0,2}$/.test(count))) return eventFormStrings.missingRepeatEnd;
    return null;
  };

  // SPEC-8/R-13: lặp theo ngày, tuần, tháng; kết thúc theo ngày hoặc số lần (DSN-2/RZ-13).
  const recurrence = (): string | null => {
    if (frequency === '') return null;
    return `RRULE:FREQ=${frequency};${endBy === 'date' ? `UNTIL=${until.replaceAll('-', '')}` : `COUNT=${count}`}`;
  };

  const editScope: Scope = editing?.recurrence === null ? 'all' : scope;
  // SPEC-8/R-29: sửa "Lần này" không đổi tệp, nên không có phần tệp.
  const showFiles = !editing || editScope === 'all';

  // SPEC-8/R-18, R-29: thư lỗi và chia sẻ lỗi là hai kết quả một phần riêng; có một trong hai thì form giữ lại để báo. Trả true khi cần báo.
  const finish = (eventId: string, outcome: string | undefined, shareFailed: string[] | undefined): boolean => {
    const partial = outcome === 'partial';
    const failedShare = shareFailed !== undefined && shareFailed.length > 0;
    if (partial) setPartialId(eventId);
    if (failedShare) setShared({ eventId, failed: shareFailed });
    return partial || failedShare;
  };

  // SPEC-8/R-29: chọn cùng một tệp hai lần chỉ tính một.
  const attach = (file: PickedFile) => {
    setPicking(false);
    setFilesTouched(true);
    setFiles((current) => (current.some((existing) => existing.fileId === file.fileId) ? current : [...current, file]));
  };
  const detach = (fileId: string) => {
    setFilesTouched(true);
    setFiles((current) => current.filter((file) => file.fileId !== fileId));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = invalid();
    setError(problem);
    if (problem !== null) return;
    setSaving(true);
    const guestList = guests
      .split(',')
      .map((guest) => guest.trim())
      .filter((guest) => guest !== '');
    if (editing) {
      // SPEC-8/R-03: sửa chỉ gửi tiêu đề, thời gian, khách, địa điểm, mô tả, tệp; SPEC-8/R-13: phạm vi "lần này" hay "mọi lần".
      try {
        const result = await updateEvent(editing.id, editScope, {
          title: title.trim(),
          start: allDay ? start : withOffset(start, timeZone),
          end: allDay ? end : withOffset(end, timeZone),
          guests: guestList,
          location,
          description,
          // SPEC-8/R-29: tệp chỉ đổi khi sửa "Mọi lần"; gửi cả danh sách khi sự kiện đã có tệp hay alias đã đổi tệp.
          ...(editScope === 'all' && filesTouched ? { attachments: files.map(refOf) } : {}),
        });
        // SPEC-8/R-18: lưu được mà thư lỗi là kết quả một phần, không phải thành công.
        if (finish(editing.id, result.outcome, result.shareFailed)) return;
        onSaved();
      } catch (failure) {
        setError(actionErrorText(failure));
      } finally {
        setSaving(false);
      }
      return;
    }
    const body = {
      title: title.trim(),
      start: allDay ? start : withOffset(start, timeZone),
      end: allDay ? end : withOffset(end, timeZone),
      allDay,
      guests: guestList,
      location,
      description,
      recurrence: recurrence(),
      addMeet,
      ...(files.length > 0 ? { attachments: files.map(({ fileId }) => ({ fileId })) } : {}),
    };
    try {
      const response = await apiFetch('/api/calendar/events', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
        details?: { message?: string };
        outcome?: string;
        event?: { id: string };
        shareFailed?: string[];
      } | null;
      // Lỗi lịch theo hình dạng chung (PLAN-9 Notes): câu riêng ở `details.message`; thiếu thì câu chung kèm mã tham chiếu ở `message` gốc (DSN-1/RZ-93).
      if (!response.ok) return setError(payload?.details?.message ?? payload?.message ?? eventFormStrings.saveError);
      // SPEC-8/R-18, F-01 bước 8: sự kiện đã lưu, thư lỗi: báo kết quả một phần kèm Gửi lại.
      if (payload?.event && finish(payload.event.id, payload.outcome, payload.shareFailed)) return;
      onSaved();
    } catch {
      setError(eventFormStrings.saveError);
    } finally {
      setSaving(false);
    }
  };

  const type = allDay ? 'date' : 'datetime-local';
  if (partialId !== null || shared !== null)
    return (
      <div className="cal-form">
        <h3>{editing ? eventFormStrings.editHeading : eventFormStrings.heading}</h3>
        {partialId !== null && <PartialResult eventId={partialId} onResent={() => (shared === null ? onSaved() : setPartialId(null))} />}
        {shared !== null && <ShareResult eventId={shared.eventId} failed={shared.failed} />}
        <div className="cal-form-actions">
          <Button onClick={onSaved}>{eventFormStrings.close}</Button>
        </div>
      </div>
    );
  return (
    <form className="cal-form" onSubmit={(event) => void submit(event)} noValidate>
      <h3>{editing ? eventFormStrings.editHeading : eventFormStrings.heading}</h3>
      {/* SPEC-8/R-06, F-01 bước 1: lời mời gửi từ địa chỉ alias. */}
      {address !== null && <p>{eventFormStrings.sentFrom(address)}</p>}
      {error !== null && <ErrorBanner message={error} />}
      <label>
        {eventFormStrings.title}
        <input value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      {!editing && (
        <label>
          <input type="checkbox" checked={allDay} onChange={(e) => toggleAllDay(e.target.checked)} />
          {eventFormStrings.allDay}
        </label>
      )}
      <label>
        {eventFormStrings.start}
        <input type={type} value={start} onChange={(e) => setStart(e.target.value)} />
      </label>
      <label>
        {eventFormStrings.end}
        <input type={type} value={end} onChange={(e) => setEnd(e.target.value)} />
      </label>
      <label>
        {eventFormStrings.guests}
        <input value={guests} onChange={(e) => setGuests(e.target.value)} />
      </label>
      <label>
        {eventFormStrings.location}
        <input value={location} onChange={(e) => setLocation(e.target.value)} />
      </label>
      <label>
        {eventFormStrings.description}
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      {editing ? (
        editing.recurrence !== null && <ScopeChoice value={scope} onChange={setScope} />
      ) : (
        <>
          <label>
            {eventFormStrings.repeat}
            <select value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
              <option value="">{eventFormStrings.repeatNone}</option>
              <option value="DAILY">{eventFormStrings.repeatDaily}</option>
              <option value="WEEKLY">{eventFormStrings.repeatWeekly}</option>
              <option value="MONTHLY">{eventFormStrings.repeatMonthly}</option>
            </select>
          </label>
          {frequency !== '' && (
            <fieldset>
              <legend>{eventFormStrings.repeatEnd}</legend>
              <label>
                <input type="radio" name="cal-repeat-end" checked={endBy === 'date'} onChange={() => setEndBy('date')} />
                {eventFormStrings.endDate}
              </label>
              <label>
                <input type="radio" name="cal-repeat-end" checked={endBy === 'count'} onChange={() => setEndBy('count')} />
                {eventFormStrings.endCount}
              </label>
              {endBy === 'date' ? (
                <label>
                  {eventFormStrings.until}
                  <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
                </label>
              ) : (
                <label>
                  {eventFormStrings.count}
                  <input type="number" min={1} value={count} onChange={(e) => setCount(e.target.value)} />
                </label>
              )}
            </fieldset>
          )}
          <label>
            <input type="checkbox" checked={addMeet} onChange={(e) => setAddMeet(e.target.checked)} />
            {eventFormStrings.meet}
          </label>
          {/* SPEC-8/R-24: không có ô truy cập mở; chỉ dòng hướng dẫn tĩnh các bước admin. */}
          {addMeet && <p>{eventFormStrings.adminSteps}</p>}
        </>
      )}
      {/* SPEC-8/R-29: phần tệp đính kèm; đủ 5 tệp thì khóa "Thêm tệp". */}
      {showFiles && (
        <div className="cal-files">
          <span>{eventFormStrings.files}</span>
          <div className="cal-file-chips">
            {files.map((file) => (
              <FileChip key={file.fileId} file={file} onRemove={() => detach(file.fileId)} />
            ))}
          </div>
          <Button onClick={() => setPicking(true)} disabled={files.length >= MAX_FILES}>
            {eventFormStrings.addFile}
          </Button>
          {picking && <AttachFileDialog onPick={attach} onClose={() => setPicking(false)} />}
        </div>
      )}
      <div className="cal-form-actions">
        <Button onClick={onClose}>{eventFormStrings.cancel}</Button>
        <Button type="submit" variant="primary" disabled={saving}>
          {eventFormStrings.save}
        </Button>
      </div>
    </form>
  );
}
