/**
 * The meeting artifacts as the browser reads them: the JSON inside each sealed
 * blob, mirroring Scribe's Swift `Codable` types as the server's
 * `mcp/artifacts.ts` does. Only the fields the web library shows are typed;
 * the rest ride along unread. Every field a Mac might omit is optional.
 */

export type AudioStream = 'microphone' | 'system';
export type SpeakerRef = { stream: AudioStream; cluster?: string };

export const sameRef = (a: SpeakerRef, b: SpeakerRef): boolean =>
  a.stream === b.stream && (a.cluster ?? null) === (b.cluster ?? null);

export type Manifest = {
  meetingID: string;
  title: string;
  /** ISO 8601. */
  startedAt: string;
  endedAt?: string;
  /** Seconds. */
  duration: number;
  scheduledStart?: string;
  scheduledEnd?: string;
  attendeeNames?: string[];
  /** The speaker tally the Mac's meeting header shows; absent before a transcript, or from an older Mac. */
  speakerCount?: number;
};

export type SpeakerInfo = { ref: SpeakerRef; label: string; enrolledVoiceID?: string };

export type TimedToken = { text: string; start: number; end: number; confidence?: number };

export type Utterance = {
  /** Seconds from the start of the recording. */
  start: number;
  end: number;
  speaker: SpeakerRef;
  text: string;
  speakerConfidence: number;
  textConfidence?: number;
  overlapped: boolean;
  /** Word timings; may be empty (then a turn cannot be split). */
  tokens?: TimedToken[];
};

export type Transcript = { meetingID: string; speakers: SpeakerInfo[]; utterances: Utterance[] };

export type LabelOrigin = { human: object } | { voiceprint: { id: string } } | { inferred: object };
export type SpeakerLabelsFile = {
  entries: Array<{ ref: SpeakerRef; name: string; origin?: LabelOrigin }>;
};

export type MeetingSummaryFile = {
  meetingID: string;
  text: string;
  generatedAt: string;
  transcriptFingerprint: string;
  summarizerVersion?: number;
};

export type TagTier = 'context' | 'format' | 'topic';
export const TAG_TIERS: readonly TagTier[] = ['context', 'format', 'topic'];

export type MeetingTagsFile = {
  applied: Array<{ tagID: string; origin: 'auto' | 'human' }>;
  /** Absent in a file Scribe cannot decode: it reads as no tags. */
  taggerVersion?: number;
};

export type TagColor = 'blue' | 'green' | 'orange' | 'purple' | 'red' | 'teal' | 'brown' | 'gray';
/** What a Context with no chosen colour gets, by its position among the Contexts (Scribe's order). */
export const TAG_COLOR_ORDER: readonly TagColor[] = [
  'blue',
  'green',
  'orange',
  'purple',
  'red',
  'teal',
  'brown',
  'gray',
];

/** `type` is the name lists saved before topics existed gave formats. */
export type Tag = {
  id: string;
  name: string;
  tier: TagTier | 'type';
  description: string;
  color?: TagColor;
};
export type TagListFile = { tags: Tag[] };

export const tierOf = (tag: Tag): TagTier => (tag.tier === 'type' ? 'format' : tag.tier);

/** The list a library has before its owner edits one (Scribe's starter list). */
export const STARTER_TAG_LIST: TagListFile = {
  tags: [
    {
      id: 'starter-work',
      name: 'Work',
      tier: 'context',
      description: 'Anything to do with my job.',
    },
    {
      id: 'starter-personal',
      name: 'Personal',
      tier: 'context',
      description: 'Life outside work: health, family, friends.',
    },
    {
      id: 'starter-standup',
      name: 'Standup',
      tier: 'format',
      description: 'A short, recurring team status meeting.',
    },
    {
      id: 'starter-one-on-one',
      name: '1:1',
      tier: 'format',
      description: 'A private meeting between me and one colleague.',
    },
    {
      id: 'starter-interview',
      name: 'Interview',
      tier: 'format',
      description: 'I am interviewing a candidate.',
    },
    {
      id: 'starter-interviewee',
      name: 'Interviewee',
      tier: 'format',
      description: 'I am the candidate being interviewed.',
    },
    {
      id: 'starter-therapy',
      name: 'Therapy',
      tier: 'format',
      description: 'A therapy or counselling session: me alone with a therapist.',
    },
    {
      id: 'starter-technical',
      name: 'Technical',
      tier: 'topic',
      description: 'Deep technical discussion: code, system design, debugging.',
    },
  ],
};

/**
 * A meeting's tags as they show: known to the list, in Context, Format, Topic
 * order. A file with no tagger version reads as none, as on the Mac.
 */
export const orderedTags = (tags: MeetingTagsFile | null, list: TagListFile): Tag[] => {
  if (tags === null || tags.taggerVersion === undefined) return [];
  const applied = new Set(tags.applied.map((a) => a.tagID));
  const known = list.tags.filter((t) => applied.has(t.id));
  return TAG_TIERS.flatMap((tier) => known.filter((t) => tierOf(t) === tier));
};

/** A Context's colour: the one chosen for it, else the palette's by its place among the Contexts. */
export const tagColor = (tag: Tag, list: TagListFile): TagColor => {
  if (tag.color) return tag.color;
  const contexts = list.tags.filter((t) => tierOf(t) === 'context');
  const index = Math.max(
    contexts.findIndex((t) => t.id === tag.id),
    0
  );
  return TAG_COLOR_ORDER[index % TAG_COLOR_ORDER.length]!;
};
