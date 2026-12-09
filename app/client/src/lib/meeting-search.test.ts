import { describe, expect, it } from 'vitest';

import type { TagListFile } from './artifacts';
import type { ReprocessState } from './dashboard';
import type { MeetingListEntry } from './library';
import {
  filterFromParams,
  filterMeetings,
  filterToParams,
  NO_FILTER,
  queryWords,
  suggestions,
  type MeetingFilter,
} from './meeting-search';

const tagList: TagListFile = {
  tags: [
    { id: 't-work', name: 'Work', tier: 'context', description: '' },
    { id: 't-hiring', name: 'Hiring', tier: 'topic', description: '' },
  ],
};

const meeting = (
  id: string,
  title: string,
  over: { summary?: string; tags?: string[]; attendees?: string[] } = {}
): MeetingListEntry => ({
  id,
  manifest: {
    meetingID: id,
    title,
    startedAt: '2026-09-01T09:00:00Z',
    duration: 600,
    ...(over.attendees ? { attendeeNames: over.attendees } : {}),
  },
  summary:
    over.summary === undefined
      ? null
      : { meetingID: id, text: over.summary, generatedAt: '', transcriptFingerprint: '' },
  tags: over.tags
    ? { applied: over.tags.map((tagID) => ({ tagID, origin: 'auto' })), taggerVersion: 3 }
    : null,
});

const all = [
  meeting('a', 'Team standup', { summary: 'Priya finished the export path.', tags: ['t-work'] }),
  meeting('b', 'Interview: backend engineer', {
    tags: ['t-work', 't-hiring'],
    attendees: ['Sam Rivera'],
  }),
  meeting('c', 'Résumé review'),
];
const ids = (query: string, over: Partial<MeetingFilter> = {}) =>
  filterMeetings(all, { ...NO_FILTER, query, ...over }, tagList).map((m) => m.id);

describe('filterMeetings', () => {
  it('an empty query keeps every meeting, in order', () => {
    expect(ids('')).toEqual(['a', 'b', 'c']);
    expect(ids('   ')).toEqual(['a', 'b', 'c']);
  });

  it('finds by title, summary, tag name and attendee, ignoring case', () => {
    expect(ids('STANDUP')).toEqual(['a']);
    expect(ids('export')).toEqual(['a']);
    expect(ids('hiring')).toEqual(['b']);
    expect(ids('work')).toEqual(['a', 'b']);
    expect(ids('rivera')).toEqual(['b']);
  });

  it('needs every word, in any order and across fields', () => {
    expect(ids('work priya')).toEqual(['a']);
    expect(ids('engineer sam')).toEqual(['b']);
    expect(ids('priya hiring')).toEqual([]);
  });

  it('ignores accents both ways', () => {
    expect(ids('resume')).toEqual(['c']);
    expect(ids('résumé')).toEqual(['c']);
    expect(queryWords('  Café  Olé ')).toEqual(['cafe', 'ole']);
  });
});

describe('filterMeetings with picks', () => {
  it('needs every picked tag and attendee, as well as the words', () => {
    expect(ids('', { tags: ['t-work'] })).toEqual(['a', 'b']);
    expect(ids('', { tags: ['t-work', 't-hiring'] })).toEqual(['b']);
    expect(ids('', { attendees: ['sam rivera'] })).toEqual(['b']);
    expect(ids('priya', { tags: ['t-hiring'] })).toEqual([]);
    expect(ids('engineer', { tags: ['t-work'], attendees: ['Sam Rivera'] })).toEqual(['b']);
  });
});

describe('the filter in the address', () => {
  it('round-trips, repeating tag and attendee', () => {
    const filter: MeetingFilter = {
      query: 'budget',
      tags: ['t1', 't2'],
      attendees: ['Sam Rivera'],
      reprocess: ['failed', 'waiting'],
    };
    const params = filterToParams(filter);
    expect(params.toString()).toBe(
      'q=budget&tag=t1&tag=t2&attendee=Sam+Rivera&reprocess=failed&reprocess=waiting'
    );
    expect(filterFromParams(params)).toEqual(filter);
    expect(filterToParams(NO_FILTER).toString()).toBe('');
    // A state the app doesn't know is dropped, not kept as a filter matching nothing.
    expect(filterFromParams(new URLSearchParams('reprocess=bogus')).reprocess).toEqual([]);
  });
});

describe('suggestions', () => {
  const people = [
    ...all,
    meeting('d', 'Sync', { attendees: ['Sam Rivera', 'Priya Shah'], tags: ['t-work'] }),
    meeting('e', 'Sync 2', { attendees: ['Priya Shah'] }),
  ];
  const labels = (
    text: string,
    filter: MeetingFilter = NO_FILTER,
    reprocessing = new Map<string, ReprocessState>()
  ) =>
    suggestions(people, tagList, text, filter, reprocessing).map((s) =>
      s.kind === 'tag'
        ? `${s.tier}:${s.tag.name}`
        : s.kind === 'attendee'
          ? `attendee:${s.name}:${s.meetings}`
          : `reprocess:${s.state}:${s.meetings}`
    );

  it('with no text, offers every tag some meeting has, by tier', () => {
    expect(labels('')).toEqual(['context:Work', 'topic:Hiring']);
  });

  it('with text, offers matching tags, then attendees by how many meetings they were in', () => {
    expect(labels('i')).toEqual(['topic:Hiring', 'attendee:Priya Shah:2', 'attendee:Sam Rivera:2']);
    expect(labels('hir')).toEqual(['topic:Hiring']);
    expect(labels('PRIYA')).toEqual(['attendee:Priya Shah:2']);
  });

  it('leaves out what is already picked', () => {
    expect(labels('', { ...NO_FILTER, tags: ['t-work'] })).toEqual(['topic:Hiring']);
    expect(labels('priya', { ...NO_FILTER, attendees: ['priya shah'] })).toEqual([]);
  });
});

describe('reprocessing in the search', () => {
  const states = new Map<string, ReprocessState>([
    ['a', 'failed'],
    ['b', 'running'],
    ['c', 'failed'],
  ]);

  it('filters to meetings in any picked state', () => {
    const inStates = (reprocess: ReprocessState[]) =>
      filterMeetings(all, { ...NO_FILTER, reprocess }, tagList, states).map((m) => m.id);
    expect(inStates(['failed'])).toEqual(['a', 'c']);
    expect(inStates(['failed', 'running'])).toEqual(['a', 'b', 'c']);
    expect(inStates(['waiting'])).toEqual([]);
  });

  it('offers the states some meeting is in, with how many, and finds them by word', () => {
    const offered = (text: string) =>
      suggestions(all, tagList, text, NO_FILTER, states)
        .filter((s) => s.kind === 'reprocess')
        .map((s) => (s.kind === 'reprocess' ? `${s.state}:${s.meetings}` : ''));
    expect(offered('')).toEqual(['running:1', 'failed:2']);
    expect(offered('fail')).toEqual(['failed:2']);
    expect(offered('reprocess')).toEqual(['running:1', 'failed:2']);
    expect(offered('in progress')).toEqual(['running:1']);
  });
});
