import { useState, type FormEvent } from 'react';
import { apiFetch } from '../api/client';
import { sessionStore } from '../auth/session-store';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/ErrorBanner';

// Chữ của form tạo sự kiện; câu thiếu trường là chữ tạm của PLAN-9/TK-08 (chờ owner), câu end trước start lấy từ fixtures/calendar-create.invalid.response.json.
export const eventFormStrings = {
  heading: 'Sự kiện mới',
  title: 'Tiêu đề',
  start: 'Bắt đầu',
  end: 'Kết thúc',
  allDay: 'Cả ngày',
  guests: 'Khách (cách nhau bằng dấu phẩy)',
  location: 'Địa điểm',
  description: 'Mô tả',
  meet: 'Thêm Google Meet',
  adminSteps:
    'Họp truy cập mở chưa được bật. Để bật, admin Workspace vào Admin console > Apps > Google Workspace > Google Meet > Meet safety settings và cho phép người không có tài khoản Google tham gia không cần chờ cho vào.',
  save: 'Lưu',
  cancel: 'Hủy',
  sentFrom: (address: string) => `Lời mời sẽ được gửi từ ${address}`,
  missingTitle: 'Thiếu tiêu đề',
  missingStart: 'Thiếu giờ bắt đầu',
  missingEnd: 'Thiếu giờ kết thúc',
  endBeforeStart: 'Giờ kết thúc trước giờ bắt đầu',
  saveError: 'Không lưu được sự kiện. Hãy thử lại.',
} as const;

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

interface EventFormProps {
  // Giờ của ô được bấm: "YYYY-MM-DDTHH:mm", hoặc "YYYY-MM-DD" cho ô cả ngày (DSN-2 `?new=`).
  start: string;
  timeZone: string;
  onClose: () => void;
  onSaved: () => void;
}

// DSN-2/CMP-09, SPEC-8/F-01: form tạo sự kiện gọi DSN-2/API-03.
export function EventForm({ start: initialStart, timeZone, onClose, onSaved }: EventFormProps) {
  const initialAllDay = initialStart.length === 10;
  const [title, setTitle] = useState('');
  const [allDay, setAllDay] = useState(initialAllDay);
  const [start, setStart] = useState(initialStart);
  const [end, setEnd] = useState(initialAllDay ? initialStart : plusHour(initialStart));
  const [guests, setGuests] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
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
    return null;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = invalid();
    setError(problem);
    if (problem !== null) return;
    setSaving(true);
    const body = {
      title: title.trim(),
      start: allDay ? start : withOffset(start, timeZone),
      end: allDay ? end : withOffset(end, timeZone),
      allDay,
      guests: guests
        .split(',')
        .map((guest) => guest.trim())
        .filter((guest) => guest !== ''),
      location,
      description,
      recurrence: null,
      addMeet,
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
      } | null;
      // Lỗi lịch theo hình dạng chung (PLAN-9 Notes): câu riêng ở `details.message`; fixture hiện tại đặt ở `message`.
      if (!response.ok) return setError(payload?.details?.message ?? payload?.message ?? eventFormStrings.saveError);
      onSaved();
    } catch {
      setError(eventFormStrings.saveError);
    } finally {
      setSaving(false);
    }
  };

  const type = allDay ? 'date' : 'datetime-local';
  return (
    <form className="cal-form" onSubmit={(event) => void submit(event)} noValidate>
      <h3>{eventFormStrings.heading}</h3>
      {/* SPEC-8/R-06, F-01 bước 1: lời mời gửi từ địa chỉ alias. */}
      {address !== null && <p>{eventFormStrings.sentFrom(address)}</p>}
      {error !== null && <ErrorBanner message={error} />}
      <label>
        {eventFormStrings.title}
        <input value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        <input type="checkbox" checked={allDay} onChange={(e) => toggleAllDay(e.target.checked)} />
        {eventFormStrings.allDay}
      </label>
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
      <label>
        <input type="checkbox" checked={addMeet} onChange={(e) => setAddMeet(e.target.checked)} />
        {eventFormStrings.meet}
      </label>
      {/* SPEC-8/R-24: không có ô truy cập mở; chỉ dòng hướng dẫn tĩnh các bước admin. */}
      {addMeet && <p>{eventFormStrings.adminSteps}</p>}
      <div className="cal-form-actions">
        <Button onClick={onClose}>{eventFormStrings.cancel}</Button>
        <Button type="submit" variant="primary" disabled={saving}>
          {eventFormStrings.save}
        </Button>
      </div>
    </form>
  );
}
