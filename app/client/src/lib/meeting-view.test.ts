import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { orderedTags, STARTER_TAG_LIST, type Transcript } from './artifacts';
import {
  applyLabels,
  CURRENT_SUMMARIZER_VERSION,
  fingerprint,
  roster,
  speakerSummary,
  summaryDisplay,
} from './meeting-view';

const me = { stream: 'microphone' as const, cluster: 'a' };
const remote1 = { stream: 'system' as const, cluster: 'b' };
const remote2 = { stream: 'system' as const, cluster: 'c' };

const transcript: Transcript = {
  meetingID: 'm',
  speakers: [
    { ref: me, label: 'Room 1' },
    { ref: remote1, label: 'Remote 1' },
    { ref: remote2, label: 'Remote 2' },
  ],
  utterances: [
    { speaker: me, start: 0, end: 2, text: 'Hello', speakerConfidence: 0.9, overlapped: false },
    { speaker: remote1, start: 2, end: 4, text: 'Hi', speakerConfidence: 0.9, overlapped: false },
    { speaker: me, start: 4, end: 6, text: 'Shall we', speakerConfidence: 0.9, overlapped: false },
  ],
};

const labels = {
  entries: [
    { ref: me, name: 'Simon' }, // written before origins existed: a person typed it
    { ref: remote1, name: 'Priya', origin: { voiceprint: { id: 'v1' } } },
    { ref: remote2, name: 'Jordan', origin: { inferred: {} } },
  ],
};

/** The server's `fingerprint`, as Node computes it: the browser's must agree. */
const serverFingerprint = (t: Transcript) => {
  const hash = createHash('sha256');
  const len = (b: Buffer) => {
    const out = Buffer.alloc(4);
    out.writeUInt32BE(b.length, 0);
    return out;
  };
  for (const u of t.utterances) {
    const label = Buffer.from(t.speakers.find((s) => s.ref.cluster === u.speaker.cluster)!.label);
    const text = Buffer.from(u.text);
    hash.update(len(label)).update(label).update(len(text)).update(text);
  }
  return hash.digest('hex').slice(0, 16);
};

describe('applyLabels and roster', () => {
  it('applies the stored names and says who chose each', () => {
    const labelled = applyLabels(transcript, labels);
    expect(labelled.speakers.map((s) => s.label)).toEqual(['Simon', 'Priya', 'Jordan']);
    expect(labelled.speakers[1]!.enrolledVoiceID).toBe('v1');
    const entries = roster(labelled, labels);
    expect(entries.map((e) => [e.name, e.badge, e.utteranceCount])).toEqual([
      ['Simon', 'named', 2],
      ['Priya', 'recognised', 1],
      ['Jordan', 'inferred', 0],
    ]);
  });

  it('leaves a speaker without a stored name as generated', () => {
    const entries = roster(applyLabels(transcript, null), null);
    expect(entries.map((e) => [e.name, e.badge])).toEqual([
      ['Room 1', 'generated'],
      ['Remote 1', 'generated'],
      ['Remote 2', 'generated'],
    ]);
  });

  it('tallies speakers as the Mac header does', () => {
    const labelled = applyLabels(transcript, labels);
    expect(speakerSummary(roster(labelled, labels))).toBe('3 speakers · 1 unidentified');
    expect(speakerSummary(roster(labelled, labels).slice(0, 1))).toBe('1 speaker');
  });
});

describe('summary freshness', () => {
  it('fingerprints the raw transcript exactly as the server does', async () => {
    expect(await fingerprint(transcript)).toBe(serverFingerprint(transcript));
  });

  it('is current only for this transcript and summarizer', async () => {
    const summary = {
      meetingID: 'm',
      text: 'We said hello.',
      generatedAt: '2026-12-01T00:00:00Z',
      transcriptFingerprint: serverFingerprint(transcript),
      summarizerVersion: CURRENT_SUMMARIZER_VERSION,
    };
    expect(await summaryDisplay(summary, transcript)).toEqual({
      text: 'We said hello.',
      stale: false,
    });
    const edited = { ...transcript, utterances: transcript.utterances.slice(1) };
    expect(await summaryDisplay(summary, edited)).toMatchObject({ stale: true });
    expect(await summaryDisplay({ ...summary, summarizerVersion: 1 }, transcript)).toMatchObject({
      stale: true,
    });
    expect(
      await summaryDisplay({ ...summary, summarizerVersion: undefined }, transcript)
    ).toBeNull();
    expect(await summaryDisplay(null, transcript)).toBeNull();
  });
});

describe('orderedTags', () => {
  const applied = [
    { tagID: 'starter-technical', origin: 'auto' as const },
    { tagID: 'starter-work', origin: 'auto' as const },
    { tagID: 'gone', origin: 'human' as const },
  ];

  it('shows known tags Context first, and none from a file with no tagger version', () => {
    expect(orderedTags({ applied, taggerVersion: 1 }, STARTER_TAG_LIST).map((t) => t.name)).toEqual(
      ['Work', 'Technical']
    );
    expect(orderedTags({ applied }, STARTER_TAG_LIST)).toEqual([]);
  });
});
