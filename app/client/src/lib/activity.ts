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
  /** The owner's rename, or else the name it registered with. */
  clientName: string;
  /** The name it registered with; a rename leaves it. */
  registeredName: string;
  clientUri: string | null;
  /** The live grant, or null once revoked. */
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

/** Renames an assistant; a blank name goes back to the one it registered with. */
export const renameAssistant = (clientId: string, name: string) =>
  api<{ clientId: string; name: string | null }>(
    `/api/v1/mcp/assistants/${encodeURIComponent(clientId)}`,
    { method: 'PATCH', body: JSON.stringify({ name }) }
  );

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

/**
 * The longest quiet stretch inside one session. MCP gives the vault no
 * conversation id (it runs without sessions, and an assistant reuses one token
 * across conversations), so a session is a run of calls with no gap longer
 * than this between them.
 */
export const SESSION_GAP_MS = 15 * 60 * 1000;

export type Session = {
  /** Its newest call's id: stable as older pages load in under it. */
  key: string;
  start: number;
  end: number;
  /** Newest first, as the page lists them. */
  calls: Call[];
};

/** Newest-first calls in one group per session, keeping their order. */
export function bySession(calls: Call[], gapMs: number = SESSION_GAP_MS): Session[] {
  const sessions: Session[] = [];
  for (const call of calls) {
    const last = sessions[sessions.length - 1];
    if (last !== undefined && last.start - call.at <= gapMs) {
      last.calls.push(call);
      last.start = call.at;
    } else {
      sessions.push({ key: call.id, start: call.at, end: call.at, calls: [call] });
    }
  }
  return sessions;
}

/** "Today, 2:10 – 2:24 PM", or one time for a session of an instant. */
export function sessionHeading(session: Session, now: Date, locale?: string): string {
  const time = (at: number) =>
    new Date(at).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const day = dayHeading(session.start, now, locale);
  const from = time(session.start);
  const to = time(session.end);
  return from === to ? `${day}, ${from}` : `${day}, ${from} – ${to}`;
}
