import { describe, expect, it } from 'vitest';

import type { SpeakerInfo, SpeakerRef, Transcript, Utterance } from './artifacts';
import {
  durationLabel,
  positionAt,
  screenWindows,
  segmentAt,
  segments,
  speakerTimelines,
  windowOf,
  windows,
  type Range,
  type TimelineSegment,
} from './timeline-rendering';
import { renderTranscript, type DisplayedUtterance } from './transcript-rendering';

// Ported from Scribe's TimelineRenderingTests.swift: the same inputs, the same
// expectations, so the browser's timeline matches the Mac's.

const room1: SpeakerRef = { stream: 'microphone', cluster: '0' };
const remote1: SpeakerRef = { stream: 'system', cluster: '1' };
const roster: SpeakerInfo[] = [
  { ref: room1, label: 'Room 1' },
  { ref: remote1, label: 'Remote 1' },
];

const utterance = (ref: SpeakerRef, start: number, end: number): Utterance => ({
  start,
  end,
  speaker: ref,
  text: '…',
  speakerConfidence: 0.9,
  textConfidence: 0.9,
  overlapped: false,
  tokens: [],
});

const displayed = (utterances: Utterance[]): DisplayedUtterance[] =>
  renderTranscript({ meetingID: 'meeting', speakers: roster, utterances });

const expectRange = (actual: Range | null, lower: number, upper: number) => {
  expect(actual).not.toBeNull();
  expect(actual!.lower).toBeCloseTo(lower, 9);
  expect(actual!.upper).toBeCloseTo(upper, 9);
};

const expectRanges = (actual: Range[], expected: Array<[number, number]>) => {
  expect(actual.length).toBe(expected.length);
  expected.forEach(([lower, upper], i) => expectRange(actual[i]!, lower, upper));
};

describe('segments', () => {
  it('segments divide the meeting proportionally', () => {
    const s = segments(displayed([utterance(room1, 0, 10), utterance(remote1, 10, 40)]));

    expect(s.length).toBe(2);
    expect(s[0]!.startFraction).toBe(0);
    expect(s[0]!.endFraction).toBeCloseTo(0.25, 9);
    expect(s[1]!.startFraction).toBeCloseTo(0.25, 9);
    expect(s[1]!.endFraction).toBeCloseTo(1.0, 9);
  });

  it('segments keep the transcripts speaker indices', () => {
    // The timeline's colours must be the transcript's colours, so the index
    // comes from the same first-appearance order — not recomputed.
    const s = segments(
      displayed([utterance(room1, 0, 5), utterance(remote1, 5, 10), utterance(room1, 10, 20)])
    );

    expect(s.map((x) => x.speakerIndex)).toEqual([0, 1, 0]);
  });

  it('silence between utterances stays unpainted', () => {
    const s = segments(displayed([utterance(room1, 0, 10), utterance(room1, 30, 40)]));

    expect(s[0]!.endFraction).toBeCloseTo(0.25, 9);
    expect(s[1]!.startFraction).toBeCloseTo(0.75, 9);
  });

  it('an empty transcript has no timeline', () => {
    expect(segments([])).toEqual([]);
  });

  it('a zero length transcript has no timeline rather than dividing by zero', () => {
    const s = segments(displayed([utterance(room1, 0, 0)]));

    expect(s).toEqual([]);
  });

  it('a short overlapping row paints under the turn it sits inside', () => {
    // A contained interjection too long to fold away as a backchannel, in a
    // turn with no tokens to split by: both stay rows, overlapping in time.
    // Segments draw in array order, so the longer turn must come later:
    // painted on top, it keeps the block solid, the way the transcript reads.
    const s = segments(displayed([utterance(room1, 0, 40), utterance(remote1, 10, 13)]));

    expect(s.map((x) => x.id)).toEqual([1, 0]);
  });

  it('equal turns keep transcript order when nothing overlaps', () => {
    const s = segments(displayed([utterance(room1, 0, 10), utterance(remote1, 10, 20)]));

    expect(s.map((x) => x.id)).toEqual([0, 1]);
  });
});

/**
 * A turn, an interjection inside it, a silence, then a second turn — laid out
 * over 100 seconds so fractions read as seconds.
 */
const clickable = segments(
  displayed([utterance(room1, 10, 50), utterance(remote1, 20, 24), utterance(room1, 70, 100)])
);

describe('segmentAt', () => {
  it('a click during an interjection lands on the interjection', () => {
    // While the interjection is still going, it is the latest start that
    // covers the click, even though the turn spans the click too.
    expect(segmentAt(0.22, clickable)?.id).toBe(1);
    // Before the interjection began, the turn.
    expect(segmentAt(0.15, clickable)?.id).toBe(0);
    // In the second turn, the second turn — not the longest turn before it,
    // which draw order puts last.
    expect(segmentAt(0.8, clickable)?.id).toBe(2);
  });

  it('a click inside a turn after an interjection ended lands on the turn', () => {
    // The interjection started later but is over: the turn still covers the
    // click, and it is the turn the click is in.
    expect(segmentAt(0.3, clickable)?.id).toBe(0);
    expect(segmentAt(0.45, clickable)?.id).toBe(0);
  });

  it('a click in a silence lands on the turn before it', () => {
    const s = segments(displayed([utterance(room1, 0, 10), utterance(remote1, 30, 40)]));
    expect(segmentAt(0.5, s)?.id).toBe(0);
    // After a turn with an interjection inside it, the silence belongs to the
    // utterance that was last heard — the turn, which ended after the
    // interjection did, not the interjection that started later.
    expect(segmentAt(0.55, clickable)?.id).toBe(0);
    expect(segmentAt(0.6, clickable)?.id).toBe(0);
  });

  it('a click before the first turn lands on the first turn', () => {
    expect(segmentAt(0.05, clickable)?.id).toBe(0);
    expect(segmentAt(0.05, [])?.id).toBeUndefined();
  });

  it('the lane and the bar pick the same target whatever the order', () => {
    // The lanes and the bar hand over the same draw-ordered segments; the
    // pick must not depend on that order, so time order agrees with it at
    // every point along the bar.
    const byTime = [...clickable].sort((a, b) => a.startFraction - b.startFraction);
    for (let step = 0; step <= 100; step++) {
      const fraction = step / 100;
      expect(segmentAt(fraction, clickable)).toEqual(segmentAt(fraction, byTime));
    }
  });
});

describe('positionAt', () => {
  // Where inside the picked utterance a click fell, so the transcript can be
  // scrolled to that point of the row rather than its top: two clicks inside
  // one long turn must land in two places.
  it('a click inside a turn says how far through it it fell', () => {
    const during = positionAt(0.22, clickable)!;
    expect(during.segment.id).toBe(1);
    expect(during.within).toBeCloseTo(0.5, 9);
    // Inside the first turn, after its interjection: the turn, not the
    // interjection clamped to its end.
    const turn = positionAt(0.3, clickable)!;
    expect(turn.segment.id).toBe(0);
    expect(turn.within).toBeCloseTo(0.5, 9);
    const lateInTurn = positionAt(0.45, clickable)!;
    expect(lateInTurn.segment.id).toBe(0);
    expect(lateInTurn.within).toBeCloseTo(0.875, 9);
    const halfway = positionAt(0.85, clickable)!;
    expect(halfway.segment.id).toBe(2);
    expect(halfway.within).toBeCloseTo(0.5, 9);
    const later = positionAt(0.94, clickable)!;
    expect(later.segment.id).toBe(2);
    expect(later.within).toBeCloseTo(0.8, 9);
  });

  it('a click in a silence is at the end of the turn before it', () => {
    const gap = positionAt(0.55, clickable)!;
    expect(gap.segment.id).toBe(0);
    expect(gap.within).toBe(1);
  });

  it('a click before the first turn is at its start', () => {
    const early = positionAt(0.05, clickable)!;
    expect(early.segment.id).toBe(0);
    expect(early.within).toBe(0);
    expect(positionAt(0.05, [])).toBeNull();
  });

  it('a zero length turn is at its start rather than dividing by zero', () => {
    const s: TimelineSegment[] = [
      { id: 0, startFraction: 0, endFraction: 0.4, speakerIndex: 0 },
      { id: 1, startFraction: 0.5, endFraction: 0.5, speakerIndex: 1 },
    ];
    const point = positionAt(0.7, s)!;
    expect(point.segment.id).toBe(1);
    expect(point.within).toBe(0);
  });
});

describe('windowOf', () => {
  it('the window interpolates within a long utterance', () => {
    // One monologue fills many screens of text. Scrolling through its middle
    // must move the window through the middle of its time span — not pin the
    // window over the whole block until the next row arrives.
    const rows = displayed([utterance(room1, 0, 40)]);

    expectRange(windowOf(rows, 0, 0.25, 0, 0.75), 0.25, 0.75);
  });

  it('the window spans from within the top row to within the bottom row', () => {
    const rows = displayed([utterance(room1, 0, 10), utterance(remote1, 10, 40)]);

    // Halfway through the first utterance (5s) to halfway through the second
    // (25s), over a 40s span.
    expectRange(windowOf(rows, 0, 0.5, 1, 0.5), 0.125, 0.625);
  });

  it('the window clamps runaway progress and survives bad IDs', () => {
    const rows = displayed([utterance(room1, 0, 10)]);

    expectRange(windowOf(rows, 0, -3, 0, 7), 0.0, 1.0);
    expect(windowOf(rows, -1, 0, 9, 1)).toBeNull();
    expect(windowOf([], 0, 0, 0, 1)).toBeNull();
  });
});

describe('windows', () => {
  it('overlapping visible slices merge into one window', () => {
    const rows = displayed([utterance(room1, 0, 10), utterance(remote1, 10, 40)]);

    // Half the first row scrolled off the top; half the second is below the
    // fold. 5s → 0.125, 25s → 0.625: contiguous, so one window.
    const w = windows(rows, [
      { id: 0, top: 0.5, bottom: 1 },
      { id: 1, top: 0, bottom: 0.5 },
    ]);

    expectRanges(w, [[0.125, 0.625]]);
  });

  it('time disjoint visible rows highlight separately rather than bridging', () => {
    // A turn that outlived an interruption reaches far right; the rows after
    // it sit back left. Bridging them into one window is what made the cursor
    // snap when the long row left the screen — its own region must collapse
    // to a point and vanish alone, leaving the others untouched.
    const rows = displayed([
      utterance(room1, 0, 8),
      utterance(remote1, 32, 40),
      utterance(room1, 12, 16),
    ]);

    const w = windows(rows, [
      { id: 0, top: 0, bottom: 1 },
      { id: 1, top: 0, bottom: 1 },
      { id: 2, top: 0, bottom: 1 },
    ]);

    expectRanges(w, [
      [0.0, 0.2],
      [0.3, 0.4],
      [0.8, 1.0],
    ]);
  });

  it('an exiting rows region collapses to its end point', () => {
    const rows = displayed([utterance(room1, 0, 8), utterance(remote1, 32, 40)]);

    // The long row's last line is at the viewport's top edge: its slice has
    // collapsed to its own end, a zero-width region about to vanish —
    // nothing else moved.
    const w = windows(rows, [
      { id: 0, top: 0, bottom: 1 },
      { id: 1, top: 1, bottom: 1 },
    ]);

    expectRanges(w, [
      [0.0, 0.2],
      [1.0, 1.0],
    ]);
  });

  it('nearby regions fuse when the gap is too small to read', () => {
    const rows = displayed([
      utterance(room1, 0, 8),
      utterance(remote1, 10, 16),
      utterance(room1, 32, 40),
    ]);

    // Gaps: 0.2→0.25 (0.05) and 0.4→0.8 (0.4). With a tolerance of 0.06 the
    // first pair fuses; the far region stays its own.
    const w = windows(
      rows,
      [
        { id: 0, top: 0, bottom: 1 },
        { id: 1, top: 0, bottom: 1 },
        { id: 2, top: 0, bottom: 1 },
      ],
      0.06
    );

    expectRanges(w, [
      [0.0, 0.4],
      [0.8, 1.0],
    ]);
  });

  it('slim outlying regions drop while the main region survives', () => {
    const rows = displayed([utterance(room1, 0, 20), utterance(remote1, 38, 40)]);

    // The far sliver (0.95…1.0 clipped to its last tenth: width 0.005) is
    // real but unreadable; the wide region carries the meaning.
    const w = windows(
      rows,
      [
        { id: 0, top: 0, bottom: 1 },
        { id: 1, top: 0.9, bottom: 1 },
      ],
      0,
      0.02
    );

    expectRanges(w, [[0.0, 0.5]]);
  });

  it('the widest region survives even when it is narrow', () => {
    const rows = displayed([utterance(room1, 0, 100)]);

    // A dense exchange can put only a sliver of the meeting on screen; the
    // cursor must not vanish for being honest about that.
    const w = windows(rows, [{ id: 0, top: 0.5, bottom: 0.51 }], 0, 0.02);

    expect(w.length).toBe(1);
  });

  it('the windows ignore unknown rows and survive emptiness', () => {
    const rows = displayed([utterance(room1, 0, 10)]);

    expect(windows(rows, [])).toEqual([]);
    expect(windows(rows, [{ id: 7, top: 0, bottom: 1 }])).toEqual([]);
  });
});

describe('speakerTimelines', () => {
  it('speaker timelines tally talk time share and order loudest first', () => {
    const lanes = speakerTimelines({
      meetingID: 'meeting',
      speakers: roster,
      utterances: [utterance(room1, 0, 10), utterance(remote1, 10, 20), utterance(room1, 20, 30)],
    });

    expect(lanes.length).toBe(2);
    expect(lanes[0]!.name).toBe('Room 1');
    expect(lanes[0]!.talkSeconds).toBe(20);
    expect(lanes[0]!.talkShare).toBeCloseTo(2 / 3, 4);
    // Colour identity survives the loudest-first reordering: Room 1 spoke
    // first, so it keeps index 0 wherever it sorts.
    expect(lanes[0]!.speakerIndex).toBe(0);
    expect(lanes[1]!.name).toBe('Remote 1');
    expect(lanes[1]!.talkSeconds).toBe(10);
    expect(lanes[1]!.talkShare).toBeCloseTo(1 / 3, 4);
    expect(lanes[1]!.speakerIndex).toBe(1);
  });

  it('speaker timeline segments are fractions of the meeting span', () => {
    const t: Transcript = {
      meetingID: 'meeting',
      speakers: [{ ref: room1, label: 'Room 1' }],
      utterances: [utterance(room1, 0, 10), utterance(room1, 30, 40)],
    };
    const lanes = speakerTimelines(t);

    expectRanges(lanes[0]!.segments, [
      [0.0, 0.25],
      [0.75, 1.0],
    ]);
  });

  it('an empty transcript has no speaker timelines', () => {
    const lanes = speakerTimelines({ meetingID: 'meeting', speakers: [], utterances: [] });

    expect(lanes).toEqual([]);
  });
});

describe('durationLabel', () => {
  it('the duration label reads like the mock', () => {
    expect(durationLabel(935)).toBe('15min 35sec');
    expect(durationLabel(35)).toBe('35sec');
    expect(durationLabel(3725)).toBe('1hr 2min 5sec');
    expect(durationLabel(3600)).toBe('1hr');
  });
});

describe('screenWindows', () => {
  // Three lines with silence between them: 0–10, 30–40, 100–110 (of 110).
  const rows = [
    { id: 0, startSeconds: 0, endSeconds: 10 },
    { id: 1, startSeconds: 30, endSeconds: 40 },
    { id: 2, startSeconds: 100, endSeconds: 110 },
  ] as unknown as Parameters<typeof screenWindows>[0];

  it('covers the silence between lines on screen as one window', () => {
    const got = screenWindows(rows, [
      { id: 0, top: 0, bottom: 1 },
      { id: 1, top: 0, bottom: 1 },
    ]);
    expect(got).toHaveLength(1);
    expect(got[0]!.lower).toBeCloseTo(0, 9);
    expect(got[0]!.upper).toBeCloseTo(100 / 110, 9);
  });

  it('moves continuously through the quiet after a line', () => {
    // Halfway down line 0's box (its words and the gap to line 1): 15 s in.
    const got = screenWindows(rows, [
      { id: 0, top: 0.5, bottom: 1 },
      { id: 1, top: 0, bottom: 0.5 },
    ]);
    expect(got[0]!.lower).toBeCloseTo(15 / 110, 9);
    expect(got[0]!.upper).toBeCloseTo(65 / 110, 9);
  });

  it('keeps an overlapping line to its own span', () => {
    const overlapping = [
      { id: 0, startSeconds: 0, endSeconds: 50 },
      { id: 1, startSeconds: 20, endSeconds: 30 },
    ] as unknown as Parameters<typeof screenWindows>[0];
    const got = screenWindows(overlapping, [{ id: 0, top: 0, bottom: 1 }]);
    expect(got[0]!.upper).toBeCloseTo(1, 9);
  });
});
