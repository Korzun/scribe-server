import { api } from './api';

/** One write by a Mac, as the vault's change log has it. */
export type DeviceChange = {
  seq: number;
  /** Null for a library blob: the tag list, a voice. */
  meetingId: string | null;
  kind: string;
  revision: number;
  size: number | null;
  deleted: boolean;
  at: number;
};

/** A reprocessing job the Mac held when it finished or lapsed. */
export type DeviceJob = {
  id: string;
  meetingId: string;
  outcome: string | null;
  finishedAt: number;
};

type ActivityPage = { changes: DeviceChange[]; jobs: DeviceJob[]; nextCursor: number | null };

export const ACTIVITY_PAGE = 200;

/** One page of a Mac's writes over the last 90 days, newest first. */
export const loadDeviceActivity = (deviceId: string, before: number | null) => {
  const params = new URLSearchParams({ limit: String(ACTIVITY_PAGE) });
  if (before !== null) params.set('before', String(before));
  return api<ActivityPage>(`/api/v1/devices/${encodeURIComponent(deviceId)}/activity?${params}`);
};

/** What an entry says the Mac did. */
export type EntryKind = 'added' | 'updated' | 'audio' | 'deleted' | 'library' | 'reprocessed';

/** One line of a Mac's log: a meeting's writes from one moment, or a job it ran. */
export type DeviceEntry = {
  key: string;
  /** Its newest write, or when the job finished. */
  at: number;
  kind: EntryKind;
  meetingId: string | null;
  /** Newest first; none for a job. */
  writes: DeviceChange[];
  /** A job's outcome: `ok`, `failed` or `lapsed`. */
  outcome?: string | null;
};

/**
 * How far apart two writes to the same meeting can be and still be one
 * entry: recording a meeting writes up to ten kinds within seconds.
 */
export const FOLD_GAP_MS = 2 * 60 * 1000;

const AUDIO_KINDS = new Set(['audio-mic', 'audio-system']);

function kindOf(meetingId: string | null, writes: DeviceChange[]): EntryKind {
  if (meetingId === null) return 'library';
  if (writes.some((w) => w.deleted)) return 'deleted';
  if (writes.some((w) => w.kind === 'manifest' && w.revision === 1)) return 'added';
  if (writes.every((w) => AUDIO_KINDS.has(w.kind))) return 'audio';
  return 'updated';
}

/**
 * Newest-first change rows folded into entries: a run of writes to the same
 * meeting (or to the library), each within `FOLD_GAP_MS` of the next, is one
 * entry; jobs are entries of their own. Entries come back newest first.
 */
export function foldActivity(changes: DeviceChange[], jobs: DeviceJob[]): DeviceEntry[] {
  const entries: DeviceEntry[] = [];
  let open: DeviceEntry | null = null;
  for (const change of changes) {
    const last = open?.writes[open.writes.length - 1];
    if (
      open !== null &&
      last !== undefined &&
      open.meetingId === change.meetingId &&
      last.at - change.at <= FOLD_GAP_MS
    ) {
      open.writes.push(change);
    } else {
      open = {
        key: `c${change.seq}`,
        at: change.at,
        kind: 'updated',
        meetingId: change.meetingId,
        writes: [change],
      };
      entries.push(open);
    }
  }
  for (const entry of entries) entry.kind = kindOf(entry.meetingId, entry.writes);
  for (const job of jobs) {
    entries.push({
      key: `j${job.id}`,
      at: job.finishedAt,
      kind: 'reprocessed',
      meetingId: job.meetingId,
      writes: [],
      outcome: job.outcome,
    });
  }
  return entries.sort((a, b) => b.at - a.at);
}

/** A kind of meeting file, as a person would name it. */
export function kindLabel(kind: string): string {
  switch (kind) {
    case 'manifest':
      return 'details';
    case 'transcript':
      return 'transcript';
    case 'diarization':
      return 'speakers';
    case 'labels':
      return 'speaker names';
    case 'inferences':
      return 'speaker guesses';
    case 'summary':
      return 'summary';
    case 'tags':
      return 'tags';
    case 'markdown':
      return 'notes';
    case 'audio-mic':
      return 'microphone audio';
    case 'audio-system':
      return 'system audio';
    case 'tag-list':
      return 'tag list';
    default:
      return kind.startsWith('voice/') ? 'voice' : kind;
  }
}

/** The labels of the kinds written, once each, in the order they were written. */
const labels = (writes: DeviceChange[]) => [
  ...new Set([...writes].reverse().map((w) => kindLabel(w.kind))),
];

/** What one library write touched: "the tag list", "a voice", "3 voices". */
function libraryTargets(writes: DeviceChange[]): string {
  const voices = new Set(writes.filter((w) => w.kind.startsWith('voice/')).map((w) => w.kind));
  const parts: string[] = [];
  if (writes.some((w) => w.kind === 'tag-list')) parts.push('the tag list');
  if (voices.size === 1) parts.push('a voice');
  else if (voices.size > 1) parts.push(`${voices.size} voices`);
  return parts.length > 0 ? parts.join(' and ') : 'the library';
}

/**
 * The entry in words: `Added “Weekly sync”`, `Updated “Weekly sync”: tags,
 * summary`. `title` is the meeting's, or null when it can no longer be read
 * (deleted and purged since, or the library is locked).
 */
export function describeEntry(entry: DeviceEntry, title: string | null): string {
  const meeting = title === null ? 'a meeting' : `“${title}”`;
  switch (entry.kind) {
    case 'added':
      return `Added ${meeting}`;
    case 'audio':
      return `Uploaded audio for ${meeting}`;
    case 'deleted':
      return `Deleted ${meeting}`;
    case 'reprocessed':
      return `Reprocessed ${meeting}`;
    case 'library':
      return `${entry.writes.every((w) => w.deleted) ? 'Removed' : 'Updated'} ${libraryTargets(entry.writes)}`;
    case 'updated':
      return `Updated ${meeting}: ${labels(entry.writes).join(', ')}`;
  }
}

/** The bytes an entry wrote, summed; null when none were sized. */
export function entrySize(entry: DeviceEntry): number | null {
  const sized = entry.writes.filter((w) => w.size !== null);
  return sized.length === 0 ? null : sized.reduce((sum, w) => sum + (w.size ?? 0), 0);
}
