import { describe, expect, it } from 'vitest';

import type { Manifest } from './artifacts';
import { durationLine, newestFirst, overrun, sections, startTime, when } from './meeting-list';

// Ported from Scribe's MeetingGroupingTests.swift and LibraryModel tests.
// Dates are local (the list groups by the browser's own calendar), so these
// pass in any time zone.

const date = (y: number, m: number, d: number, hour = 12) => new Date(y, m - 1, d, hour);
const meeting = (title: string, startedAt: Date) => ({
  id: title,
  manifest: {
    meetingID: title,
    title,
    startedAt: startedAt.toISOString(),
    duration: 600,
  } as Manifest,
});
const titles = (s: { meetings: Array<{ id: string }> }) => s.meetings.map((m) => m.id);
const at = (now: Date) => ({ now, locale: 'en-US' });

describe('sections', () => {
  it('meetings on the same day share one section, in the given order', () => {
    const s = sections(
      [meeting('later', date(2026, 9, 4, 16)), meeting('earlier', date(2026, 9, 4, 9))],
      at(date(2026, 9, 6))
    );
    expect(s).toHaveLength(1);
    expect(titles(s[0]!)).toEqual(['later', 'earlier']);
  });

  it('a day boundary splits sections', () => {
    const s = sections(
      [meeting('friday', date(2026, 9, 4)), meeting('thursday', date(2026, 9, 3))],
      at(date(2026, 9, 6))
    );
    expect(s.map(titles)).toEqual([['friday'], ['thursday']]);
  });

  it('today and yesterday are named, not dated', () => {
    const s = sections(
      [meeting('a', date(2026, 9, 6, 8)), meeting('b', date(2026, 9, 5))],
      at(date(2026, 9, 6))
    );
    expect(s.map((x) => x.title)).toEqual(['Today', 'Yesterday']);
  });

  it('within the last week the heading is just the weekday', () => {
    expect(sections([meeting('a', date(2026, 9, 4))], at(date(2026, 9, 6)))[0]!.title).toBe(
      'Friday'
    );
  });

  it('the week before the named weekdays is one Last Week section', () => {
    const s = sections(
      [
        meeting('a', date(2026, 8, 30)),
        meeting('b', date(2026, 8, 27)),
        meeting('c', date(2026, 8, 24)),
      ],
      at(date(2026, 9, 6))
    );
    expect(s.map((x) => x.title)).toEqual(['Last Week']);
    expect(titles(s[0]!)).toEqual(['a', 'b', 'c']);
  });

  it('named days leave the rows to the clock, and coarser sections do not', () => {
    const s = sections(
      [
        meeting('today', date(2026, 9, 6)),
        meeting('friday', date(2026, 9, 4)),
        meeting('last week', date(2026, 8, 30)),
        meeting('august', date(2026, 8, 20)),
        meeting('2025', date(2025, 3, 1)),
      ],
      at(date(2026, 9, 6))
    );
    expect(s.map((x) => x.rowsShowTheDay)).toEqual([false, false, true, true, true]);
  });

  it('earlier this year groups by month name alone', () => {
    const s = sections(
      [
        meeting('a', date(2026, 8, 23)),
        meeting('b', date(2026, 8, 2)),
        meeting('c', date(2026, 7, 31)),
        meeting('d', date(2026, 1, 1)),
      ],
      at(date(2026, 9, 6))
    );
    expect(s.map((x) => x.title)).toEqual(['August', 'July', 'January']);
    expect(titles(s[0]!)).toEqual(['a', 'b']);
  });

  it('the rest of the current month is its own month section', () => {
    expect(sections([meeting('a', date(2026, 9, 3))], at(date(2026, 9, 25)))[0]!.title).toBe(
      'September'
    );
  });

  it('earlier years are one section each', () => {
    const s = sections(
      [
        meeting('a', date(2025, 12, 31)),
        meeting('b', date(2025, 1, 1)),
        meeting('c', date(2024, 6, 15)),
      ],
      at(date(2026, 9, 6))
    );
    expect(s.map((x) => x.title)).toEqual(['2025', '2024']);
    expect(titles(s[0]!)).toEqual(['a', 'b']);
  });

  it('Last Week reaches back across New Year before the year takes over', () => {
    const s = sections(
      [meeting('a', date(2025, 12, 28)), meeting('b', date(2025, 12, 20))],
      at(date(2026, 1, 5))
    );
    expect(s.map((x) => x.title)).toEqual(['Last Week', '2025']);
  });

  it('section keys stay distinct across periods', () => {
    const s = sections(
      [
        meeting('today', date(2026, 9, 6)),
        meeting('friday', date(2026, 9, 4)),
        meeting('last week', date(2026, 8, 30)),
        meeting('august', date(2026, 8, 20)),
        meeting('january', date(2026, 1, 20)),
        meeting('2025', date(2025, 3, 1)),
      ],
      at(date(2026, 9, 6))
    );
    expect(new Set(s.map((x) => x.key)).size).toBe(s.length);
  });

  it('newestFirst sorts by when recording began', () => {
    const sorted = newestFirst([
      meeting('old', date(2026, 1, 1)),
      meeting('new', date(2026, 9, 1)),
    ]);
    expect(sorted.map((m) => m.id)).toEqual(['new', 'old']);
  });
});

describe('row wording', () => {
  const utc = { now: new Date(), locale: 'en-US', timeZone: 'UTC' };
  const booked: Manifest = {
    meetingID: 'm',
    title: 'Standup',
    startedAt: '2026-08-20T09:02:00Z',
    endedAt: '2026-08-20T09:42:00Z',
    duration: 2400,
    scheduledStart: '2026-08-20T09:00:00Z',
    scheduledEnd: '2026-08-20T09:30:00Z',
  };

  it('start time: the clock under a named day, else the date too; the booked start wins', () => {
    expect(startTime(booked, false, utc)).toBe('9:00 AM');
    expect(startTime(booked, true, utc)).toBe('Aug 20, 9:00 AM');
  });

  it('overrun is measured against the booked end, outside a two-minute quiet band', () => {
    expect(overrun(booked)).toBe('ran 12 min over');
    expect(overrun({ ...booked, endedAt: '2026-08-20T09:25:00Z' })).toBe('ended 5 min early');
    expect(overrun({ ...booked, endedAt: '2026-08-20T09:32:00Z' })).toBeNull();
    expect(overrun({ ...booked, endedAt: undefined })).toBeNull();
    expect(overrun({ ...booked, scheduledEnd: undefined })).toBeNull();
  });

  it('duration line: minutes, then the overrun', () => {
    expect(durationLine(booked)).toBe('40 min · ran 12 min over');
    expect(durationLine({ ...booked, scheduledEnd: undefined })).toBe('40 min');
  });

  it('duration line: then the speaker count, when the manifest has one', () => {
    expect(durationLine({ ...booked, speakerCount: 4 })).toBe(
      '40 min · ran 12 min over · 4 speakers'
    );
    expect(durationLine({ ...booked, scheduledEnd: undefined, speakerCount: 1 })).toBe(
      '40 min · 1 speaker'
    );
    // Not a count: left off rather than shown wrong.
    expect(durationLine({ ...booked, speakerCount: -1 })).toBe('40 min · ran 12 min over');
    expect(durationLine({ ...booked, speakerCount: '4' as unknown as number })).toBe(
      '40 min · ran 12 min over'
    );
  });

  it('when: the booked slot, else when recording began', () => {
    expect(when(booked, utc)).toBe('Thu, Aug 20, 9:00 AM–9:30 AM');
    expect(when({ ...booked, scheduledStart: undefined }, utc)).toBe('Thu, Aug 20, 9:02 AM');
  });
});
