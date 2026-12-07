/**
 * The assistant activity log in the browser (assistant activity design §2–3):
 * the assistants with a grant or a log, each one's calls a page at a time,
 * opened with the Library Key, and the words the page shows for each.
 */
import { api, type ApiResult } from './api';
import { fromBase64 } from './bytes';
import type { UnlockedLibrary } from './library-unlock';
import { assistantCallAad, open } from './seal';

export type Assistant = {
  clientId: string;
  clientName: string;
  clientUri: string | null;
  /** The live grant, or null once disconnected. */
  grantId: string | null;
  connectedAt: number | null;
  lastUsedAt: number | null;
  /** Calls kept (the last 90 days). */
  callCount: number;
  callsThisWeek: number;
  lastCallAt: number | null;
};

export type CallOutcome = 'ok' | 'error' | 'failed';

/** One entry as the vault lists it: plain columns, `details` still sealed. */
export type SealedCall = {
  id: string;
  at: number;
  tool: string;
  outcome: CallOutcome;
  durationMs: number;
  details: string;
};

/** A meeting a call returned; for a search, its first 20 hit lines and the true count. */
export type ReturnedMeeting = {
  meetingId: string;
  title: string;
  utterances?: number[];
  hits?: number;
};

/** The sealed part, opened. */
export type CallDetails = {
  arguments: Record<string, unknown>;
  returned: ReturnedMeeting[];
  counts: { meetings: number; hits?: number; utterances?: number; people?: number };
  lines?: { first: number; last: number };
  error?: string;
  bytes?: number;
  requestedTool?: string;
};

/** An entry with its details opened, or null when they would not open. */
export type Call = Omit<SealedCall, 'details'> & { details: CallDetails | null };

export const loadAssistants = () => api<{ assistants: Assistant[] }>('/api/v1/mcp/assistants');

/** The longest page the vault serves; the page asks for this much at a time. */
export const CALLS_PAGE = 100;

export async function loadCalls(
  library: UnlockedLibrary,
  clientId: string,
  before: string | null
): Promise<ApiResult<{ calls: Call[]; nextCursor: string | null }>> {
  const query = new URLSearchParams({ limit: String(CALLS_PAGE) });
  if (before !== null) query.set('before', before);
  const res = await api<{ calls: SealedCall[]; nextCursor: string | null }>(
    `/api/v1/mcp/assistants/${encodeURIComponent(clientId)}/calls?${query}`
  );
  if (!res.ok) return res;
  const calls = await Promise.all(res.body.calls.map((call) => openCall(library, call)));
  return { ok: true, status: res.status, body: { calls, nextCursor: res.body.nextCursor } };
}

const decoder = new TextDecoder();

/** Opens one entry; a tampered or foreign one keeps its plain columns and loses its details. */
export async function openCall(library: UnlockedLibrary, call: SealedCall): Promise<Call> {
  try {
    const plain = await open(
      library.libraryKey,
      fromBase64(call.details),
      assistantCallAad(library.libraryId, call.id)
    );
    return { ...call, details: JSON.parse(decoder.decode(plain)) as CallDetails };
  } catch {
    return { ...call, details: null };
  }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const quoted = (text: string) => `“${text}”`;
const str = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

/** "from 1 Nov", "to 30 Nov", "1 Nov – 30 Nov": the dates a call was limited to. */
function dateRange(args: Record<string, unknown>): string | null {
  const day = (value: unknown) => {
    const text = str(value);
    if (text === null) return null;
    const date = new Date(text);
    return Number.isNaN(date.getTime())
      ? text
      : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  };
  const from = day(args.from);
  const to = day(args.to);
  if (from !== null && to !== null) return `${from} – ${to}`;
  if (from !== null) return `from ${from}`;
  if (to !== null) return `to ${to}`;
  return null;
}

/** "tagged Work, Planning", or null. */
function taggedWith(args: Record<string, unknown>): string | null {
  const tags = Array.isArray(args.tags) ? args.tags.filter((t) => typeof t === 'string') : [];
  return tags.length === 0 ? null : `tagged ${tags.join(', ')}`;
}

const titleOf = (details: CallDetails, fallback = 'a meeting') => {
  const title = details.returned[0]?.title;
  return title === undefined ? fallback : quoted(title);
};

/**
 * The call in plain words: what was asked, then what came back. Without its
 * details (they would not open) it says only which tool ran.
 */
export function describeCall(call: Call): string {
  const d = call.details;
  if (d === null) return `${toolLabel(call.tool)} (details unavailable)`;
  const a = d.arguments;
  const ok = call.outcome === 'ok';
  switch (call.tool) {
    case 'search_transcripts': {
      const query = str(a.query);
      const asked = [
        query === null ? 'Searched transcripts' : `Searched for ${quoted(query)}`,
        str(a.speaker) !== null ? `said by ${str(a.speaker)}` : null,
        dateRange(a),
        taggedWith(a),
      ]
        .filter((part) => part !== null)
        .join(' ');
      if (!ok) return asked;
      const hits = d.counts.hits ?? 0;
      return hits === 0
        ? `${asked}: no hits`
        : `${asked}: ${plural(hits, 'hit')} in ${plural(d.counts.meetings, 'meeting')}`;
    }
    case 'list_meetings': {
      const title = str(a.title_contains);
      const asked = [
        'Listed meetings',
        title !== null ? `titled ${quoted(title)}` : null,
        dateRange(a),
        taggedWith(a),
      ]
        .filter((part) => part !== null)
        .join(' ');
      return ok ? `${asked}: ${plural(d.counts.meetings, 'meeting')}` : asked;
    }
    case 'get_transcript': {
      if (!ok) return 'Read a transcript';
      const lines =
        d.lines === undefined
          ? 'no lines'
          : d.lines.first === d.lines.last
            ? `line ${d.lines.first}`
            : `lines ${d.lines.first}–${d.lines.last}`;
      return `Read ${titleOf(d)}, ${lines}`;
    }
    case 'get_meeting':
      return ok ? `Opened ${titleOf(d)}` : 'Opened a meeting';
    case 'list_speakers': {
      const name = str(a.name_contains);
      const asked = name === null ? 'Listed speakers' : `Looked up speakers named ${quoted(name)}`;
      if (!ok) return asked;
      return `${asked}: ${plural(d.counts.people ?? 0, 'person', 'people')} across ${plural(
        d.counts.meetings,
        'meeting'
      )}`;
    }
    default:
      return `Asked for a tool this vault doesn’t have${
        d.requestedTool !== undefined ? `, ${quoted(d.requestedTool)}` : ''
      }`;
  }
}

/** A tool's name for a person, for when the details are missing. */
export function toolLabel(tool: string): string {
  switch (tool) {
    case 'search_transcripts':
      return 'Searched transcripts';
    case 'list_meetings':
      return 'Listed meetings';
    case 'get_transcript':
      return 'Read a transcript';
    case 'get_meeting':
      return 'Opened a meeting';
    case 'list_speakers':
      return 'Listed speakers';
    default:
      return 'Asked for an unknown tool';
  }
}

/** Where a returned meeting links: the meeting, at the first hit line when there is one. */
export function meetingLink(meeting: ReturnedMeeting): { id: string; utterance: number | null } {
  return { id: meeting.meetingId, utterance: meeting.utterances?.[0] ?? null };
}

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

/** Newest-first calls in one group per calendar day, keeping their order. */
export function byDay(calls: Call[]): Array<{ key: number; calls: Call[] }> {
  const days: Array<{ key: number; calls: Call[] }> = [];
  for (const call of calls) {
    const key = startOfDay(new Date(call.at)).getTime();
    const last = days[days.length - 1];
    if (last !== undefined && last.key === key) last.calls.push(call);
    else days.push({ key, calls: [call] });
  }
  return days;
}
