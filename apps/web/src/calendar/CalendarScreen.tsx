import type { DayHeaderContentArg, EventInput } from "@fullcalendar/core";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import FullCalendar from "@fullcalendar/react";
import timeGridPlugin from "@fullcalendar/timegrid";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { loadCompanyTimezone } from "../mail/company-config";
import { AppShell } from "../ui/AppShell";
import { Button } from "../ui/Button";
import { ErrorBanner } from "../ui/ErrorBanner";
import { FloatingAction } from "../ui/FloatingAction";
import {
  fetchEvents,
  type CalendarEvents,
  type CalendarEventSummary,
} from "./api";
import { EventDetail, MeetMarker } from "./EventDetail";
import { EventForm } from "./EventForm";
import "../admin/accounts/dialogs.css";
import {
  postSync,
  singleFlight,
  summaryLine,
  type SyncSummary,
} from "./sync-trigger";
import "./calendar.css";
import { currentLang, liveStrings, useStrings } from "../i18n";

// Chuỗi giao diện của màn hình lịch; "Hôm nay", "Thử lại" là chữ của SPEC-8/AC-68, SPEC-8/AC-75.
export const calendarStrings = liveStrings((s) => s.calendar);

type View = "day" | "week" | "month";
const VIEWS: readonly View[] = ["day", "week", "month"];
const FC_VIEW: Record<View, string> = {
  day: "timeGridDay",
  week: "timeGridWeek",
  month: "dayGridMonth",
};
const DAY_MS = 86_400_000;

// Ngày dạng YYYY-MM-DD tính trên UTC: FullCalendar chạy với timeZone 'UTC' và nhận giờ đã quy về múi giờ công ty.
const parseDay = (day: string) => new Date(`${day}T00:00:00Z`);
const dayOf = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (day: string, days: number) =>
  dayOf(new Date(parseDay(day).getTime() + days * DAY_MS));
// SPEC-8/R-23: tuần bắt đầu thứ Hai.
const mondayOf = (day: string) =>
  addDays(day, -((parseDay(day).getUTCDay() + 6) % 7));
// SPEC-5/R-18, AC-74: English hiện ngày dạng dd/mm ("07/11"); tên thứ, tên tháng theo ngôn ngữ đang chọn.
const pad2 = (value: number) => String(value).padStart(2, "0");
const dm = (date: Date) =>
  currentLang() === "en"
    ? `${pad2(date.getUTCDate())}/${pad2(date.getUTCMonth() + 1)}`
    : `${date.getUTCDate()}/${date.getUTCMonth() + 1}`;
const dmy = (day: string) => `${dm(parseDay(day))}/${day.slice(0, 4)}`;

// DSN-2/API-01: khoảng ngày của view; tháng là 6 tuần (42 ngày) từ thứ Hai trước ngày 1.
function rangeOf(view: View, day: string): { from: string; to: string } {
  if (view === "day") return { from: day, to: day };
  const from = mondayOf(view === "week" ? day : `${day.slice(0, 8)}01`);
  return { from, to: addDays(from, view === "week" ? 6 : 41) };
}

function shift(view: View, day: string, step: 1 | -1): string {
  if (view === "day") return addDays(day, step);
  if (view === "week") return addDays(day, 7 * step);
  const date = parseDay(day);
  return dayOf(
    new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + step, 1)),
  );
}

function titleOf(view: View, day: string): string {
  if (view === "day")
    return `${calendarStrings.weekdays[parseDay(day).getUTCDay()]} ${dmy(day)}`;
  if (view === "month")
    return calendarStrings.monthTitle(
      Number(day.slice(5, 7)),
      Number(day.slice(0, 4)),
    );
  const { from, to } = rangeOf(view, day);
  return `${dmy(from)} – ${dmy(to)}`;
}

// SPEC-8/R-14, DSN-2/RZ-14: giờ đồng hồ theo múi giờ công ty, không theo thiết bị (YYYY-MM-DDTHH:mm:ss).
function wallClock(instant: Date, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

// SRC-60#L24: nút "Tạo sự kiện" mở form với giờ tròn kế tiếp theo múi giờ công ty (YYYY-MM-DDTHH:00).
function nextHour(instant: Date, timeZone: string): string {
  const wall = new Date(`${wallClock(instant, timeZone).slice(0, 13)}:00:00Z`);
  return new Date(wall.getTime() + 3_600_000).toISOString().slice(0, 16);
}

const toInput = (
  event: CalendarEventSummary,
  timeZone: string,
): EventInput => ({
  id: event.id,
  // SPEC-8/R-16: tiêu đề đi vào FullCalendar dạng chuỗi, được vẽ thành text node, không bao giờ là markup.
  title: event.title,
  start: event.allDay
    ? event.start
    : wallClock(new Date(event.start), timeZone),
  end: event.allDay ? event.end : wallClock(new Date(event.end), timeZone),
  allDay: event.allDay,
  extendedProps: { hasMeet: event.hasMeet },
});

// SPEC-8/R-26: khối skeleton ở vị trí sự kiện (giờ làm việc thứ Hai tới thứ Sáu) trong lúc API-01 đang chờ.
function skeletonOf(view: View, day: string): EventInput[] {
  const { from, to } = rangeOf(view, day);
  const blocks: EventInput[] = [];
  for (let current = from; current <= to; current = addDays(current, 1)) {
    const weekday = parseDay(current).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    blocks.push(
      {
        start: `${current}T09:00:00`,
        end: `${current}T10:00:00`,
        display: "background",
        classNames: ["cal-skeleton"],
      },
      {
        start: `${current}T14:00:00`,
        end: `${current}T15:00:00`,
        display: "background",
        classNames: ["cal-skeleton"],
      },
    );
  }
  return blocks;
}

const TIME_FORMAT = {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
} as const;

interface Loaded {
  key: string;
  data: CalendarEvents;
}

interface CalendarScreenProps {
  now?: () => Date;
}

// DSN-2/CMP-09, SPEC-8/F-06: màn hình lịch ngày, tuần, tháng bằng FullCalendar (DSN-2/DEC-03).
export function CalendarScreen({
  now = () => new Date(),
}: CalendarScreenProps) {
  const strings = useStrings();
  const calendarStrings = strings.calendar;
  const eventFormStrings = strings.eventForm;
  const syncStrings = strings.calendarSync;
  const [search, setSearch] = useSearchParams();
  const [companyTimeZone, setCompanyTimeZone] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState<{ view: View; day: string } | null>(
    null,
  );
  const [attempt, setAttempt] = useState(0);
  const lastGood = useRef<{ view: View; day: string } | null>(null);
  const calendarRef = useRef<FullCalendar>(null);
  const [sync, setSync] = useState<
    { summary: SyncSummary } | { failed: true } | null
  >(null);
  const [triggerSync] = useState(() => singleFlight(postSync));

  // SPEC-8/R-19, DSN-2/RZ-19: đồng bộ khi mở lịch, khi bấm Làm mới và khi tab hiện lại; đổi tuần không gọi. 409 thì bỏ qua.
  const runSync = useRef(() => {});
  runSync.current = () => {
    void triggerSync().then(
      (summary) => summary !== null && setSync({ summary }),
      () => setSync({ failed: true }),
    );
  };
  useEffect(() => {
    let alive = true;
    const start = () => alive && runSync.current();
    start();
    const onVisible = () => document.visibilityState === "visible" && start();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void loadCompanyTimezone().then(
      (timeZone) => alive && setCompanyTimeZone(timeZone),
    );
    return () => {
      alive = false;
    };
  }, []);

  // Múi giờ của API-01 khi đã có, trước đó múi giờ công ty của /config.json.
  const timeZone = loaded?.data.timeZone ?? companyTimeZone;
  const viewParam = search.get("view");
  const view: View = VIEWS.includes(viewParam as View)
    ? (viewParam as View)
    : "week";
  const dateParam = search.get("date");
  const today =
    timeZone === null ? null : wallClock(now(), timeZone).slice(0, 10);
  const day =
    dateParam !== null && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)
      ? dateParam
      : today;
  const range = day === null ? null : rangeOf(view, day);
  const key = range === null ? null : `${range.from}/${range.to}`;

  // SPEC-8/R-23: đổi view hay ngày giữ ngày đang chọn trong URL.
  const go = (nextView: View, nextDay: string, replace = false) =>
    setSearch({ view: nextView, date: nextDay }, { replace });
  const mark = (name: "new" | "event", value: string) =>
    setSearch((current) => {
      const next = new URLSearchParams(current);
      next.delete("new");
      next.delete("event");
      next.set(name, value);
      return next;
    });

  useEffect(() => {
    if (range === null || key === null || day === null) return;
    if (loaded?.key === key) {
      lastGood.current = { view, day };
      return;
    }
    let alive = true;
    setPending(true);
    fetchEvents(range.from, range.to).then(
      (data) => {
        if (!alive) return;
        lastGood.current = { view, day };
        setLoaded({ key, data });
        setFailed(null);
        setPending(false);
      },
      () => {
        if (!alive) return;
        setPending(false);
        setFailed({ view, day });
        // F-06 bước 3 (SRC-39#L63): lỗi giữ dữ liệu đã tải, lịch quay về khoảng đã tải.
        if (lastGood.current !== null)
          go(lastGood.current.view, lastGood.current.day, true);
      },
    );
    return () => {
      alive = false;
    };
    // Chỉ tải lại khi khoảng ngày đổi hoặc người dùng bấm Thử lại.
  }, [key, attempt]);

  useEffect(() => {
    if (day !== null)
      calendarRef.current?.getApi().changeView(FC_VIEW[view], day);
  }, [view, day]);

  if (timeZone === null || day === null) {
    return (
      <p role="status" className="ui-visually-hidden">
        {calendarStrings.loading}
      </p>
    );
  }

  const showing = loaded !== null && loaded.key === key;
  const events = showing
    ? loaded.data.events.map((event) => toInput(event, timeZone))
    : pending
      ? skeletonOf(view, day)
      : [];
  const selected = (date: Date) =>
    dayOf(date) === day ? ["cal-selected"] : [];
  const headerOf = (arg: DayHeaderContentArg) =>
    arg.view.type === FC_VIEW.month
      ? calendarStrings.weekdaysShort[arg.date.getUTCDay()]
      : `${calendarStrings.weekdaysShort[arg.date.getUTCDay()]} ${dm(arg.date)}`;

  const newStart = search.get("new");
  const eventId = search.get("event");
  const close = () =>
    setSearch((current) => {
      const next = new URLSearchParams(current);
      next.delete("new");
      next.delete("event");
      return next;
    });
  const saved = () => {
    close();
    setLoaded(null);
    setAttempt((value) => value + 1);
  };

  const retry = () => {
    if (failed === null) return;
    setFailed(null);
    go(failed.view, failed.day);
    setAttempt((value) => value + 1);
  };

  return (
    <AppShell
      menuLabel={calendarStrings.title}
      menu={
        // SPEC-5/R-17: cột menu của Lịch chỉ có nút "Tạo sự kiện"; thanh trên không có ô tìm.
        <Button
          variant="primary"
          className="app-create"
          onClick={() => mark("new", nextHour(now(), timeZone))}
        >
          <Plus size={20} aria-hidden="true" />
          {calendarStrings.create}
        </Button>
      }
      // SPEC-5/R-22: dưới 768px Lịch không có hàng chọn view (SRC-151#L45), chỉ nút "Tạo sự kiện" tròn nổi; form tạo phủ màn hình nên ẩn thanh dưới và nút nổi (R-01).
      bottomActions={
        <FloatingAction
          label={calendarStrings.create}
          icon={<Plus aria-hidden="true" />}
          onClick={() => mark("new", nextHour(now(), timeZone))}
        />
      }
      hideBottom={newStart !== null}
    >
      <div className="cal-layout">
        <section className="cal-screen">
          {/* SRC-60#L24: thanh trên gọn: Hôm nay, ‹ ›, tiêu đề khoảng ngày, Ngày/Tuần/Tháng dạng nút gộp. */}
          <header className="cal-toolbar">
            <div className="cal-nav">
              <Button onClick={() => go(view, today ?? day)}>
                {calendarStrings.today}
              </Button>
              <Button
                className="cal-icon-button"
                aria-label={calendarStrings.previous}
                onClick={() => go(view, shift(view, day, -1))}
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </Button>
              <Button
                className="cal-icon-button"
                aria-label={calendarStrings.next}
                onClick={() => go(view, shift(view, day, 1))}
              >
                <ChevronRight size={18} aria-hidden="true" />
              </Button>
            </div>
            <h2 className="cal-title app-title">{titleOf(view, day)}</h2>
            <div className="cal-sync-bar">
              {sync !== null && (
                <div className="cal-sync" aria-live="polite">
                  {"failed" in sync ? (
                    <p>{syncStrings.failed}</p>
                  ) : (
                    <>
                      <p>{summaryLine(sync.summary, timeZone)}</p>
                      {/* SPEC-8/R-09: có lời mời từ Spam thì nhắc xem thư mục Spam. */}
                      {sync.summary.fromSpam > 0 && (
                        <p>{syncStrings.spamPrompt}</p>
                      )}
                      {/* SPEC-8/R-19: Gmail lập chỉ mục chậm vài phút. */}
                      {sync.summary.indexLagNote && <p>{syncStrings.indexLag}</p>}
                    </>
                  )}
                </div>
              )}
              <Button onClick={() => runSync.current()}>
                {syncStrings.refresh}
              </Button>
            </div>
            <div className="cal-views" role="group">
              {VIEWS.map((option) => (
                <Button
                  key={option}
                  variant={option === view ? "primary" : "secondary"}
                  aria-pressed={option === view}
                  onClick={() => go(option, day)}
                >
                  {calendarStrings.views[option]}
                </Button>
              ))}
            </div>
          </header>
          {/* SPEC-8/R-25: thẻ lời mời trong mail mở ngày của lời mời khi không tìm thấy sự kiện (PLAN-9/TK-21). */}
          {search.get("notice") === "missing" && (
            <p role="status">{calendarStrings.invitationMissing}</p>
          )}
          {failed !== null && (
            <ErrorBanner
              message={calendarStrings.loadError}
              retryLabel={calendarStrings.retry}
              onRetry={retry}
            />
          )}
          {pending && (
            <p role="status" className="ui-visually-hidden">
              {calendarStrings.loading}
            </p>
          )}
          <div className="cal-grid app-card">
            <FullCalendar
              ref={calendarRef}
              plugins={[timeGridPlugin, dayGridPlugin, interactionPlugin]}
              initialView={FC_VIEW[view]}
              initialDate={day}
              // SPEC-8/R-14: giờ đã quy về múi giờ công ty ở toInput; FullCalendar không được đổi theo thiết bị.
              timeZone="UTC"
              now={() => wallClock(now(), timeZone)}
              // SPEC-8/R-23: thứ Hai đầu tuần, vạch giờ hiện tại, chồng nhau đặt cạnh nhau, sự kiện ngắn vẫn đủ cao để bấm, "+N more" ở ô tháng.
              firstDay={1}
              nowIndicator
              slotEventOverlap={false}
              eventMinHeight={24}
              dayMaxEvents={3}
              navLinks
              headerToolbar={false}
              height="auto"
              allDayText={calendarStrings.allDay}
              slotLabelFormat={TIME_FORMAT}
              eventTimeFormat={TIME_FORMAT}
              dayHeaderContent={headerOf}
              // SPEC-8/R-21: sự kiện có Meet có dấu cuộc họp trên lưới.
              eventContent={(arg) => (
                <>
                  {arg.event.extendedProps.hasMeet === true && <MeetMarker />}
                  {arg.timeText !== "" && (
                    <span className="fc-event-time">{arg.timeText}</span>
                  )}
                  <span className="fc-event-title">{arg.event.title}</span>
                </>
              )}
              dayHeaderClassNames={(arg) => selected(arg.date)}
              dayCellClassNames={(arg) => selected(arg.date)}
              events={events}
              navLinkDayClick={(date) => go("day", dayOf(date))}
              // SPEC-8/R-23, R-26: bấm ô trống (kể cả tuần rỗng) mở form tạo với giờ của ô; form do PLAN-9/TK-19 đọc `new`.
              dateClick={(info) => {
                if (info.view.type === FC_VIEW.month) go("day", dayOf(info.date));
                else
                  mark(
                    "new",
                    info.allDay ? dayOf(info.date) : info.dateStr.slice(0, 16),
                  );
              }}
              eventClick={(info) => {
                info.jsEvent.preventDefault();
                if (info.event.id !== "") mark("event", info.event.id);
              }}
            />
          </div>
          {/* PLAN-9/TK-19: form tạo đọc `new`, chi tiết đọc `event`. */}
          {/* SPEC-8/AC-69: bấm ô trống mở form tạo trong hộp thoại, start điền sẵn giờ của ô. */}
          {newStart !== null && (
            <div
              className="dialog-overlay"
              onClick={(event) => event.target === event.currentTarget && close()}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label={eventFormStrings.heading}
                className="dialog-box cal-form-dialog"
              >
                <EventForm
                  key={newStart}
                  start={newStart}
                  timeZone={timeZone}
                  onClose={close}
                  onSaved={saved}
                />
              </div>
            </div>
          )}
          {/* SPEC-8/AC-71: bấm sự kiện mở chi tiết trong hộp thoại. */}
          {eventId !== null && (
            <div
              className="dialog-overlay"
              onClick={(event) => event.target === event.currentTarget && close()}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label={calendarStrings.detail}
                className="dialog-box cal-form-dialog"
              >
                <EventDetail
                  key={eventId}
                  id={eventId}
                  timeZone={timeZone}
                  onClose={close}
                  onChanged={saved}
                />
              </div>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
