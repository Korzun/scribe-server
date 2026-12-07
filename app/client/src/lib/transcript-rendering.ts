/**
 * The transcript as a reader sees it, ported from Scribe's
 * `TranscriptRendering.swift` so the browser splits, folds and marks lines
 * exactly as the Mac does. Pure: the same transcript always renders the same
 * rows, and row ids are positions (what `?utterance=N` links resolve through).
 *
 * The two-tier overlap rule: a short utterance fully inside another is a
 * backchannel, folded into its host as an aside; a longer one took the floor,
 * and splits the host's turn around it.
 */
import {
  sameRef,
  type SpeakerRef,
  type TimedToken,
  type Transcript,
  type Utterance,
} from './artifacts';

/** A contained overlap no longer than this reads as a listening noise. */
export const ASIDE_MAX_DURATION = 2.0;
/** Overlapped speech below this mean text confidence shows as [crosstalk]. */
export const CROSSTALK_CONFIDENCE_CEILING = 0.35;
/** Attribution below this is shown hedged, "Name (?)" (Scribe's fusion default). */
export const CONFIDENCE_THRESHOLD = 0.5;
/** A pause at least this long is worth telling a reader about. */
export const SILENCE_MINIMUM = 60;

export type Aside = { speaker: string; speakerIndex: number; text: string; isUncertain: boolean };
export type Run = { kind: 'speech'; text: string } | { kind: 'aside'; aside: Aside };

export type DisplayedUtterance = {
  /** Position in the rendered transcript. */
  id: number;
  ref: SpeakerRef;
  timestamp: string;
  speaker: string;
  /** Order of first appearance: the colour key, stable across re-renders. */
  speakerIndex: number;
  startSeconds: number;
  endSeconds: number;
  /** How long nobody spoke before this row, when worth saying; else null. */
  silenceBefore: number | null;
  text: string;
  isUncertain: boolean;
  isOverlapped: boolean;
  runs: Run[];
  /** The stored utterances this row shows: its own first, then folded asides. */
  sourceUtterances: number[];
  endsCutOff: boolean;
  beginsOverlapping: boolean;
  continuesPrevious: boolean;
  isCrosstalk: boolean;
};

/** "Name (?)" when the attribution is weak. */
export const displayName = (row: Pick<DisplayedUtterance, 'speaker' | 'isUncertain'>): string =>
  row.isUncertain ? `${row.speaker} (?)` : row.speaker;

/** "~ text" for speech that overlapped another speaker. */
export const displayText = (row: Pick<DisplayedUtterance, 'text' | 'isOverlapped'>): string =>
  row.isOverlapped ? `~ ${row.text}` : row.text;

/** "5 min", "1 h", "1 h 5 min": the words `SilenceBreaks.phrase` writes. */
export function silencePhrase(duration: number): string {
  const minutes = Math.max(1, Math.round(duration / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** "5 min of silence", or null. */
export const silenceBeforePhrase = (
  row: Pick<DisplayedUtterance, 'silenceBefore'>
): string | null =>
  row.silenceBefore === null ? null : `${silencePhrase(row.silenceBefore)} of silence`;

/**
 * The quiet before each span, once something has been heard: a recording's
 * lead-in is not a break in a meeting.
 */
export function precedingSilences(
  spans: Array<{ start: number; end: number }>
): Array<number | null> {
  let heardUpTo: number | null = null;
  return spans.map((span) => {
    const gap = heardUpTo === null ? null : span.start - heardUpTo;
    heardUpTo = Math.max(heardUpTo ?? -Infinity, span.end);
    return gap !== null && gap >= SILENCE_MINIMUM ? gap : null;
  });
}

/** "06:30", growing to "1:02:05" once there is an hour to show. */
export function timestamp(seconds: number): string {
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return hours > 0 ? `${hours}:${two(minutes)}:${two(secs)}` : `${two(minutes)}:${two(secs)}`;
}

/** `Transcript.label(for:)`: the roster's label, or "Unknown". */
export const labelFor = (transcript: Transcript, ref: SpeakerRef): string =>
  transcript.speakers.find((s) => sameRef(s.ref, ref))?.label ?? 'Unknown';

const refKey = (ref: SpeakerRef) => `${ref.stream}/${ref.cluster ?? ''}`;

/** Order of first appearance, keyed by ref: the first voice heard is 0. */
export function firstAppearance(utterances: Utterance[]): Map<string, number> {
  const order = new Map<string, number>();
  for (const u of utterances)
    if (!order.has(refKey(u.speaker))) order.set(refKey(u.speaker), order.size);
  return order;
}

export const speakerIndexOf = (order: Map<string, number>, ref: SpeakerRef): number =>
  order.get(refKey(ref)) ?? 0;

type Piece = {
  utteranceIndex: number;
  tokens: TimedToken[];
  text: string;
  start: number;
  end: number;
  endsCutOff: boolean;
  beginsOverlapping: boolean;
  continuesPrevious: boolean;
  asides: number[];
};

const joined = (tokens: TimedToken[]) => tokens.map((t) => t.text).join(' ');

export function renderTranscript(
  transcript: Transcript,
  confidenceThreshold = CONFIDENCE_THRESHOLD
): DisplayedUtterance[] {
  const source = transcript.utterances;
  const order = firstAppearance(source);
  // An unattributed line (no cluster) has no attribution to doubt.
  const isUncertain = (u: Utterance) =>
    u.speaker.cluster !== undefined && u.speakerConfidence < confidenceThreshold;

  // Tier one: a backchannel is fully contained in an earlier utterance and
  // short. Start-ordered, so a running maximum of earlier ends decides.
  const isBackchannel = source.map(() => false);
  let latestEarlierEnd = -Infinity;
  source.forEach((u, i) => {
    isBackchannel[i] = latestEarlierEnd >= u.end && u.end - u.start <= ASIDE_MAX_DURATION;
    latestEarlierEnd = Math.max(latestEarlierEnd, u.end);
  });
  const turns = source.map((_, i) => i).filter((i) => !isBackchannel[i]);

  const pieces: Piece[] = [];
  for (const turnIndex of turns) {
    const turn = source[turnIndex]!;
    // Tier two: another turn contained in this one took the floor there.
    const onsets = turns
      .filter((i) => source[i]!.start > turn.start && source[i]!.end <= turn.end)
      .map((i) => source[i]!.start)
      .sort((a, b) => a - b);
    const beginsOverlapping = turns.some(
      (i) => source[i]!.start < turn.start && turn.start < source[i]!.end
    );
    let remaining = turn.tokens ?? [];
    let pieceStart = turn.start;
    let isFirst = true;
    for (const onset of onsets) {
      const cut = remaining.findIndex((t) => !(t.start < onset));
      const before = cut === -1 ? remaining : remaining.slice(0, cut);
      const after = remaining.slice(before.length);
      // A split that would leave an empty half is no split at all.
      if (before.length === 0 || after.length === 0) continue;
      pieces.push({
        utteranceIndex: turnIndex,
        tokens: before,
        text: joined(before),
        start: pieceStart,
        end: before[before.length - 1]!.end,
        endsCutOff: true,
        beginsOverlapping: isFirst && beginsOverlapping,
        continuesPrevious: !isFirst,
        asides: [],
      });
      remaining = after;
      pieceStart = after[0]!.start;
      isFirst = false;
    }
    pieces.push({
      utteranceIndex: turnIndex,
      tokens: remaining,
      text: remaining.length === 0 ? turn.text : joined(remaining),
      start: pieceStart,
      end: turn.end,
      endsCutOff: false,
      beginsOverlapping: isFirst && beginsOverlapping,
      continuesPrevious: !isFirst,
      asides: [],
    });
  }

  // Each backchannel joins the piece whose span holds its start, preferring
  // another speaker's (who they were murmuring along to). One with no host is
  // dropped from display; it stays in storage.
  source.forEach((u, index) => {
    if (!isBackchannel[index]) return;
    const containing = pieces.filter((p) => p.start <= u.start && u.start < p.end);
    const host =
      containing.find((p) => !sameRef(source[p.utteranceIndex]!.speaker, u.speaker)) ??
      containing[0];
    host?.asides.push(index);
  });

  const runsFor = (piece: Piece): Run[] => {
    if (piece.asides.length === 0) return [{ kind: 'speech', text: piece.text }];
    const runs: Run[] = [];
    let tokens = piece.tokens;
    const asides = [...piece.asides].sort((a, b) => source[a]!.start - source[b]!.start);
    for (const asideIndex of asides) {
      const aside = source[asideIndex]!;
      const cut = tokens.findIndex((t) => !(t.start < aside.start));
      const before = cut === -1 ? tokens : tokens.slice(0, cut);
      if (before.length > 0) runs.push({ kind: 'speech', text: joined(before) });
      runs.push({
        kind: 'aside',
        aside: {
          speaker: labelFor(transcript, aside.speaker),
          speakerIndex: speakerIndexOf(order, aside.speaker),
          text: aside.text,
          isUncertain: isUncertain(aside),
        },
      });
      tokens = tokens.slice(before.length);
    }
    if (tokens.length > 0) runs.push({ kind: 'speech', text: joined(tokens) });
    // No tokens to place asides between: the words come whole, the asides after.
    else if (piece.tokens.length === 0) runs.unshift({ kind: 'speech', text: piece.text });
    return runs;
  };

  // Chronology decides row order. A resumed continuation starts at the very
  // moment of the interruption that split it, and sorts after it.
  const ordered = pieces
    .map((piece, offset) => ({ piece, offset }))
    .sort(
      (a, b) =>
        a.piece.start - b.piece.start ||
        Number(a.piece.continuesPrevious) - Number(b.piece.continuesPrevious) ||
        a.offset - b.offset
    )
    .map((x) => x.piece);

  const silences = precedingSilences(ordered);

  return ordered.map((piece, rowIndex) => {
    const u = source[piece.utteranceIndex]!;
    return {
      id: rowIndex,
      ref: u.speaker,
      timestamp: timestamp(piece.start),
      speaker: labelFor(transcript, u.speaker),
      speakerIndex: speakerIndexOf(order, u.speaker),
      startSeconds: piece.start,
      endSeconds: piece.end,
      silenceBefore: silences[rowIndex] ?? null,
      text: piece.text,
      isUncertain: isUncertain(u),
      isOverlapped: u.overlapped,
      runs: runsFor(piece),
      sourceUtterances: [piece.utteranceIndex, ...[...piece.asides].sort((a, b) => a - b)],
      endsCutOff: piece.endsCutOff,
      beginsOverlapping: piece.beginsOverlapping,
      continuesPrevious: piece.continuesPrevious,
      // Unreported confidence is unknown, not zero: no verdict without evidence.
      isCrosstalk: u.overlapped && (u.textConfidence ?? 1) < CROSSTALK_CONFIDENCE_CEILING,
    };
  });
}

/** The row showing stored utterance `index`, or null (a dropped backchannel). */
export const rowShowing = (index: number, rows: DisplayedUtterance[]): number | null =>
  rows.find((r) => r.sourceUtterances.includes(index))?.id ?? null;
