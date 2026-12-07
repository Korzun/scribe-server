/**
 * What the meeting page derives from the artifacts before drawing: the
 * transcript with the owner's names applied, the speaker roster, and whether
 * the summary still describes the transcript. The browser twin of the
 * server's `mcp/queries/resolved.ts` and the Mac's `RosterModel`.
 */
import {
  sameRef,
  type MeetingSummaryFile,
  type SpeakerLabelsFile,
  type SpeakerRef,
  type Transcript,
} from './artifacts';
import { labelFor } from './transcript-rendering';

/** The summarizer whose output the Mac still shows as current. */
export const CURRENT_SUMMARIZER_VERSION = 2;

/** Who chose a speaker's name (`TranscriptRendering.badge`). */
export type SpeakerBadge = 'named' | 'recognised' | 'inferred' | 'generated';

export type RosterEntry = {
  ref: SpeakerRef;
  name: string;
  badge: SpeakerBadge;
  utteranceCount: number;
};

/**
 * The transcript with `labels.json` applied: Fusion regenerates the roster's
 * labels on every run, so the stored labels are what a person decided.
 */
export function applyLabels(transcript: Transcript, labels: SpeakerLabelsFile | null): Transcript {
  const entries = labels?.entries ?? [];
  return {
    ...transcript,
    speakers: transcript.speakers.map((info) => {
      const entry = entries.find((e) => sameRef(e.ref, info.ref));
      if (entry === undefined) return info;
      const origin = entry.origin ?? { human: {} };
      const renamed = { ...info, label: entry.name };
      if ('voiceprint' in origin) renamed.enrolledVoiceID = origin.voiceprint.id;
      else delete renamed.enrolledVoiceID;
      return renamed;
    }),
  };
}

/** Every speaker in the transcript's roster order, with where the name came from. */
export function roster(labelled: Transcript, labels: SpeakerLabelsFile | null): RosterEntry[] {
  const entries = labels?.entries ?? [];
  return labelled.speakers.map((speaker) => {
    const entry = entries.find((e) => sameRef(e.ref, speaker.ref));
    const origin = entry === undefined ? null : (entry.origin ?? { human: {} });
    const badge: SpeakerBadge =
      speaker.enrolledVoiceID !== undefined
        ? 'recognised'
        : origin === null || 'voiceprint' in origin
          ? 'generated'
          : 'human' in origin
            ? 'named'
            : 'inferred';
    return {
      ref: speaker.ref,
      name: speaker.label,
      badge,
      utteranceCount: labelled.utterances.filter((u) => sameRef(u.speaker, speaker.ref)).length,
    };
  });
}

/** "4 speakers · 1 unidentified", as the Mac's header writes it. */
export function speakerSummary(entries: RosterEntry[]): string {
  const tally = entries.length === 1 ? '1 speaker' : `${entries.length} speakers`;
  const unidentified = entries.filter((e) => e.badge === 'generated' || e.badge === 'inferred');
  return unidentified.length === 0 ? tally : `${tally} · ${unidentified.length} unidentified`;
}

const encoder = new TextEncoder();

/**
 * `MeetingSummary.fingerprint(of:)`: SHA-256 over each utterance's label and
 * text, each length-prefixed, as 16 hex characters. Of the RAW transcript.
 */
export async function fingerprint(transcript: Transcript): Promise<string> {
  const parts: Uint8Array[] = [];
  const push = (bytes: Uint8Array) => {
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, bytes.length);
    parts.push(length, bytes);
  };
  for (const u of transcript.utterances) {
    push(encoder.encode(labelFor(transcript, u.speaker)));
    push(encoder.encode(u.text));
  }
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', all));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16);
}

export type SummaryDisplay = { text: string; stale: boolean } | null;

/**
 * The summary as the Mac shows it: current, or dimmed as stale when the
 * transcript changed since (a rename, a correction) or an older summarizer
 * wrote it. A file without a summarizer version reads as none.
 */
export async function summaryDisplay(
  summary: MeetingSummaryFile | null,
  rawTranscript: Transcript | null
): Promise<SummaryDisplay> {
  if (summary === null || summary.summarizerVersion === undefined) return null;
  if (rawTranscript === null) return { text: summary.text, stale: false };
  const stale =
    summary.summarizerVersion !== CURRENT_SUMMARIZER_VERSION ||
    summary.transcriptFingerprint !== (await fingerprint(rawTranscript));
  return { text: summary.text, stale };
}
