import { describe, expect, it } from 'vitest';

import type { SpeakerInfo, SpeakerRef, TimedToken, Transcript, Utterance } from './artifacts';
import {
  displayName,
  displayText,
  renderTranscript,
  rowShowing,
  silenceBeforePhrase,
  type DisplayedUtterance,
} from './transcript-rendering';

// Ported from Scribe's TranscriptRenderingTests.swift: the same inputs, the
// same expectations, so the browser renders transcripts exactly as the Mac.

const room1: SpeakerRef = { stream: 'microphone', cluster: '0' };
const remoteRef: SpeakerRef = { stream: 'system', cluster: '1' };

const utterance = (
  ref: SpeakerRef,
  start: number,
  text: string,
  { confidence = 0.9, overlapped = false }: { confidence?: number; overlapped?: boolean } = {}
): Utterance => ({
  start,
  end: start + 1,
  speaker: ref,
  text,
  speakerConfidence: confidence,
  textConfidence: 0.9,
  overlapped,
  tokens: [],
});

const transcript = (utterances: Utterance[], speakers: SpeakerInfo[]): Transcript => ({
  meetingID: 'meeting',
  speakers,
  utterances,
});

const roomOnly: SpeakerInfo[] = [{ ref: room1, label: 'Room 1' }];

/** Ten one-second words, "w0" through "w9", so splits land between words. */
const tokenised = (
  ref: SpeakerRef,
  start: number,
  words: number,
  {
    confidence = 0.9,
    textConfidence = 0.9,
    overlapped = false,
  }: { confidence?: number; textConfidence?: number; overlapped?: boolean } = {}
): Utterance => {
  const tokens: TimedToken[] = Array.from({ length: words }, (_, i) => ({
    text: `w${i}`,
    start: start + i,
    end: start + i + 1,
    confidence: 0.9,
  }));
  return {
    start,
    end: start + words,
    speaker: ref,
    text: tokens.map((t) => t.text).join(' '),
    speakerConfidence: confidence,
    textConfidence,
    overlapped,
    tokens,
  };
};

const twoSpeakers = (utterances: Utterance[]): DisplayedUtterance[] =>
  renderTranscript(
    transcript(utterances, [
      { ref: room1, label: 'Room 1' },
      { ref: remoteRef, label: 'Remote 1' },
    ])
  );

const yeah: Utterance = {
  start: 4.2,
  end: 5.2,
  speaker: remoteRef,
  text: 'Yeah.',
  speakerConfidence: 0.9,
  textConfidence: 0.9,
  overlapped: false,
  tokens: [],
};

describe('renderTranscript', () => {
  it('a confident utterance is not hedged', () => {
    const displayed = renderTranscript(transcript([utterance(room1, 72, 'hello there')], roomOnly));

    expect(displayed[0]!.timestamp).toBe('01:12');
    expect(displayed[0]!.speaker).toBe('Room 1');
    expect(displayed[0]!.isUncertain).toBe(false);
    expect(displayed[0]!.isOverlapped).toBe(false);
  });

  it('a low confidence utterance is marked uncertain', () => {
    const displayed = renderTranscript(
      transcript([utterance(room1, 0, 'maybe', { confidence: 0.2 })], roomOnly)
    );

    expect(displayed[0]!.isUncertain).toBe(true);
    // The speaker is still named — a weak hypothesis is still information.
    expect(displayed[0]!.speaker).toBe('Room 1');
  });

  it('overlapping speech is marked separately from uncertainty', () => {
    const displayed = renderTranscript(
      transcript([utterance(room1, 0, 'exactly', { overlapped: true })], roomOnly)
    );

    expect(displayed[0]!.isOverlapped).toBe(true);
    expect(displayed[0]!.isUncertain).toBe(false);
  });

  describe('two-tier overlap rule', () => {
    it('a short contained backchannel becomes an inline aside where it landed', () => {
      const rows = twoSpeakers([tokenised(room1, 0, 10), yeah]);

      // The host stays one row; the murmur is a run inside it, not a row.
      expect(rows.length).toBe(1);
      expect(rows[0]!.runs).toEqual([
        { kind: 'speech', text: 'w0 w1 w2 w3 w4' },
        {
          kind: 'aside',
          aside: { speaker: 'Remote 1', speakerIndex: 1, text: 'Yeah.', isUncertain: false },
        },
        { kind: 'speech', text: 'w5 w6 w7 w8 w9' },
      ]);
    });

    it('a long contained interjection splits the host turn', () => {
      // Five seconds of contained speech took the floor; the host turn splits
      // at the onset, resumes after, and both halves say what happened.
      const rows = twoSpeakers([tokenised(room1, 0, 10), tokenised(remoteRef, 4, 5)]);

      expect(rows.length).toBe(3);
      expect(displayText(rows[0]!)).toBe('w0 w1 w2 w3');
      expect(rows[0]!.endsCutOff).toBe(true);
      expect(rows[1]!.beginsOverlapping).toBe(true);
      expect(rows[1]!.speaker).toBe('Remote 1');
      expect(displayText(rows[2]!)).toBe('w4 w5 w6 w7 w8 w9');
      expect(rows[2]!.continuesPrevious).toBe(true);
      expect(rows[2]!.speaker).toBe('Room 1');
      // Rows are positions; ids must stay 0..n-1.
      expect(rows.map((r) => r.id)).toEqual([0, 1, 2]);
    });

    it('speech that outlives the host is an overlapping handoff not a split', () => {
      // The host was finishing as the next speaker came in. Splitting at the
      // onset would park the host's last words after everything the next
      // speaker said, however long that ran.
      const rows = twoSpeakers([tokenised(room1, 0, 6), tokenised(remoteRef, 4, 8)]);

      expect(rows.length).toBe(2);
      expect(displayText(rows[0]!)).toBe('w0 w1 w2 w3 w4 w5');
      expect(rows[0]!.endsCutOff).toBe(false);
      expect(rows[1]!.speaker).toBe('Remote 1');
      expect(rows[1]!.beginsOverlapping).toBe(true);
      expect(rows[1]!.continuesPrevious).toBe(false);
    });

    it('a turn without tokens cannot be split and stays whole', () => {
      const rows = twoSpeakers([
        utterance(room1, 0, 'no tokens here'), // helper end = start + 1
        {
          start: 0.2,
          end: 8,
          speaker: remoteRef,
          text: 'took the floor',
          speakerConfidence: 0.9,
          textConfidence: 0.9,
          overlapped: false,
          tokens: [],
        },
      ]);

      expect(rows.length).toBe(2);
      expect(displayText(rows[0]!)).toBe('no tokens here');
      expect(rows[1]!.beginsOverlapping).toBe(true);
    });

    it('unusable overlapped speech is marked crosstalk rather than guessed', () => {
      const rows = twoSpeakers([
        tokenised(room1, 0, 10),
        tokenised(remoteRef, 4, 5, { textConfidence: 0.1, overlapped: true }),
      ]);

      expect(rows[1]!.isCrosstalk).toBe(true);
      // A confident interruption is not crosstalk.
      const confident = twoSpeakers([
        tokenised(room1, 0, 10),
        tokenised(remoteRef, 4, 5, { overlapped: true }),
      ]);
      expect(confident[1]!.isCrosstalk).toBe(false);
    });

    it('clean turns are untouched by the overlap rule', () => {
      const rows = twoSpeakers([tokenised(room1, 0, 3), tokenised(remoteRef, 3, 3)]);

      expect(rows.length).toBe(2);
      expect(rows[0]!.endsCutOff).toBe(false);
      expect(rows[1]!.beginsOverlapping).toBe(false);
      expect(rows[1]!.continuesPrevious).toBe(false);
      expect(rows[0]!.runs).toEqual([{ kind: 'speech', text: 'w0 w1 w2' }]);
    });
  });

  it('timestamps pass an hour correctly', () => {
    const displayed = renderTranscript(
      transcript([utterance(room1, 3725, 'still going')], roomOnly)
    );

    expect(displayed[0]!.timestamp).toBe('1:02:05');
  });

  it('timestamps under a minute still show two components', () => {
    const displayed = renderTranscript(transcript([utterance(room1, 7, 'early')], roomOnly));

    expect(displayed[0]!.timestamp).toBe('00:07');
  });

  it('each utterance carries its speaker ref', () => {
    const displayed = renderTranscript(transcript([utterance(room1, 0, 'hello')], roomOnly));

    expect(displayed[0]!.ref).toEqual(room1);
  });

  it('speakers are coloured by first appearance and stay stable', () => {
    const room2: SpeakerRef = { stream: 'system', cluster: '1' };
    const displayed = renderTranscript(
      transcript(
        [
          utterance(room1, 0, 'first'),
          utterance(room2, 5, 'second'),
          utterance(room1, 10, 'third'),
        ],
        [
          { ref: room1, label: 'Room 1' },
          { ref: room2, label: 'Remote 1' },
        ]
      )
    );

    expect(displayed[0]!.speakerIndex).toBe(0);
    expect(displayed[1]!.speakerIndex).toBe(1);
    // The same speaker keeps the same index however often they talk.
    expect(displayed[2]!.speakerIndex).toBe(0);
  });

  it('rendering the same transcript twice produces equal arrays', () => {
    const t = transcript([utterance(room1, 72, 'hello there')], roomOnly);

    const first = renderTranscript(t);
    const second = renderTranscript(t);

    expect(first).toEqual(second);
  });

  it('confidence at threshold is not uncertain', () => {
    // The default confidence threshold is 0.5. At exactly the threshold,
    // isUncertain should be false (< not <=).
    const atThreshold = renderTranscript(
      transcript([utterance(room1, 0, 'maybe', { confidence: 0.5 })], roomOnly)
    );
    expect(atThreshold[0]!.isUncertain).toBe(false);

    // Just below threshold should be uncertain.
    const belowThreshold = renderTranscript(
      transcript([utterance(room1, 0, 'maybe', { confidence: 0.49 })], roomOnly)
    );
    expect(belowThreshold[0]!.isUncertain).toBe(true);
  });

  it('unattributed speakers are never uncertain', () => {
    // No cluster makes the speaker unattributed, so isUncertain should be
    // false even with very low confidence.
    const unattributed: SpeakerRef = { stream: 'microphone' };
    const displayed = renderTranscript(
      transcript(
        [utterance(unattributed, 0, 'who?', { confidence: 0.1 })],
        [{ ref: unattributed, label: 'Unknown' }]
      )
    );

    expect(displayed[0]!.isUncertain).toBe(false);
  });

  it('a weak attribution is hedged in the name the view shows', () => {
    const displayed = renderTranscript(
      transcript([utterance(room1, 0, 'possibly me', { confidence: 0.2 })], roomOnly)
    );

    expect(displayed[0]!.isUncertain).toBe(true);
    expect(displayName(displayed[0]!)).toBe('Room 1 (?)');
    // The speaker is still named — a weak hypothesis is still information.
    expect(displayed[0]!.speaker).toBe('Room 1');
  });

  it('a confident attribution is shown plain', () => {
    const displayed = renderTranscript(
      transcript([utterance(room1, 0, 'definitely me', { confidence: 0.9 })], roomOnly)
    );

    expect(displayName(displayed[0]!)).toBe('Room 1');
    expect(displayText(displayed[0]!)).toBe('definitely me');
  });

  it('overlapped speech is marked in the text the view shows', () => {
    const displayed = renderTranscript(
      transcript([utterance(room1, 0, 'talking over you', { overlapped: true })], roomOnly)
    );

    expect(displayed[0]!.isOverlapped).toBe(true);
    expect(displayText(displayed[0]!)).toBe('~ talking over you');
    // The marker is added for display; the utterance's own text is untouched.
    expect(displayed[0]!.text).toBe('talking over you');
  });

  it('the hedge follows the configured threshold not a fixed one', () => {
    const displayed = renderTranscript(
      transcript([utterance(room1, 0, 'middling', { confidence: 0.6 })], roomOnly),
      0.8
    );

    expect(displayName(displayed[0]!)).toBe('Room 1 (?)');
  });

  it('a long stretch with no speech is marked on the row after it', () => {
    const displayed = renderTranscript(
      transcript(
        [utterance(room1, 0, 'right, back in ten'), utterance(room1, 120, 'everyone back?')],
        roomOnly
      )
    );

    expect(displayed[0]!.silenceBefore).toBeNull();
    expect(displayed[1]!.silenceBefore).toBe(119);
  });

  it('an ordinary pause leaves the transcript unbroken', () => {
    const displayed = renderTranscript(
      transcript(
        [utterance(room1, 0, 'let me pull it up'), utterance(room1, 30, 'here it is')],
        roomOnly
      )
    );

    expect(displayed.every((r) => r.silenceBefore === null)).toBe(true);
  });

  it('a short turn inside a long one cannot manufacture a break', () => {
    const remote1: SpeakerRef = { stream: 'system', cluster: '0' };
    const monologue: Utterance = {
      start: 0,
      end: 200,
      speaker: room1,
      text: 'a very long explanation',
      speakerConfidence: 0.9,
      textConfidence: 0.9,
      overlapped: false,
      tokens: [],
    };

    const displayed = renderTranscript(
      transcript(
        // The interjection ends at 101, the turn it landed in at 200.
        // Measuring the last row's gap from the interjection would report
        // a 104-second break over speech the reader can see above it.
        [monologue, utterance(remote1, 100, 'sorry, one thing'), utterance(room1, 205, 'anyway')],
        [
          { ref: room1, label: 'Room 1' },
          { ref: remote1, label: 'Remote 1' },
        ]
      )
    );

    expect(displayed.every((r) => r.silenceBefore === null)).toBe(true);
  });

  it('the break is phrased for the reader the same way the export writes it', () => {
    const displayed = renderTranscript(
      transcript(
        [utterance(room1, 0, 'back in five'), utterance(room1, 300, 'where were we')],
        roomOnly
      )
    );

    expect(silenceBeforePhrase(displayed[0]!)).toBeNull();
    expect(silenceBeforePhrase(displayed[1]!)).toBe('5 min of silence');
  });
});

describe('rowShowing', () => {
  it('a stored line maps to the row that shows it', () => {
    const rows = twoSpeakers([tokenised(room1, 0, 3), tokenised(remoteRef, 10, 3)]);
    expect(rowShowing(0, rows)).toBe(0);
    expect(rowShowing(1, rows)).toBe(1);
    expect(rowShowing(2, rows)).toBeNull();
  });

  // A folded interjection has no row of its own, and every row after it is
  // one position earlier than its stored index.
  it('a folded aside maps to its host row and later lines shift back', () => {
    const rows = twoSpeakers([tokenised(room1, 0, 10), yeah, tokenised(remoteRef, 20, 3)]);
    expect(rows.length).toBe(2);
    expect(rowShowing(1, rows)).toBe(0);
    expect(rowShowing(2, rows)).toBe(1);
  });

  it('a split turn maps to its first half', () => {
    const rows = twoSpeakers([tokenised(room1, 0, 10), tokenised(remoteRef, 4, 5)]);
    expect(rows.length).toBe(3);
    expect(rowShowing(0, rows)).toBe(0);
    expect(rowShowing(1, rows)).toBe(1);
  });
});
