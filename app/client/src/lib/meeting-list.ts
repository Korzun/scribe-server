/**
 * The meeting list's decisions, ported from Scribe's `MeetingGrouping.swift`
 * and `LibraryModel.swift` so the browser groups and words a meeting the way
 * the Mac does. Pure: the clock, locale and time zone are parameters, so a
 * test can pin them.
 */
import type { Manifest } from './artifacts';

export type ListedMeeting = { id: string; manifest: Manifest };

export type MeetingSection<T extends ListedMeeting> = {
  /** The period's start (ms): unique per section, stable while "Today" moves. */
  key: number;
  title: string;
  /** Whether the heading leaves the day unsaid, so each row says it. */
  rowsShowTheDay: boolean;
  meetings: T[];
};

export type Clock = { now: Date; locale?: string; timeZone?: string };

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const daysBefore = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - n);
const ms = (iso: string) => Date.parse(iso);

/** Newest first, by when recording began, as the Mac sorts. */
export const newestFirst = <T extends ListedMeeting>(meetings: T[]): T[] =>
  [...meetings].sort((a, b) => ms(b.manifest.startedAt) - ms(a.manifest.startedAt));

/**
 * "Today", "Yesterday", the weekdays of the past week, "Last Week", this
 * year's months by name, then earlier years. Periods widen with age: an old
 * meeting is found by roughly when it was. The browser's own time zone
 * decides the day, as the Mac's calendar does.
 */
export function period(
  started: Date,
  { now, locale }: Clock
): { key: number; title: string; namesTheDay: boolean } {
  const day = startOfDay(started);
  const today = startOfDay(now);
  if (day.getTime() === today.getTime())
    return { key: day.getTime(), title: 'Today', namesTheDay: true };
  if (day.getTime() === daysBefore(today, 1).getTime()) {
    return { key: day.getTime(), title: 'Yesterday', namesTheDay: true };
  }
  // Strictly inside the week: seven days back is today's own weekday.
  if (day >= daysBefore(today, 6) && day < today) {
    const title = day.toLocaleDateString(locale, { weekday: 'long' });
    return { key: day.getTime(), title, namesTheDay: true };
  }
  if (day >= daysBefore(today, 13) && day < today) {
    return { key: daysBefore(today, 13).getTime(), title: 'Last Week', namesTheDay: false };
  }
  if (day.getFullYear() === today.getFullYear()) {
    const month = new Date(day.getFullYear(), day.getMonth(), 1);
    return {
      key: month.getTime(),
      title: day.toLocaleDateString(locale, { month: 'long' }),
      namesTheDay: false,
    };
  }
  return {
    key: new Date(day.getFullYear(), 0, 1).getTime(),
    title: String(day.getFullYear()),
    namesTheDay: false,
  };
}

/** Slices a newest-first list into sections, keeping its order. */
export function sections<T extends ListedMeeting>(
  meetings: T[],
  clock: Clock
): MeetingSection<T>[] {
  const out: MeetingSection<T>[] = [];
  for (const meeting of meetings) {
    const p = period(new Date(meeting.manifest.startedAt), clock);
    const last = out[out.length - 1];
    if (last !== undefined && last.key === p.key) last.meetings.push(meeting);
    else
      out.push({ key: p.key, title: p.title, rowsShowTheDay: !p.namesTheDay, meetings: [meeting] });
  }
  return out;
}

/** Below this the gap between booked and actual end is ordinary slack, not news. */
const QUIET_BAND_S = 120;

const minutes = (seconds: number) => Math.round(seconds / 60);

/**
 * When it started, by the booked start when there was one: the clock alone
 * when the heading names the day, else "Aug 20, 9:00 AM".
 */
export function startTime(
  manifest: Manifest,
  showingTheDay: boolean,
  { locale, timeZone }: Clock
): string {
  const start = new Date(manifest.scheduledStart ?? manifest.startedAt);
  const clock = start.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', timeZone });
  if (!showingTheDay) return clock;
  const day = start.toLocaleDateString(locale, { month: 'short', day: 'numeric', timeZone });
  return `${day}, ${clock}`;
}

/**
 * How far past its booked END it ran ("ran 12 min over", "ended 5 min early"),
 * or null: nothing booked, never finished, or inside the quiet band.
 */
export function overrun(manifest: Manifest): string | null {
  if (!manifest.scheduledEnd || !manifest.endedAt) return null;
  const delta = (ms(manifest.endedAt) - ms(manifest.scheduledEnd)) / 1000;
  if (Math.abs(delta) <= QUIET_BAND_S) return null;
  const count = minutes(Math.abs(delta));
  return delta > 0 ? `ran ${count} min over` : `ended ${count} min early`;
}

/** "50 min", with the overrun beside it when there was one. */
/** "4 speakers", from the manifest's count; null when the Mac has not written one. */
export function speakerCount(manifest: Manifest): string | null {
  const n = manifest.speakerCount;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) return null;
  return n === 1 ? '1 speaker' : `${n} speakers`;
}

/** "40 min · ran 12 min over · 4 speakers": the length, any overrun, and the speaker count when known. */
export function durationLine(manifest: Manifest): string {
  return [`${minutes(manifest.duration)} min`, overrun(manifest), speakerCount(manifest)]
    .filter((part) => part !== null)
    .join(' · ');
}

/**
 * The booked slot, or when recording began, for the meeting page's header:
 * "Tue, Sep 3, 9:00 AM–9:30 AM" (the clock repeats so each end reads alone).
 */
export function when(manifest: Manifest, { locale, timeZone }: Clock): string {
  const dayOf = (d: Date) =>
    d.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric', timeZone });
  const clockOf = (d: Date) =>
    d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', timeZone });
  if (manifest.scheduledStart && manifest.scheduledEnd) {
    const start = new Date(manifest.scheduledStart);
    return `${dayOf(start)}, ${clockOf(start)}–${clockOf(new Date(manifest.scheduledEnd))}`;
  }
  const started = new Date(manifest.startedAt);
  return `${dayOf(started)}, ${clockOf(started)}`;
}
