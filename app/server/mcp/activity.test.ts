import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createHarness, type Harness } from '../test-support/harness';
import { createOwner, VaultClient, writeSetupCode, type Owner } from '../test-support/vault-client';
import {
  ACTIVITY_RETENTION_MS,
  keptArguments,
  openCallDetails,
  pruneCalls,
  recordCall,
  returnedBy,
  toolColumn,
  type CallDetails,
} from './activity';
import { connectMcpClient, mintTokens } from './test-support';
import { deleteGrant } from './tokens';

vi.mock('../logger');

let h: Harness;
let owner: Owner;
let client: VaultClient;
let session: string;

beforeAll(async () => {
  h = await createHarness({ publicUrl: 'https://vault.example' });
  client = new VaultClient(h.app);
  writeSetupCode(h.dataDir, 'test-setup-code');
  owner = await createOwner(client, { setupCode: 'test-setup-code' });
  expect(
    (await client.login({ password: owner.password, secretKey: owner.secretKey })).status
  ).toBe(200);
  session = client.asSession();
}, 60_000);
afterAll(async () => {
  await h.close();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await h.prisma.assistantCall.deleteMany();
  await h.prisma.mcpGrant.deleteMany();
});

/** A grant and tokens; `now` for the routes' clock, else real time (the bearer check's). */
const mint = (clientId?: string, now?: number) =>
  mintTokens(h.prisma, {
    libraryId: owner.libraryId,
    libraryKey: owner.libraryKey,
    ...(now !== undefined ? { now } : {}),
    ...(clientId !== undefined ? { clientId } : {}),
  });

/** Every stored entry, oldest first, with its details opened. */
const entries = async () => {
  const rows = await h.prisma.assistantCall.findMany({ orderBy: { at: 'asc' } });
  return rows.map((row) => ({
    ...row,
    opened: openCallDetails(owner.libraryKey, owner.libraryId, row.id, Buffer.from(row.details)),
  }));
};

const details = (overrides: Partial<CallDetails> = {}): CallDetails => ({
  arguments: {},
  returned: [],
  counts: { meetings: 0 },
  ...overrides,
});

describe('recording calls over MCP', () => {
  it('logs each tool call, sealed, and nothing for the handshake or tools/list', async () => {
    const tokens = await mint();
    const mcp = await connectMcpClient(h.app, tokens.access_token);
    try {
      await mcp.client.listTools();
      expect(await h.prisma.assistantCall.count()).toBe(0);

      await mcp.call('list_meetings', { title_contains: 'x'.repeat(600), not_a_parameter: 1 });
      await mcp.call('get_meeting', { meeting_id: 'no-such-meeting' });
      await mcp.call('delete_everything', { please: true });
    } finally {
      await mcp.close();
    }

    const [listed, missing, unknown] = await entries();
    expect(listed).toMatchObject({
      libraryId: owner.libraryId,
      clientId: 'test-client',
      tool: 'list_meetings',
      outcome: 'ok',
    });
    // Only declared parameters are kept, and long strings are cut.
    expect(listed!.opened.arguments).toEqual({ title_contains: 'x'.repeat(500) });
    expect(listed!.opened).toMatchObject({ returned: [], counts: { meetings: 0 } });
    expect(listed!.opened.bytes).toBeGreaterThan(0);

    expect(missing).toMatchObject({ tool: 'get_meeting', outcome: 'error' });
    expect(missing!.opened.error).toEqual(expect.any(String));
    expect(missing!.opened.arguments).toEqual({ meeting_id: 'no-such-meeting' });

    // A name the vault does not serve is the assistant's text: sealed, not plain.
    expect(unknown).toMatchObject({ tool: 'unknown', outcome: 'error' });
    expect(unknown!.opened.requestedTool).toBe('delete_everything');
    expect(Buffer.from(unknown!.details).includes(Buffer.from('delete_everything'))).toBe(false);
  });

  it('a call whose entry cannot be written fails, rather than answering unlogged', async () => {
    const tokens = await mint();
    vi.spyOn(h.prisma.assistantCall, 'create').mockRejectedValueOnce(new Error('disk full'));
    const mcp = await connectMcpClient(h.app, tokens.access_token);
    try {
      await expect(mcp.call('list_meetings')).rejects.toThrow();
    } finally {
      await mcp.close();
    }
  });
});

describe('sealing', () => {
  it('an entry opens only under its own id and library', async () => {
    const id = await recordCall(h.prisma, {
      libraryId: owner.libraryId,
      clientId: 'c',
      libraryKey: owner.libraryKey,
      record: {
        tool: 'list_meetings',
        outcome: 'ok',
        at: h.now.value,
        durationMs: 3,
        details: details(),
      },
    });
    const row = await h.prisma.assistantCall.findUniqueOrThrow({ where: { id } });
    const sealed = Buffer.from(row.details);
    expect(openCallDetails(owner.libraryKey, owner.libraryId, id, sealed)).toEqual(details());
    expect(() =>
      openCallDetails(owner.libraryKey, owner.libraryId, 'another-id', sealed)
    ).toThrow();
    expect(() => openCallDetails(owner.libraryKey, 'another-library', id, sealed)).toThrow();
  });
});

describe('retention', () => {
  const insert = (at: number) =>
    recordCall(h.prisma, {
      libraryId: owner.libraryId,
      clientId: 'c',
      libraryKey: owner.libraryKey,
      record: { tool: 'list_meetings', outcome: 'ok', at, durationMs: 1, details: details() },
    });

  it('drops entries older than 90 days on the next write', async () => {
    const now = h.now.value;
    await insert(now - ACTIVITY_RETENTION_MS - 1);
    await insert(now - ACTIVITY_RETENTION_MS + 1000);
    await insert(now);
    expect((await entries()).map((e) => e.at)).toEqual([now - ACTIVITY_RETENTION_MS + 1000, now]);
  });

  it('keeps at most the cap, dropping the oldest', async () => {
    const now = h.now.value;
    for (let i = 0; i < 5; i += 1) await insert(now + i);
    await pruneCalls(h.prisma, owner.libraryId, now + 5, 3);
    expect((await entries()).map((e) => e.at)).toEqual([now + 2, now + 3, now + 4]);
  });
});

describe('the activity routes', () => {
  const record = (clientId: string, at: number) =>
    recordCall(h.prisma, {
      libraryId: owner.libraryId,
      clientId,
      libraryKey: owner.libraryKey,
      record: { tool: 'search_transcripts', outcome: 'ok', at, durationMs: 1, details: details() },
    });

  it('lists connected assistants, then disconnected ones that still have a log', async () => {
    const connected = await mint('test-client', h.now.value);
    const gone = await mint('gone-client', h.now.value);
    const day = 24 * 60 * 60 * 1000;
    await record('test-client', h.now.value - 10 * day);
    await record('test-client', h.now.value - 1000);
    await record('gone-client', h.now.value - 2000);
    await deleteGrant(h.prisma, gone.grantId);

    const res = await client.mcpAssistants(session);
    expect(res.status).toBe(200);
    expect(res.body.assistants).toEqual([
      {
        clientId: 'test-client',
        clientName: 'Test Assistant',
        registeredName: 'Test Assistant',
        clientUri: 'https://assistant.example',
        grantId: connected.grantId,
        connectedAt: h.now.value,
        lastUsedAt: null,
        callCount: 2,
        callsThisWeek: 1,
        lastCallAt: h.now.value - 1000,
      },
      expect.objectContaining({
        clientId: 'gone-client',
        grantId: null,
        callCount: 1,
        lastCallAt: h.now.value - 2000,
      }),
    ]);
  });

  it('renames an assistant, keeps its registered name, and blank restores it', async () => {
    await mint('test-client', h.now.value);
    const renamed = await client.renameMcpAssistant(session, 'test-client', '  Work Claude  ');
    expect(renamed.status).toBe(200);
    expect((await client.mcpAssistants(session)).body.assistants![0]).toMatchObject({
      clientName: 'Work Claude',
      registeredName: 'Test Assistant',
    });
    expect((await client.renameMcpAssistant(session, 'test-client', ' ')).status).toBe(200);
    expect((await client.mcpAssistants(session)).body.assistants![0]).toMatchObject({
      clientName: 'Test Assistant',
    });
    expect((await client.renameMcpAssistant(session, 'nope', 'x')).status).toBe(404);
    expect((await client.renameMcpAssistant(session, 'test-client', 'x'.repeat(65))).status).toBe(
      400
    );
  });

  it('pages one assistant’s calls, newest first', async () => {
    for (let i = 0; i < 5; i += 1) await record('test-client', h.now.value - i);
    await record('other-client', h.now.value);

    const first = await client.mcpAssistantCalls(session, 'test-client', { limit: 2 });
    expect(first.status).toBe(200);
    expect(first.body.calls!.map((c) => c.at)).toEqual([h.now.value, h.now.value - 1]);
    const call = first.body.calls![0]!;
    expect(call.tool).toBe('search_transcripts');
    expect(
      openCallDetails(
        owner.libraryKey,
        owner.libraryId,
        call.id,
        Buffer.from(call.details, 'base64')
      )
    ).toEqual(details());

    const second = await client.mcpAssistantCalls(session, 'test-client', {
      limit: 2,
      before: first.body.nextCursor!,
    });
    const third = await client.mcpAssistantCalls(session, 'test-client', {
      limit: 2,
      before: second.body.nextCursor!,
    });
    expect(second.body.calls!.map((c) => c.at)).toEqual([h.now.value - 2, h.now.value - 3]);
    expect(third.body.calls!.map((c) => c.at)).toEqual([h.now.value - 4]);
    expect(third.body.nextCursor).toBeNull();
  });

  it('needs the owner', async () => {
    expect((await client.mcpAssistants('nope')).status).toBe(401);
    expect((await client.mcpAssistantCalls('nope', 'test-client')).status).toBe(401);
  });
});

describe('what a call returned', () => {
  it('a search: its meetings in order, with the hit lines', () => {
    const hit = (meeting_id: string, title: string, utterance_index: number) => ({
      meeting_id,
      title,
      utterance_index,
    });
    expect(
      returnedBy('search_transcripts', {
        hits: [hit('a', 'Alpha', 4), hit('b', 'Beta', 1), hit('a', 'Alpha', 9)],
      })
    ).toEqual({
      returned: [
        { meetingId: 'a', title: 'Alpha', utterances: [4, 9], hits: 2 },
        { meetingId: 'b', title: 'Beta', utterances: [1], hits: 1 },
      ],
      counts: { meetings: 2, hits: 3 },
    });
  });

  it('a transcript read: the meeting and the first and last line', () => {
    expect(
      returnedBy('get_transcript', {
        meeting_id: 'a',
        title: 'Alpha',
        utterances: [{ index: 10 }, { index: 11 }, { index: 30 }],
      })
    ).toEqual({
      returned: [{ meetingId: 'a', title: 'Alpha' }],
      counts: { meetings: 1, utterances: 3 },
      lines: { first: 10, last: 30 },
    });
  });

  it('a list, a meeting and the speakers', () => {
    expect(
      returnedBy('list_meetings', {
        meetings: [
          { meeting_id: 'a', title: 'Alpha' },
          { meeting_id: 'b', title: 'Beta' },
        ],
      }).counts
    ).toEqual({ meetings: 2 });
    expect(returnedBy('get_meeting', { meeting_id: 'a', title: 'Alpha' }).returned).toEqual([
      { meetingId: 'a', title: 'Alpha' },
    ]);
    expect(
      returnedBy('list_speakers', {
        people: [
          { appearances: [{ meeting_id: 'a', title: 'Alpha' }] },
          {
            appearances: [
              { meeting_id: 'a', title: 'Alpha' },
              { meeting_id: 'b', title: 'Beta' },
            ],
          },
        ],
      }).counts
    ).toEqual({ meetings: 2, people: 2 });
  });

  it('caps the meetings named, keeping the true count', () => {
    const meetings = Array.from({ length: 150 }, (_, i) => ({ meeting_id: `m${i}`, title: 'T' }));
    const got = returnedBy('list_meetings', { meetings });
    expect(got.returned).toHaveLength(100);
    expect(got.counts.meetings).toBe(150);
  });

  it('keeps only the arguments a tool read, and a served tool by name', () => {
    expect(
      keptArguments({ a: 'x', b: [1, 2], c: { d: 1 }, z: 1 }, new Set(['a', 'b', 'c']))
    ).toEqual({ a: 'x', b: [1, 2], c: '[object]' });
    expect(toolColumn('get_meeting')).toBe('get_meeting');
    expect(toolColumn('nope')).toBe('unknown');
  });
});

describe('a search with many hits in one meeting', () => {
  it('names the first 20 lines and keeps the true count', () => {
    const hits = Array.from({ length: 28 }, (_, i) => ({
      meeting_id: 'a',
      title: 'Alpha',
      utterance_index: i,
    }));
    const [meeting] = returnedBy('search_transcripts', { hits }).returned;
    expect(meeting!.utterances).toHaveLength(20);
    expect(meeting!.hits).toBe(28);
  });
});
