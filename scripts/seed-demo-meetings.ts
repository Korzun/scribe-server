/**
 * Fills a demo vault with a handful of realistic meetings, for clicking
 * around the web library (web library design, build order step 4). Never
 * point it at a real library: it writes made-up meetings into it.
 *
 *   HOME=<dir with .scribe-vault-cli.json> SCRIBE_PASSWORD=… SCRIBE_SECRET_KEY=… \
 *     npx tsx scripts/seed-demo-meetings.ts
 *
 * `--only "<title>"` adds just that meeting.
 *
 * It uses the device the vault CLI cached in $HOME (`npm run vault -- enrol`),
 * unwraps the Library Key once, and seals every artifact exactly as a Mac
 * would: manifest, transcript, speaker labels, a fresh summary, tags, and the
 * library's tag list. Each run adds new meetings; times are relative to now,
 * so "Today" and "Yesterday" are always populated.
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { blobAad, seal } from '../app/server/crypto/seal';
import type {
  Manifest,
  SpeakerRef,
  TagListFile,
  Transcript,
  Utterance,
} from '../app/server/mcp/artifacts';
import { fingerprint } from '../app/server/mcp/queries/resolved';
import { fetchTransport, HttpVaultClient } from '../app/server/test-support/http-vault-client';

type Cache = { url: string; deviceToken: string; libraryId: string };

const cacheFile = path.join(os.homedir(), '.scribe-vault-cli.json');
const cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as Cache;
const env = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`set ${name}`);
  return value;
};
const password = env('SCRIBE_PASSWORD');
const secretKey = env('SCRIBE_SECRET_KEY');

const client = new HttpVaultClient(fetchTransport(cache.url));

const ME: SpeakerRef = { stream: 'microphone' };
const remote = (cluster: string): SpeakerRef => ({ stream: 'system', cluster });

/** A line of a script: who, what, and how it was heard. */
type Line = {
  who: SpeakerRef;
  text: string;
  /** Seconds of silence before it (default a beat). */
  gap?: number;
  overlapped?: boolean;
  speakerConfidence?: number;
  textConfidence?: number;
};

type DemoMeeting = {
  title: string;
  /** Hours before now that it started. */
  hoursAgo: number;
  /** Booked slot, minutes: start offset from the actual start, and length. */
  booked?: { offset: number; minutes: number };
  speakers: Array<{ ref: SpeakerRef; label: string; named: boolean }>;
  /** Played through this many times, so the timeline has some length. */
  rounds: number;
  /** How long it ran: the lines are spread over this, pauses between. */
  minutes: number;
  lines: Line[];
  /** Lays the meeting out itself, in place of `lines`, `rounds` and `minutes`. */
  build?: () => Utterance[];
  summary: string;
  tags: string[];
};

const TAG_LIST: TagListFile = {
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
      id: 'demo-side-project',
      name: 'Side project',
      tier: 'context',
      description: 'The weekend app.',
    },
    {
      id: 'starter-standup',
      name: 'Standup',
      tier: 'format',
      description: 'A short status meeting.',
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
      id: 'demo-review',
      name: 'Design review',
      tier: 'format',
      description: 'Walking through a design.',
    },
    { id: 'starter-technical', name: 'Technical', tier: 'topic', description: 'Code and systems.' },
    {
      id: 'demo-roadmap',
      name: 'Roadmap',
      tier: 'topic',
      description: 'What we build next, and when.',
    },
    { id: 'demo-hiring', name: 'Hiring', tier: 'topic', description: 'Candidates and the loop.' },
  ],
};

const MEETINGS: DemoMeeting[] = [
  {
    title: 'Team standup',
    hoursAgo: 1.5,
    booked: { offset: -1, minutes: 15 },
    speakers: [
      { ref: ME, label: 'Me', named: true },
      { ref: remote('A'), label: 'Priya Shah', named: true },
      { ref: remote('B'), label: 'Jordan Lee', named: true },
      { ref: remote('C'), label: 'Speaker 3', named: false },
    ],
    rounds: 2,
    minutes: 17,
    lines: [
      {
        who: remote('A'),
        text: 'Morning. Yesterday I finished the export path, and the tests are green now.',
      },
      { who: ME, text: 'Nice. Anything blocking the release?' },
      {
        who: remote('A'),
        text: 'Only the migration review. Jordan, did you get a chance to look?',
      },
      { who: remote('B'), text: 'Halfway through. I will finish it after this.', overlapped: true },
      { who: ME, text: 'Mm-hm.', overlapped: true },
      {
        who: remote('C'),
        text: 'I am still chasing the flaky upload test. It fails about one run in twenty.',
        speakerConfidence: 0.42,
      },
      { who: ME, text: 'Pair with Priya after lunch, she saw the same thing last month.' },
      { who: remote('B'), text: 'Today I am on the timeline view, then the speaker lanes.' },
    ],
    summary:
      'Priya finished the export path; the release waits on Jordan reviewing the migration. A flaky upload test fails about one run in twenty, and will be paired on after lunch. Jordan moves on to the timeline view and speaker lanes.',
    tags: ['starter-work', 'starter-standup'],
  },
  {
    title: '1:1 with Priya',
    hoursAgo: 26,
    booked: { offset: 0, minutes: 30 },
    speakers: [
      { ref: ME, label: 'Me', named: true },
      { ref: remote('A'), label: 'Priya Shah', named: true },
    ],
    rounds: 5,
    minutes: 28,
    lines: [
      { who: ME, text: 'How are you feeling about the quarter so far?' },
      {
        who: remote('A'),
        text: 'Good, mostly. The export work was bigger than we thought, but it is landing.',
      },
      { who: ME, text: 'What would make the next one easier?' },
      { who: remote('A'), text: 'Earlier design reviews. We found the hard part in week three.' },
      { who: ME, text: 'Right.', overlapped: true },
      { who: remote('A'), text: 'And I would like to lead the next project, if there is room.' },
      {
        who: ME,
        text: 'There is. Let us write down what that looks like before the planning meeting.',
      },
    ],
    summary:
      'Priya feels good about the quarter; export work ran larger than planned. She asked for earlier design reviews and to lead the next project. Agreed to write down what leading it means before planning.',
    tags: ['starter-work', 'starter-one-on-one'],
  },
  {
    title: 'Timeline design review',
    hoursAgo: 72,
    booked: { offset: 2, minutes: 45 },
    speakers: [
      { ref: ME, label: 'Me', named: true },
      { ref: remote('A'), label: 'Jordan Lee', named: true },
      { ref: remote('B'), label: 'Mei Chen', named: true },
    ],
    rounds: 6,
    minutes: 53,
    lines: [
      {
        who: remote('A'),
        text: 'This is the timeline: one bar for the whole meeting, coloured by speaker.',
      },
      { who: remote('B'), text: 'Can I click a point and jump the transcript there?' },
      { who: remote('A'), text: 'Yes, and it shows which part of the meeting you are reading.' },
      { who: ME, text: 'What happens with crosstalk?', overlapped: true },
      {
        who: remote('B'),
        text: 'Both of them, I think, the shorter one drawn on top.',
        overlapped: true,
        textConfidence: 0.3,
      },
      {
        who: remote('A'),
        text: 'Shortest drawn last, so a quick "yes" stays visible over a long turn.',
      },
      { who: ME, text: 'And the per-speaker lanes?', gap: 75 },
      { who: remote('A'), text: 'Expand the card. Each person gets a lane with their talk time.' },
    ],
    summary:
      'Jordan walked through the timeline: one bar coloured by speaker, clicking jumps the transcript, and the visible part of the meeting is outlined. Crosstalk draws the shorter turn on top. Expanding the card shows a lane per speaker with talk time.',
    tags: ['starter-work', 'demo-review', 'starter-technical'],
  },
  {
    title: 'Interview: backend engineer',
    hoursAgo: 24 * 9,
    booked: { offset: 0, minutes: 60 },
    speakers: [
      { ref: ME, label: 'Me', named: true },
      { ref: remote('A'), label: 'Sam Okafor', named: true },
    ],
    rounds: 7,
    minutes: 57,
    lines: [
      { who: ME, text: 'Tell me about a system you designed that you are proud of.' },
      {
        who: remote('A'),
        text: 'A queue for video transcoding. The interesting part was retries without duplicates.',
      },
      { who: ME, text: 'How did you make retries safe?' },
      {
        who: remote('A'),
        text: 'Idempotency keys, and a lease with a heartbeat so a dead worker gives its job back.',
      },
      { who: ME, text: 'What would you change now?' },
      {
        who: remote('A'),
        text: 'Better visibility. We could not tell a slow job from a stuck one.',
      },
    ],
    summary:
      'Sam described a video transcoding queue built around safe retries: idempotency keys and heartbeat leases. In hindsight Sam would add visibility to tell slow jobs from stuck ones.',
    tags: ['starter-work', 'starter-interview', 'demo-hiring'],
  },
  {
    title: 'Weekend app planning',
    hoursAgo: 24 * 40,
    speakers: [
      { ref: ME, label: 'Me', named: true },
      { ref: remote('A'), label: 'Alex Rivera', named: true },
    ],
    rounds: 3,
    minutes: 35,
    lines: [
      { who: remote('A'), text: 'So what is the smallest version we could ship?' },
      { who: ME, text: 'Lists and reminders. Sharing can wait.' },
      { who: remote('A'), text: 'Agreed. I can do the sync if you take the interface.' },
      { who: ME, text: 'Deal. Let us aim for the end of the month.' },
    ],
    summary:
      'Alex and I scoped the smallest shippable version of the weekend app: lists and reminders, sharing later. Alex takes sync, I take the interface; aiming for the end of the month.',
    tags: ['demo-side-project', 'demo-roadmap'],
  },
  {
    title: 'Planning offsite',
    hoursAgo: 24 * 400,
    booked: { offset: 0, minutes: 90 },
    speakers: [
      { ref: ME, label: 'Me', named: true },
      { ref: remote('A'), label: 'Priya Shah', named: true },
      { ref: remote('B'), label: 'Jordan Lee', named: true },
      { ref: remote('C'), label: 'Mei Chen', named: true },
      { ref: remote('D'), label: 'Speaker 5', named: false },
    ],
    rounds: 4,
    minutes: 84,
    lines: [
      { who: ME, text: 'Three themes for next year: reliability, the web library, and search.' },
      {
        who: remote('A'),
        text: 'Reliability first. The upload failures cost us the most support time.',
      },
      { who: remote('C'), text: 'The web library unlocks everyone who is not on a Mac.' },
      { who: remote('B'), text: 'Search depends on both, so it goes last.' },
      { who: remote('D'), text: 'Can we get a rough size for each?', speakerConfidence: 0.35 },
      { who: ME, text: 'One quarter each, reliability starting now.' },
    ],
    summary:
      'Next year: reliability first (upload failures cost the most support time), then the web library, then search, which depends on both. Roughly a quarter each.',
    tags: ['starter-work', 'demo-roadmap'],
  },
  {
    title: 'Incident review: upload outage',
    hoursAgo: 3,
    booked: { offset: 1, minutes: 45 },
    speakers: [
      { ref: ME, label: 'Me', named: true },
      { ref: remote('A'), label: 'Priya Shah', named: true },
      { ref: remote('B'), label: 'Jordan Lee', named: true },
      { ref: remote('C'), label: 'Mei Chen', named: true },
      { ref: remote('D'), label: 'Sam Ortiz', named: true },
      { ref: remote('E'), label: 'Remote 6', named: false },
    ],
    rounds: 0,
    minutes: 0,
    lines: [],
    build: busyTranscript,
    summary:
      'Uploads timed out for large libraries because the connection pool was capped at twenty; retries without jitter made it worse, and customers noticed before the alerts did. The pool goes up today, with jitter on the backoff, a queue-depth alert and a reproducing load test before the proper fix next sprint. Someone owns the status page during incidents from now on.',
    tags: ['starter-work', 'starter-technical'],
  },
];

/**
 * A long, crowded meeting laid out procedurally rather than from a script:
 * six people talking back to back for about 50 minutes, with what makes a
 * real transcript hard to draw. Murmured "mm-hm"s inside someone's turn
 * (folded in as asides), interruptions that take the floor mid-turn (the turn
 * splits and "continues"), handoffs that start before the last turn ends,
 * crosstalk the recognizer could not separate, unsure attributions, a few
 * long monologues and a coffee break. Every line has word timings, as Scribe
 * writes them, so the rendering can split turns at the word.
 *
 * Seeded, so every run lays the same meeting out the same way.
 */
function busyTranscript(): Utterance[] {
  let seed = 7;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const between = (lo: number, hi: number) => lo + random() * (hi - lo);

  const people = [ME, remote('A'), remote('B'), remote('C'), remote('D'), remote('E')];
  // Who talks how much: the incident lead and the on-call engineer dominate.
  const weights = [3, 5, 4, 2, 1.5, 1];
  const talker = (not: SpeakerRef | null) => {
    for (;;) {
      let roll = random() * weights.reduce((a, b) => a + b, 0);
      const who = people.find((_, i) => (roll -= weights[i]!) < 0) ?? people[0]!;
      if (who !== not) return who;
    }
  };

  const sentences = [
    'The first page fired at two forty and the dashboard was already red by then.',
    'Uploads were timing out for anyone with a library over a few gigabytes.',
    'We rolled back the proxy change but the error rate barely moved.',
    'The real culprit was the connection pool, it was capped at twenty.',
    'I think we need an alert on queue depth, not just on errors.',
    'Customers noticed before we did, which is the part that bothers me.',
    'The retry logic made it worse, every client hammered us at once.',
    'We should add jitter to the backoff, that one is cheap.',
    'Can we get the timeline of who did what into the doc today?',
    'The runbook said to restart the workers, which cleared it for ten minutes.',
    'Disk on the database host was fine the whole time, I checked twice.',
    'Let us not blame the deploy, it was the traffic spike from the import.',
    'I would like a load test that reproduces this before we change anything else.',
    'Support had forty tickets in an hour, most of them the same question.',
    'The status page went up late, we need someone owning that during incidents.',
    'My worry is that the fix hides the problem instead of removing it.',
    'We can raise the pool size today and do the proper fix next sprint.',
    'Who is on call next week, and do they know about this?',
    'The metrics we have are per host, we could not see the pool at all.',
    'I will write up the action items and share them after this.',
  ];
  const backchannels = ['Mm-hm.', 'Yeah.', 'Right.', 'Sure.', 'Okay.', 'Yep, yep.', 'Uh-huh.'];
  const interjections = [
    'Sorry, can I jump in here for a second?',
    'Wait, was that before or after the rollback?',
    'Hold on, that is not what the logs say.',
    'Just to add to that, support saw the same thing.',
  ];

  const utterances: Utterance[] = [];
  const say = (who: SpeakerRef, start: number, text: string, extra: Partial<Utterance> = {}) => {
    const list = text.split(/\s+/);
    const pace = between(0.32, 0.45);
    const tokens = list.map((word, i) => ({
      text: word,
      start: start + i * pace,
      end: start + i * pace + pace * 0.85,
    }));
    const u: Utterance = {
      start,
      end: tokens[tokens.length - 1]!.end,
      speaker: who,
      text,
      speakerConfidence: between(0.75, 0.98),
      overlapped: false,
      tokens,
      ...extra,
    };
    utterances.push(u);
    return u;
  };
  const sentencesOf = (n: number) => Array.from({ length: n }, () => pick(sentences)).join(' ');

  let t = 4;
  let previous: SpeakerRef | null = null;
  const end = 50 * 60;
  let hadBreak = false;
  while (t < end) {
    // The coffee break, two thirds in.
    if (!hadBreak && t > end * 0.62) {
      hadBreak = true;
      t += 150;
    }
    const who = talker(previous);
    const roll = random();
    // Mostly a few sentences; now and then a long monologue.
    const length = roll < 0.07 ? 14 + Math.floor(random() * 10) : 1 + Math.floor(random() * 4);
    // A handoff that starts before the last turn finished.
    const last = utterances[utterances.length - 1];
    const handoff = last !== undefined && random() < 0.2;
    const start = handoff ? last.end - between(0.4, 1.2) : t + between(0.15, 1.4);
    const uncertain = random() < 0.08;
    const turn = say(who, start, sentencesOf(length), {
      overlapped: handoff,
      ...(uncertain ? { speakerConfidence: between(0.2, 0.45) } : {}),
    });
    if (handoff) last!.overlapped = true;

    // Inside a longer turn: murmurs, and sometimes someone takes the floor.
    if (turn.end - turn.start > 8) {
      const murmurs = 1 + Math.floor(random() * 3);
      for (let i = 0; i < murmurs; i += 1) {
        const at = between(turn.start + 2, turn.end - 3);
        const b = say(talker(who), at, pick(backchannels), { overlapped: true });
        b.end = Math.min(b.end, at + 1.5);
      }
      if (random() < 0.45) {
        const at = between(turn.start + 3, turn.end - 6);
        const cut = say(talker(who), at, pick(interjections), { overlapped: true });
        // Still inside the turn, and long enough to be a turn of its own.
        if (cut.end > turn.end - 1) turn.end = cut.end + 1;
      }
    }
    // Two people at once, unintelligible.
    if (random() < 0.04) {
      say(talker(who), turn.end - 0.8, 'no I mean the the other', {
        overlapped: true,
        textConfidence: 0.18,
      });
    }
    previous = who;
    t = Math.max(t, ...utterances.map((u) => u.end));
  }
  // Scribe writes utterances in start order; the rendering relies on it.
  return utterances.sort((a, b) => a.start - b.start);
}

const words = (text: string) => text.split(/\s+/).length;

/** Lays a script out in time: each line lasts by its length, gaps between. */
function transcriptFor(meetingId: string, m: DemoMeeting): Transcript {
  if (m.build !== undefined) {
    return {
      meetingID: meetingId,
      speakers: m.speakers.map((s) => ({ ref: s.ref, label: s.label })),
      utterances: m.build(),
    };
  }
  const utterances: Utterance[] = [];
  let t = 2;
  for (let round = 0; round < m.rounds; round += 1) {
    for (const line of m.lines) {
      const length = Math.max(1, words(line.text) * 0.42);
      // Overlapped speech starts inside the turn before it.
      const start = line.overlapped && utterances.length > 0 ? t - 1.2 : t + (line.gap ?? 0.6);
      utterances.push({
        start,
        end: start + length,
        speaker: line.who,
        text: line.text,
        speakerConfidence: line.speakerConfidence ?? 0.93,
        ...(line.textConfidence === undefined ? {} : { textConfidence: line.textConfidence }),
        overlapped: line.overlapped ?? false,
        tokens: [],
      });
      t = Math.max(t, start + length);
    }
    t += 4;
  }
  // Spread the lines over the meeting's length: pauses grow, speech keeps
  // its pace, and an overlapped line still starts inside the turn before it.
  const factor = Math.max(1, (m.minutes * 60 - 5) / t);
  let previousEnd = 0;
  for (const u of utterances) {
    const length = u.end - u.start;
    u.start = u.overlapped ? Math.max(0, previousEnd - 1.2) : u.start * factor;
    u.end = u.start + length;
    previousEnd = Math.max(previousEnd, u.end);
  }
  return {
    meetingID: meetingId,
    speakers: m.speakers.map((s) => ({ ref: s.ref, label: s.label })),
    utterances,
  };
}

async function main(): Promise<void> {
  const { libraryKey } = await client.unlock({ token: cache.deviceToken, password, secretKey });
  const put = async (scope: string, kind: string, value: unknown) => {
    const plain = Buffer.from(JSON.stringify(value), 'utf8');
    if (scope === 'library') {
      const current = await client.getLibraryBlob({ token: cache.deviceToken, kind });
      const ifMatch = current.status === 200 ? Number(current.etag?.replace(/"/g, '')) : null;
      const revision = (ifMatch ?? 0) + 1;
      const bytes = seal(libraryKey, plain, blobAad(cache.libraryId, scope, kind, revision));
      return client.putLibraryBlob({ token: cache.deviceToken, kind, bytes, ifMatch });
    }
    const bytes = seal(libraryKey, plain, blobAad(cache.libraryId, scope, kind, 1));
    return client.putMeetingBlob({
      token: cache.deviceToken,
      meetingId: scope,
      kind,
      bytes,
      ifMatch: null,
    });
  };

  const tagList = await put('library', 'tag-list', TAG_LIST);
  if (tagList.status !== 200 && tagList.status !== 201)
    throw new Error(`tag-list: ${tagList.status}`);

  // `--only "Title"` seeds just that meeting, so a new one can be added to a
  // vault that already has the rest.
  const only = process.argv.indexOf('--only');
  const wanted = only === -1 ? null : process.argv[only + 1];
  for (const m of MEETINGS.filter((x) => wanted == null || x.title === wanted)) {
    const id = crypto.randomUUID();
    const transcript = transcriptFor(id, m);
    const last = transcript.utterances[transcript.utterances.length - 1]!;
    const started = new Date(Date.now() - m.hoursAgo * 3600_000);
    const duration = Math.round(last.end + 3);
    const manifest: Manifest = {
      meetingID: id,
      title: m.title,
      startedAt: started.toISOString(),
      endedAt: new Date(started.getTime() + duration * 1000).toISOString(),
      duration,
      speakerCount: transcript.speakers.length,
      sampleRate: 16000,
      bleedWindows: [],
      ...(m.booked
        ? {
            scheduledStart: new Date(started.getTime() - m.booked.offset * 60_000).toISOString(),
            scheduledEnd: new Date(
              started.getTime() + (m.booked.minutes - m.booked.offset) * 60_000
            ).toISOString(),
            titleOrigin: 'calendar' as const,
            // The invitees: the named people other than the owner.
            attendeeNames: m.speakers
              .filter((s) => s.named && s.label !== 'Me')
              .map((s) => s.label),
          }
        : { titleOrigin: 'adHoc' as const }),
    };
    const labels = {
      entries: m.speakers
        .filter((s) => s.named && s.ref.stream === 'system')
        .map((s) => ({ ref: s.ref, name: s.label, origin: { human: {} } })),
    };
    const summary = {
      meetingID: id,
      text: m.summary,
      generatedAt: new Date().toISOString(),
      transcriptFingerprint: fingerprint(transcript),
      summarizerVersion: 2,
    };
    const tags = {
      applied: m.tags.map((tagID) => ({ tagID, origin: 'auto' })),
      removed: [],
      dismissed: [],
      taggerVersion: 3,
      fingerprint: fingerprint(transcript),
    };
    for (const [kind, value] of [
      ['manifest', manifest],
      ['transcript', transcript],
      ['labels', labels],
      ['summary', summary],
      ['tags', tags],
    ] as const) {
      const res = await put(id, kind, value);
      if (res.status !== 201) throw new Error(`${m.title} ${kind}: ${res.status}`);
    }
    console.log(
      `${m.title}: ${transcript.utterances.length} lines, ${Math.round(duration / 60)} min`
    );
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
