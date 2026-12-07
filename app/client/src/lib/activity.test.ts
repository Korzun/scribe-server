import { describe, expect, it } from 'vitest';

import { describeCall, meetingLink, openCall, type Call, type CallDetails } from './activity';
import { toBase64 } from './bytes';
import { assistantCallAad, seal } from './seal';
import { bySession, dayHeading, sessionHeading } from './sessions';

const library = { libraryId: 'lib', libraryKey: new Uint8Array(32).fill(7) };

const call = (
  tool: string,
  details: Partial<CallDetails> | null,
  outcome: Call['outcome'] = 'ok'
): Call => ({
  id: 'c1',
  at: 0,
  tool,
  outcome,
  durationMs: 12,
  details:
    details === null ? null : { arguments: {}, returned: [], counts: { meetings: 0 }, ...details },
});

describe('describeCall', () => {
  it('a search: what was asked, with its limits, and what came back', () => {
    expect(
      describeCall(
        call('search_transcripts', {
          arguments: { query: 'budget', speaker: 'Priya', tags: ['Work'] },
          counts: { meetings: 3, hits: 12 },
        })
      )
    ).toBe('Searched for “budget” said by Priya tagged Work: 12 hits in 3 meetings');
    expect(
      describeCall(
        call('search_transcripts', { arguments: { query: 'x' }, counts: { meetings: 0, hits: 0 } })
      )
    ).toBe('Searched for “x”: no hits');
    expect(describeCall(call('search_transcripts', { arguments: { query: 'x' } }, 'error'))).toBe(
      'Searched for “x”'
    );
  });

  it('a list of meetings, with a title filter and dates', () => {
    const text = describeCall(
      call('list_meetings', {
        arguments: { title_contains: 'sync', from: '2026-11-01' },
        counts: { meetings: 1 },
      })
    );
    expect(text).toMatch(/^Listed meetings titled “sync” from .+: 1 meeting$/);
  });

  it('a transcript read names the meeting and its lines', () => {
    const returned = [{ meetingId: 'm', title: 'Weekly sync' }];
    expect(
      describeCall(
        call('get_transcript', {
          returned,
          counts: { meetings: 1 },
          lines: { first: 0, last: 120 },
        })
      )
    ).toBe('Read “Weekly sync”, lines 0–120');
    expect(
      describeCall(
        call('get_transcript', { returned, counts: { meetings: 1 }, lines: { first: 4, last: 4 } })
      )
    ).toBe('Read “Weekly sync”, line 4');
    expect(describeCall(call('get_transcript', {}, 'error'))).toBe('Read a transcript');
  });

  it('a meeting, the speakers, and a tool the vault does not have', () => {
    expect(
      describeCall(call('get_meeting', { returned: [{ meetingId: 'm', title: 'Retro' }] }))
    ).toBe('Opened “Retro”');
    expect(
      describeCall(
        call('list_speakers', {
          arguments: { name_contains: 'Sam' },
          counts: { meetings: 4, people: 1 },
        })
      )
    ).toBe('Looked up speakers named “Sam”: 1 person across 4 meetings');
    expect(describeCall(call('unknown', { requestedTool: 'delete_all' }, 'error'))).toBe(
      'Asked for a tool this vault doesn’t have, “delete_all”'
    );
  });

  it('without its details, says only which tool ran', () => {
    expect(describeCall(call('get_meeting', null))).toBe('Opened a meeting (details unavailable)');
  });
});

describe('openCall', () => {
  const sealedCall = async (id: string, aadId: string, details: CallDetails) => ({
    id,
    at: 1,
    tool: 'get_meeting',
    outcome: 'ok' as const,
    durationMs: 1,
    details: toBase64(
      await seal(
        library.libraryKey,
        new TextEncoder().encode(JSON.stringify(details)),
        assistantCallAad(library.libraryId, aadId)
      )
    ),
  });
  const details: CallDetails = {
    arguments: { meeting_id: 'm' },
    returned: [],
    counts: { meetings: 0 },
  };

  it('opens an entry sealed for its own id', async () => {
    expect((await openCall(library, await sealedCall('a', 'a', details))).details).toEqual(details);
  });

  it('keeps the plain columns of one sealed for another id, without details', async () => {
    const opened = await openCall(library, await sealedCall('a', 'b', details));
    expect(opened).toMatchObject({ id: 'a', tool: 'get_meeting', details: null });
  });
});

describe('days', () => {
  const now = new Date(2026, 11, 6, 15, 0);
  const at = (y: number, m: number, d: number, h = 9) => new Date(y, m, d, h).getTime();

  it('headings: Today, Yesterday, this week by weekday, then the date', () => {
    expect(dayHeading(at(2026, 11, 6), now, 'en-GB')).toBe('Today');
    expect(dayHeading(at(2026, 11, 5), now, 'en-GB')).toBe('Yesterday');
    expect(dayHeading(at(2026, 11, 2), now, 'en-GB')).toBe('Wednesday');
    expect(dayHeading(at(2026, 10, 29), now, 'en-GB')).toBe('29 November');
    expect(dayHeading(at(2025, 10, 29), now, 'en-GB')).toBe('29 November 2025');
  });

  it('groups newest-first calls into sessions split by a quiet quarter hour', () => {
    const minute = 60_000;
    const base = at(2026, 11, 6, 14);
    const calls = [0, 5, 18, 40, 41].map((m, i) => ({
      ...call('get_meeting', {}),
      id: String(i),
      at: base - m * minute,
    }));
    const sessions = bySession(calls, (c) => c.id);
    expect(sessions.map((s) => s.items.map((c) => c.id))).toEqual([
      ['0', '1', '2'],
      ['3', '4'],
    ]);
    expect(sessions[0]).toMatchObject({ key: '0', start: base - 18 * minute, end: base });
  });

  it('a session heading names the day and its span', () => {
    const start = new Date(2026, 11, 6, 14, 10).getTime();
    const end = new Date(2026, 11, 6, 14, 24).getTime();
    const one = { key: 'a', start, end: start, items: [] };
    expect(sessionHeading({ ...one, end }, now, 'en-GB')).toBe('Today, 14:10 – 14:24');
    expect(sessionHeading(one, now, 'en-GB')).toBe('Today, 14:10');
  });

  it('a returned meeting links to its first hit line', () => {
    expect(meetingLink({ meetingId: 'm', title: 'T', utterances: [7, 9] })).toEqual({
      id: 'm',
      utterance: 7,
    });
    expect(meetingLink({ meetingId: 'm', title: 'T' })).toEqual({ id: 'm', utterance: null });
  });
});
