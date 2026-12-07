/**
 * The assistant activity log (assistant activity design): one entry per
 * `tools/call`, written inside the request before the answer goes out, so no
 * assistant reads a meeting without leaving a trace. The time, assistant, tool
 * and outcome are plain; what the call asked for and got back is sealed under
 * the Library Key, which the vault holds only for the length of the call.
 */
import * as crypto from 'crypto';

import type { Prisma, PrismaClient } from '@prisma/client';

import { assistantCallAad, open, seal } from '../crypto/seal';
import type {
  MeetingDetailPayload,
  MeetingListPayload,
  SearchPayload,
  SpeakerListPayload,
  TranscriptPayload,
} from './queries/payloads';
import { clientDisplay } from './tokens';
import { TOOLS } from './tools';

/** How long an entry is kept. */
export const ACTIVITY_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
/** The most entries one library keeps; past it the oldest go first. */
export const ACTIVITY_CAP = 50_000;
/** Argument strings longer than this are cut. */
const MAX_ARGUMENT_LENGTH = 500;
/** Argument lists longer than this are cut. */
const MAX_ARGUMENT_ITEMS = 50;
/** Meetings named per entry; `counts` keeps the true totals. */
const MAX_MEETINGS = 100;
/** Hit lines named per meeting for a search. */
const MAX_UTTERANCES = 20;

/** `ok`: answered. `error`: refused with a message the assistant saw. `failed`: a bug here. */
export type CallOutcome = 'ok' | 'error' | 'failed';

/** A meeting a call returned; for a search, its hit lines (the first 20) and the true count. */
export type ReturnedMeeting = {
  meetingId: string;
  title: string;
  utterances?: number[];
  hits?: number;
};

/** The sealed part of an entry. */
export type CallDetails = {
  arguments: Record<string, unknown>;
  returned: ReturnedMeeting[];
  counts: { meetings: number; hits?: number; utterances?: number; people?: number };
  /** The first and last line a transcript read returned. */
  lines?: { first: number; last: number };
  /** The message the assistant saw, for `error`. */
  error?: string;
  /** The size of the answer, in bytes of JSON. */
  bytes?: number;
  /** The name asked for, when the vault serves no such tool (the plain column says `unknown`). */
  requestedTool?: string;
};

export type CallRecord = {
  tool: string;
  outcome: CallOutcome;
  at: number;
  durationMs: number;
  details: CallDetails;
};

const trim = (value: unknown): unknown => {
  if (typeof value === 'string') {
    return value.length > MAX_ARGUMENT_LENGTH ? value.slice(0, MAX_ARGUMENT_LENGTH) : value;
  }
  if (Array.isArray(value)) return value.slice(0, MAX_ARGUMENT_ITEMS).map(trim);
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
  // Objects are not a declared parameter shape: keep that one was sent, not what.
  return '[object]';
};

/** The declared arguments the tool looked at (`Arguments.read`), trimmed. */
export function keptArguments(
  raw: Record<string, unknown> | undefined,
  read: ReadonlySet<string>
): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  for (const key of [...read].sort()) {
    if (raw !== undefined && Object.hasOwn(raw, key) && raw[key] !== undefined) {
      kept[key] = trim(raw[key]);
    }
  }
  return kept;
}

/** Meetings in first-seen order, each with its lines (capped), from `(id, title, line?)` triples. */
function byMeeting(
  rows: Array<{ meeting_id: string; title: string; line?: number }>,
  withLines: boolean
): ReturnedMeeting[] {
  const meetings = new Map<string, ReturnedMeeting>();
  for (const row of rows) {
    let meeting = meetings.get(row.meeting_id);
    if (meeting === undefined) {
      meeting = { meetingId: row.meeting_id, title: row.title };
      if (withLines) {
        meeting.utterances = [];
        meeting.hits = 0;
      }
      meetings.set(row.meeting_id, meeting);
    }
    if (row.line !== undefined) {
      meeting.hits = (meeting.hits ?? 0) + 1;
      if (meeting.utterances!.length < MAX_UTTERANCES) meeting.utterances!.push(row.line);
    }
  }
  return [...meetings.values()];
}

/** What a successful answer gave the assistant, read from its payload. */
export function returnedBy(
  tool: string,
  payload: unknown
): Pick<CallDetails, 'returned' | 'counts' | 'lines'> {
  switch (tool) {
    case 'search_transcripts': {
      const { hits } = payload as SearchPayload;
      const returned = byMeeting(
        hits.map((h) => ({ meeting_id: h.meeting_id, title: h.title, line: h.utterance_index })),
        true
      );
      return {
        returned: returned.slice(0, MAX_MEETINGS),
        counts: { meetings: returned.length, hits: hits.length },
      };
    }
    case 'list_meetings': {
      const { meetings } = payload as MeetingListPayload;
      const returned = byMeeting(meetings, false);
      return { returned: returned.slice(0, MAX_MEETINGS), counts: { meetings: returned.length } };
    }
    case 'get_transcript': {
      const t = payload as TranscriptPayload;
      const first = t.utterances[0]?.index;
      const last = t.utterances[t.utterances.length - 1]?.index;
      return {
        returned: [{ meetingId: t.meeting_id, title: t.title }],
        counts: { meetings: 1, utterances: t.utterances.length },
        ...(first !== undefined && last !== undefined ? { lines: { first, last } } : {}),
      };
    }
    case 'get_meeting': {
      const m = payload as MeetingDetailPayload;
      return { returned: [{ meetingId: m.meeting_id, title: m.title }], counts: { meetings: 1 } };
    }
    case 'list_speakers': {
      const { people } = payload as SpeakerListPayload;
      const returned = byMeeting(
        people.flatMap((p) => p.appearances),
        false
      );
      return {
        returned: returned.slice(0, MAX_MEETINGS),
        counts: { meetings: returned.length, people: people.length },
      };
    }
    default:
      return { returned: [], counts: { meetings: 0 } };
  }
}

/** Seals and stores one entry, then drops what is past the retention or the cap. */
export async function recordCall(
  prisma: PrismaClient,
  input: { libraryId: string; clientId: string; libraryKey: Buffer; record: CallRecord }
): Promise<string> {
  const { libraryId, clientId, libraryKey, record } = input;
  const id = crypto.randomUUID();
  const details = seal(
    libraryKey,
    Buffer.from(JSON.stringify(record.details), 'utf8'),
    assistantCallAad(libraryId, id)
  );
  await prisma.assistantCall.create({
    data: {
      id,
      libraryId,
      clientId,
      at: record.at,
      tool: record.tool,
      outcome: record.outcome,
      durationMs: record.durationMs,
      details: new Uint8Array(details),
    },
  });
  await pruneCalls(prisma, libraryId, record.at);
  return id;
}

/** Deletes entries past the retention, and the oldest past the cap. */
export async function pruneCalls(
  prisma: PrismaClient,
  libraryId: string,
  now: number,
  cap: number = ACTIVITY_CAP
): Promise<void> {
  await prisma.assistantCall.deleteMany({ where: { at: { lt: now - ACTIVITY_RETENTION_MS } } });
  const over = (await prisma.assistantCall.count({ where: { libraryId } })) - cap;
  if (over <= 0) return;
  const oldest = await prisma.assistantCall.findMany({
    where: { libraryId },
    orderBy: [{ at: 'asc' }, { id: 'asc' }],
    take: over,
    select: { id: true },
  });
  await prisma.assistantCall.deleteMany({ where: { id: { in: oldest.map((r) => r.id) } } });
}

/** Opens one entry's details: for tests and the demo seed (the browser does its own). */
export function openCallDetails(
  libraryKey: Buffer,
  libraryId: string,
  id: string,
  sealed: Buffer
): CallDetails {
  return JSON.parse(
    open(libraryKey, sealed, assistantCallAad(libraryId, id)).toString('utf8')
  ) as CallDetails;
}

const SERVED_TOOLS = new Set(TOOLS.map((tool) => tool.name));

/** The plain `tool` column: a served tool's name, else `unknown` (the name is the assistant's text). */
export const toolColumn = (name: string): string => (SERVED_TOOLS.has(name) ? name : 'unknown');

export type AssistantSummary = {
  clientId: string;
  /** What the owner calls it: their rename, or else the name it registered with. */
  clientName: string;
  /** The name it registered with, which a rename does not change. */
  registeredName: string;
  clientUri: string | null;
  /** The live grant, or null once revoked. */
  grantId: string | null;
  connectedAt: number | null;
  lastUsedAt: number | null;
  /** Calls in the retention window. */
  callCount: number;
  /** Calls in the last seven days. */
  callsThisWeek: number;
  lastCallAt: number | null;
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Every assistant with a live grant or a call still in the log: the connected
 * ones in the order they were approved, then the disconnected ones, most
 * recently active first.
 */
export async function listAssistants(
  prisma: PrismaClient,
  now: number
): Promise<AssistantSummary[]> {
  const since = now - ACTIVITY_RETENTION_MS;
  const [grants, totals, week] = await Promise.all([
    prisma.mcpGrant.findMany({ orderBy: { createdAt: 'asc' } }),
    prisma.assistantCall.groupBy({
      by: ['clientId'],
      where: { at: { gte: since } },
      _count: { _all: true },
      _max: { at: true },
    }),
    prisma.assistantCall.groupBy({
      by: ['clientId'],
      where: { at: { gte: now - WEEK_MS } },
      _count: { _all: true },
    }),
  ]);
  const ids = [...new Set([...grants.map((g) => g.clientId), ...totals.map((t) => t.clientId)])];
  const clients = await prisma.mcpClient.findMany({
    where: { clientId: { in: ids } },
    select: { clientId: true, metadata: true, name: true },
  });
  const display = (clientId: string) => {
    const row = clients.find((c) => c.clientId === clientId);
    if (row === undefined) {
      return {
        clientName: 'Unknown assistant',
        registeredName: 'Unknown assistant',
        clientUri: null,
      };
    }
    const registered = clientDisplay(row.metadata);
    return {
      clientName: row.name ?? registered.clientName,
      registeredName: registered.clientName,
      clientUri: registered.clientUri,
    };
  };
  const summary = (
    clientId: string
  ): Omit<AssistantSummary, 'grantId' | 'connectedAt' | 'lastUsedAt'> => {
    const total = totals.find((t) => t.clientId === clientId);
    return {
      clientId,
      ...display(clientId),
      callCount: total?._count._all ?? 0,
      callsThisWeek: week.find((w) => w.clientId === clientId)?._count._all ?? 0,
      lastCallAt: total?._max.at ?? null,
    };
  };
  const connected = grants.map((g) => ({
    ...summary(g.clientId),
    grantId: g.id,
    connectedAt: g.createdAt,
    lastUsedAt: g.lastUsedAt,
  }));
  const granted = new Set(grants.map((g) => g.clientId));
  const disconnected = totals
    .filter((t) => !granted.has(t.clientId))
    .sort((a, b) => (b._max.at ?? 0) - (a._max.at ?? 0))
    .map((t) => ({ ...summary(t.clientId), grantId: null, connectedAt: null, lastUsedAt: null }));
  return [...connected, ...disconnected];
}

export type CallEntry = {
  id: string;
  at: number;
  tool: string;
  outcome: string;
  durationMs: number;
  /** Sealed `CallDetails`, base64. */
  details: string;
};

/** The longest page of calls. */
export const MAX_CALLS_PAGE = 200;

/**
 * One assistant's calls, newest first, a page at a time. `before` is the last
 * entry of the previous page, as `<at>:<id>`.
 */
export async function listCalls(
  prisma: PrismaClient,
  input: { clientId: string; before?: string; limit?: number; now: number }
): Promise<{ calls: CallEntry[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(input.limit ?? 100, 1), MAX_CALLS_PAGE);
  const where: Prisma.AssistantCallWhereInput = {
    clientId: input.clientId,
    at: { gte: input.now - ACTIVITY_RETENTION_MS },
  };
  const split = input.before?.indexOf(':') ?? -1;
  if (input.before !== undefined && split > 0) {
    const at = Number(input.before.slice(0, split));
    const id = input.before.slice(split + 1);
    if (Number.isFinite(at) && id !== '') {
      where.OR = [{ at: { lt: at } }, { at, id: { lt: id } }];
    }
  }
  const rows = await prisma.assistantCall.findMany({
    where,
    orderBy: [{ at: 'desc' }, { id: 'desc' }],
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    calls: page.map((r) => ({
      id: r.id,
      at: r.at,
      tool: r.tool,
      outcome: r.outcome,
      durationMs: r.durationMs,
      details: Buffer.from(r.details).toString('base64'),
    })),
    nextCursor: rows.length > limit && last !== undefined ? `${last.at}:${last.id}` : null,
  };
}

/**
 * Rename: the owner's own name for an assistant, shown in place of the one it
 * registered with. Blank goes back to the registered name. False when the
 * vault has no such assistant.
 */
export async function renameAssistant(
  prisma: PrismaClient,
  clientId: string,
  name: string | null
): Promise<boolean> {
  const { count } = await prisma.mcpClient.updateMany({ where: { clientId }, data: { name } });
  return count > 0;
}
