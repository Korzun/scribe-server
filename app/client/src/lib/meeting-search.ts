import { tierOf, type Tag, type TagListFile, type TagTier } from './artifacts';
import type { ReprocessState } from './dashboard';
import type { MeetingListEntry } from './library';

/**
 * What the Meetings list is narrowed to: typed words, plus tags, attendees
 * and reprocessing states picked from the search's suggestions, each a chip.
 * Every part must match; several reprocessing states match any of them, since
 * a meeting is in one at a time.
 */
export type MeetingFilter = {
  query: string;
  /** Tag ids. */
  tags: string[];
  /** Attendee names, as a manifest has them. */
  attendees: string[];
  /** Where a meeting's reprocessing stands. */
  reprocess: ReprocessState[];
};

export const NO_FILTER: MeetingFilter = { query: '', tags: [], attendees: [], reprocess: [] };

export const isFiltering = (filter: MeetingFilter) =>
  queryWords(filter.query).length > 0 ||
  filter.tags.length > 0 ||
  filter.attendees.length > 0 ||
  filter.reprocess.length > 0;

/** The filter in the address: `?q=…&tag=…&attendee=…&reprocess=…`, so going back to the list keeps it. */
export function filterFromParams(params: URLSearchParams): MeetingFilter {
  return {
    query: params.get('q') ?? '',
    tags: params.getAll('tag'),
    attendees: params.getAll('attendee'),
    reprocess: params.getAll('reprocess').filter(isReprocessState),
  };
}

export function filterToParams(filter: MeetingFilter): URLSearchParams {
  const params = new URLSearchParams();
  if (filter.query !== '') params.set('q', filter.query);
  for (const tag of filter.tags) params.append('tag', tag);
  for (const name of filter.attendees) params.append('attendee', name);
  for (const state of filter.reprocess) params.append('reprocess', state);
  return params;
}

export const REPROCESS_STATES: ReprocessState[] = ['waiting', 'running', 'failed'];

const isReprocessState = (value: string): value is ReprocessState =>
  (REPROCESS_STATES as string[]).includes(value);

/** Lower case, accents dropped, so "resume" finds "Résumé". */
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** The words of a query; an empty query has none. */
export const queryWords = (query: string): string[] => fold(query).split(/\s+/).filter(Boolean);

/** Everything a meeting can be found by: title, summary, tag names, attendees. */
function haystack(meeting: MeetingListEntry, tagNames: Map<string, string>): string {
  const tags = (meeting.tags?.applied ?? []).map((a) => tagNames.get(a.tagID) ?? '');
  return fold(
    [
      meeting.manifest.title,
      meeting.summary?.text ?? '',
      ...tags,
      ...(meeting.manifest.attendeeNames ?? []),
    ].join('\n')
  );
}

const attendeesOf = (meeting: MeetingListEntry) =>
  new Set((meeting.manifest.attendeeNames ?? []).map(fold));

/**
 * The meetings matching a filter: every typed word appears somewhere in a
 * meeting's title, summary, tag names or attendees (any order, ignoring case
 * and accents), it has every picked tag and attendee, and its reprocessing
 * (from `reprocessing`, each meeting's state by id) is one of those picked.
 * Order is kept; no filter matches everything.
 */
export function filterMeetings(
  meetings: MeetingListEntry[],
  filter: MeetingFilter,
  tagList: TagListFile,
  reprocessing: ReadonlyMap<string, ReprocessState> = new Map()
): MeetingListEntry[] {
  if (!isFiltering(filter)) return meetings;
  const words = queryWords(filter.query);
  const tagNames = new Map(tagList.tags.map((t: Tag) => [t.id, t.name]));
  const people = filter.attendees.map(fold);
  return meetings.filter((m) => {
    const applied = new Set((m.tags?.applied ?? []).map((a) => a.tagID));
    if (!filter.tags.every((id) => applied.has(id))) return false;
    if (filter.reprocess.length > 0) {
      const state = reprocessing.get(m.id);
      if (state === undefined || !filter.reprocess.includes(state)) return false;
    }
    if (people.length > 0) {
      const present = attendeesOf(m);
      if (!people.every((p) => present.has(p))) return false;
    }
    if (words.length === 0) return true;
    const text = haystack(m, tagNames);
    return words.every((w) => text.includes(w));
  });
}

/** A suggestion the search offers: picking it adds a filter chip. */
export type Suggestion =
  | { kind: 'tag'; tier: TagTier; tag: Tag }
  | { kind: 'attendee'; name: string; meetings: number }
  | { kind: 'reprocess'; state: ReprocessState; meetings: number };

/** A reprocessing state as its filter reads: "Reprocessing" then this. */
export const REPROCESS_FILTER_LABEL: Record<ReprocessState, string> = {
  waiting: 'Waiting',
  running: 'Running',
  failed: 'Failed',
};

/** Other words a reprocessing state is found by. */
const REPROCESS_WORDS: Record<ReprocessState, string> = {
  waiting: 'reprocessing waiting queued',
  running: 'reprocessing running in progress',
  failed: 'reprocessing failed error',
};

export const TIER_LABEL: Record<TagTier, string> = {
  context: 'Context',
  format: 'Format',
  topic: 'Topic',
};

/** How many suggestions of each kind show for typed text. */
export const SUGGESTIONS_PER_KIND = 6;

/**
 * What to offer for the text in the field: with no text, every tag not yet
 * picked (Context, Format, Topic); with text, the tags and attendees whose
 * name contains it, most-used attendees first. The reprocessing states some
 * meeting is in come after the tags, either way. Only what some meeting has
 * is offered, so a pick never empties the list by itself.
 */
export function suggestions(
  meetings: MeetingListEntry[],
  tagList: TagListFile,
  text: string,
  filter: MeetingFilter,
  reprocessing: ReadonlyMap<string, ReprocessState> = new Map()
): Suggestion[] {
  const typed = fold(text.trim());
  const used = new Set(meetings.flatMap((m) => (m.tags?.applied ?? []).map((a) => a.tagID)));
  const tiers: TagTier[] = ['context', 'format', 'topic'];
  const tags = tiers.flatMap((tier) =>
    tagList.tags
      .filter(
        (t) =>
          tierOf(t) === tier &&
          used.has(t.id) &&
          !filter.tags.includes(t.id) &&
          (typed === '' || fold(t.name).includes(typed))
      )
      .slice(0, typed === '' ? undefined : SUGGESTIONS_PER_KIND)
      .map((tag): Suggestion => ({ kind: 'tag', tier, tag }))
  );
  const inState = new Map<ReprocessState, number>();
  for (const state of reprocessing.values()) inState.set(state, (inState.get(state) ?? 0) + 1);
  const reprocess = REPROCESS_STATES.filter(
    (state) =>
      inState.has(state) &&
      !filter.reprocess.includes(state) &&
      (typed === '' || REPROCESS_WORDS[state].includes(typed))
  ).map((state): Suggestion => ({ kind: 'reprocess', state, meetings: inState.get(state) ?? 0 }));
  if (typed === '') return [...tags, ...reprocess];

  const counts = new Map<string, { name: string; meetings: number }>();
  for (const m of meetings) {
    for (const name of new Set(m.manifest.attendeeNames ?? [])) {
      const key = fold(name);
      const seen = counts.get(key);
      if (seen) seen.meetings += 1;
      else counts.set(key, { name, meetings: 1 });
    }
  }
  const picked = new Set(filter.attendees.map(fold));
  const attendees = [...counts.entries()]
    .filter(([key]) => key.includes(typed) && !picked.has(key))
    .sort(([, a], [, b]) => b.meetings - a.meetings || a.name.localeCompare(b.name))
    .slice(0, SUGGESTIONS_PER_KIND)
    .map(([, { name, meetings: n }]): Suggestion => ({ kind: 'attendee', name, meetings: n }));
  return [...tags, ...reprocess, ...attendees];
}
