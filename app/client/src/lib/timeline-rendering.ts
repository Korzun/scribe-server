/**
 * The meeting timeline's geometry, ported from Scribe's
 * `TimelineRendering.swift`: where each line sits on the bar, which line a
 * click lands on, which stretch of the meeting is on screen, and each
 * speaker's lane. Pure; every position is a fraction of the meeting, 0 to 1.
 */
import { sameRef, type SpeakerRef, type Transcript } from './artifacts';
import {
  firstAppearance,
  labelFor,
  speakerIndexOf,
  type DisplayedUtterance,
} from './transcript-rendering';

export type Range = { lower: number; upper: number };

/** One row's slot on the bar; `id` is the transcript row it depicts. */
export type TimelineSegment = {
  id: number;
  startFraction: number;
  endFraction: number;
  speakerIndex: number;
};

export type SpeakerTimeline = {
  ref: SpeakerRef;
  name: string;
  speakerIndex: number;
  talkSeconds: number;
  /** This speaker's slice of everyone's talk: shares sum to one. */
  talkShare: number;
  segments: Range[];
};

const spanOf = (rows: DisplayedUtterance[]) =>
  rows.reduce((max, r) => Math.max(max, r.endSeconds), -Infinity);

/**
 * The rows laid out over the meeting, in draw order, shortest first: a
 * backchannel inside a long answer would streak it with a speaker the
 * transcript shows nowhere near there, so the longer turn paints over it.
 * Empty when there is nothing to draw.
 */
export function segments(rows: DisplayedUtterance[]): TimelineSegment[] {
  const span = spanOf(rows);
  if (!(span > 0)) return [];
  return [...rows]
    .sort((a, b) => {
      const la = a.endSeconds - a.startSeconds;
      const lb = b.endSeconds - b.startSeconds;
      return la === lb ? a.id - b.id : la - lb;
    })
    .map((r) => ({
      id: r.id,
      startFraction: r.startSeconds / span,
      endFraction: r.endSeconds / span,
      speakerIndex: r.speakerIndex,
    }));
}

/**
 * The row a click at `fraction` lands on: of those started by then, the
 * latest-starting one still going; in a silence, the one heard last; before
 * the first, the first. Ties go to the later row.
 */
export function segmentAt(fraction: number, all: TimelineSegment[]): TimelineSegment | null {
  const startsLater = (a: TimelineSegment, b: TimelineSegment) =>
    a.startFraction === b.startFraction ? a.id > b.id : a.startFraction > b.startFraction;
  const endsLater = (a: TimelineSegment, b: TimelineSegment) =>
    a.endFraction === b.endFraction ? startsLater(a, b) : a.endFraction > b.endFraction;
  let covering: TimelineSegment | null = null;
  let lastHeard: TimelineSegment | null = null;
  let earliest: TimelineSegment | null = null;
  for (const s of all) {
    if (s.startFraction <= fraction) {
      if (s.endFraction >= fraction && (covering === null || startsLater(s, covering)))
        covering = s;
      if (lastHeard === null || endsLater(s, lastHeard)) lastHeard = s;
    }
    if (earliest === null || startsLater(earliest, s)) earliest = s;
  }
  return covering ?? lastHeard ?? earliest;
}

/** `segmentAt`, and how far through that row the click fell (0 to 1, clamped). */
export function positionAt(
  fraction: number,
  all: TimelineSegment[]
): { segment: TimelineSegment; within: number } | null {
  const segment = segmentAt(fraction, all);
  if (segment === null) return null;
  const length = segment.endFraction - segment.startFraction;
  if (!(length > 0)) return { segment, within: 0 };
  return { segment, within: Math.min(Math.max((fraction - segment.startFraction) / length, 0), 1) };
}

/**
 * The stretch of the meeting between a point `topProgress` through row
 * `topID` and one `bottomProgress` through row `bottomID`.
 */
export function windowOf(
  rows: DisplayedUtterance[],
  topID: number,
  topProgress: number,
  bottomID: number,
  bottomProgress: number
): Range | null {
  const span = spanOf(rows);
  const top = rows[topID];
  const bottom = rows[bottomID];
  if (!(span > 0) || top === undefined || bottom === undefined) return null;
  const at = (row: DisplayedUtterance, progress: number) => {
    const clamped = Math.min(Math.max(progress, 0), 1);
    return (row.startSeconds + clamped * (row.endSeconds - row.startSeconds)) / span;
  };
  const lower = at(top, topProgress);
  const upper = at(bottom, bottomProgress);
  return lower <= upper ? { lower, upper } : { lower: upper, upper: lower };
}

/**
 * The visible regions of the bar: each visible row's on-screen slice, merged
 * where they overlap (or sit closer than `tolerance`), then regions narrower
 * than `minimumWidth` dropped, the widest always kept.
 */
export function windows(
  rows: DisplayedUtterance[],
  visible: Array<{ id: number; top: number; bottom: number }>,
  tolerance = 0,
  minimumWidth = 0
): Range[] {
  const slices = visible
    .map((v) => windowOf(rows, v.id, v.top, v.id, v.bottom))
    .filter((r): r is Range => r !== null)
    .sort((a, b) => a.lower - b.lower);
  const merged: Range[] = [];
  for (const slice of slices) {
    const last = merged[merged.length - 1];
    if (last !== undefined && slice.lower <= last.upper + tolerance) {
      merged[merged.length - 1] = { lower: last.lower, upper: Math.max(last.upper, slice.upper) };
    } else {
      merged.push(slice);
    }
  }
  if (merged.length === 0) return merged;
  const width = (r: Range) => r.upper - r.lower;
  const widest = merged.reduce((w, r) => (width(r) > width(w) ? r : w));
  return merged.filter((r) => r === widest || width(r) >= minimumWidth);
}

/**
 * The per-speaker lanes, most talk first (ties by first appearance). From the
 * raw utterances: a backchannel is talk even when the reading view folds it.
 */
export function speakerTimelines(transcript: Transcript): SpeakerTimeline[] {
  const utterances = transcript.utterances;
  const span = utterances.reduce((max, u) => Math.max(max, u.end), -Infinity);
  if (!(span > 0)) return [];
  const order = firstAppearance(utterances);
  const totalTalk = utterances.reduce((sum, u) => sum + (u.end - u.start), 0);
  const refs: SpeakerRef[] = [];
  for (const u of utterances) if (!refs.some((r) => sameRef(r, u.speaker))) refs.push(u.speaker);
  return refs
    .map((ref) => {
      const spoken = utterances.filter((u) => sameRef(u.speaker, ref));
      const seconds = spoken.reduce((sum, u) => sum + (u.end - u.start), 0);
      return {
        ref,
        name: labelFor(transcript, ref),
        speakerIndex: speakerIndexOf(order, ref),
        talkSeconds: seconds,
        talkShare: totalTalk > 0 ? seconds / totalTalk : 0,
        segments: spoken.map((u) => ({ lower: u.start / span, upper: u.end / span })),
      };
    })
    .sort((a, b) =>
      a.talkSeconds === b.talkSeconds
        ? a.speakerIndex - b.speakerIndex
        : b.talkSeconds - a.talkSeconds
    );
}

/** "15min 35sec": units spelled tersely, zero parts left out. */
export function durationLabel(seconds: number): string {
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours}hr`);
  if (minutes > 0) parts.push(`${minutes}min`);
  if (secs > 0 || parts.length === 0) parts.push(`${secs}sec`);
  return parts.join(' ');
}

/**
 * The browser's reading of what is on screen: `windows`, with each row
 * standing for the stretch up to the next row's start when silence follows
 * it. The page measures each row's box down to the next row's top (the gap,
 * and any silence rule, included), so the window covers everything between
 * the viewport's edges and moves continuously as it scrolls, instead of
 * breaking into the rows' own spans and jumping as each leaves the screen.
 * Overlapping rows keep their own spans: there is no silence to claim.
 */
export function screenWindows(
  rows: DisplayedUtterance[],
  visible: Array<{ id: number; top: number; bottom: number }>,
  tolerance = 0,
  minimumWidth = 0
): Range[] {
  const extended = rows.map((row, i) => {
    const next = rows[i + 1];
    return next !== undefined && next.startSeconds > row.endSeconds
      ? { ...row, endSeconds: next.startSeconds }
      : row;
  });
  return windows(extended, visible, tolerance, minimumWidth);
}
