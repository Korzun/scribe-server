/**
 * Grouping an activity log into sessions, for an assistant's calls and a
 * Mac's writes alike: neither carries a session id, so a session is a run of
 * entries with no long quiet stretch between them.
 */

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** "Today", "Yesterday", a weekday within the week, else "3 December" (and the year when not this one). */
export function dayHeading(at: number, now: Date, locale?: string): string {
  const day = startOfDay(new Date(at));
  const today = startOfDay(now);
  const daysAgo = Math.round((today.getTime() - day.getTime()) / (24 * 60 * 60 * 1000));
  if (daysAgo === 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  if (daysAgo > 1 && daysAgo < 7) return day.toLocaleDateString(locale, { weekday: 'long' });
  return day.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'long',
    ...(day.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/**
 * The longest quiet stretch inside one session. MCP gives the vault no
 * conversation id (it runs without sessions, and an assistant reuses one token
 * across conversations), and a Mac syncs whenever it likes, so a session is a
 * run of entries with no gap longer than this between them.
 */
export const SESSION_GAP_MS = 15 * 60 * 1000;

export type Session<T> = {
  /** Its newest entry's key: stable as older pages load in under it. */
  key: string;
  start: number;
  end: number;
  /** Newest first, as the page lists them. */
  items: T[];
};

/** Newest-first entries in one group per session, keeping their order. */
export function bySession<T extends { at: number }>(
  items: T[],
  keyOf: (item: T) => string,
  gapMs: number = SESSION_GAP_MS
): Array<Session<T>> {
  const sessions: Array<Session<T>> = [];
  for (const item of items) {
    const last = sessions[sessions.length - 1];
    if (last !== undefined && last.start - item.at <= gapMs) {
      last.items.push(item);
      last.start = item.at;
    } else {
      sessions.push({ key: keyOf(item), start: item.at, end: item.at, items: [item] });
    }
  }
  return sessions;
}

/** "Today, 2:10 – 2:24 PM", or one time for a session of an instant. */
export function sessionHeading(
  session: Pick<Session<unknown>, 'start' | 'end'>,
  now: Date,
  locale?: string
): string {
  const time = (at: number) =>
    new Date(at).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const day = dayHeading(session.start, now, locale);
  const from = time(session.start);
  const to = time(session.end);
  return from === to ? `${day}, ${from}` : `${day}, ${from} – ${to}`;
}
