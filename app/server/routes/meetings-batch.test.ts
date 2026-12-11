import * as crypto from 'crypto';

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { blobAad, open, seal } from '../crypto/seal';
import { createHarness, type Harness } from '../test-support/harness';
import { createOwner, VaultClient, writeSetupCode, type Owner } from '../test-support/vault-client';

vi.mock('../logger');

// POST /api/v1/meetings/blobs (web library design §2): many meetings' small
// blobs in one request, as stored ciphertext.

let h: Harness;
let client: VaultClient;
let owner: Owner;
// Sorted, so paging order is known.
const ids = Array.from({ length: 3 }, () => crypto.randomUUID()).sort();

const sealed = (meetingId: string, kind: string, revision: number, text: string) =>
  seal(owner.libraryKey, Buffer.from(text), blobAad(owner.libraryId, meetingId, kind, revision));

const put = (meetingId: string, kind: string, text: string) =>
  client.putMeetingBlob({
    token: owner.deviceToken,
    meetingId,
    kind,
    bytes: sealed(meetingId, kind, 1, text),
    ifMatch: null,
  });

beforeAll(async () => {
  h = await createHarness();
  client = new VaultClient(h.app);
  writeSetupCode(h.dataDir, 'test-setup-code');
  owner = await createOwner(client, { setupCode: 'test-setup-code' });
  for (const [i, id] of ids.entries()) {
    expect((await put(id, 'manifest', `{"title":"Meeting ${i}"}`)).status).toBe(201);
    expect((await put(id, 'transcript', '{"utterances":[]}')).status).toBe(201);
  }
  expect((await put(ids[0]!, 'summary', '{"text":"Short"}')).status).toBe(201);
}, 60_000);
afterAll(async () => {
  await h.close();
});

const batch = (body: unknown, token = owner.deviceToken) =>
  request(h.app)
    .post('/api/v1/meetings/blobs')
    .set('Authorization', `Bearer ${token}`)
    .send(body as object);

type Entry = { id: string; blobs: Array<{ kind: string; revision: number; data: string }> };

describe('POST /api/v1/meetings/blobs', () => {
  it('returns the asked kinds as ciphertext that opens to what the Mac sealed', async () => {
    const res = await batch({ kinds: ['manifest', 'summary'] });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const meetings = res.body.meetings as Entry[];
    expect(meetings.map((m) => m.id)).toEqual(ids);
    expect(meetings[0]!.blobs.map((b) => b.kind)).toEqual(['manifest', 'summary']);
    expect(meetings[1]!.blobs.map((b) => b.kind)).toEqual(['manifest']);
    const manifest = meetings[1]!.blobs[0]!;
    const plain = open(
      owner.libraryKey,
      Buffer.from(manifest.data, 'base64'),
      blobAad(owner.libraryId, ids[1]!, 'manifest', manifest.revision)
    );
    expect(plain.toString()).toBe('{"title":"Meeting 1"}');
    expect(res.body.nextAfter).toBeNull();
  });

  it('never serves a transcript or audio', async () => {
    expect((await batch({ kinds: ['transcript'] })).status).toBe(400);
    expect((await batch({ kinds: ['audio-mic'] })).status).toBe(400);
  });

  it('pages in id order', async () => {
    const first = await batch({ kinds: ['manifest'], limit: 2 });
    expect((first.body.meetings as Entry[]).map((m) => m.id)).toEqual(ids.slice(0, 2));
    expect(first.body.nextAfter).toBe(ids[1]);
    const second = await batch({ kinds: ['manifest'], limit: 2, after: first.body.nextAfter });
    expect((second.body.meetings as Entry[]).map((m) => m.id)).toEqual([ids[2]]);
    expect(second.body.nextAfter).toBeNull();
  });

  it('reads just the live meetings named by ids, unpaged', async () => {
    const res = await batch({ kinds: ['summary'], ids: [ids[2], ids[0], crypto.randomUUID()] });
    expect(res.status).toBe(200);
    const meetings = res.body.meetings as Entry[];
    expect(meetings.map((m) => m.id)).toEqual([ids[0], ids[2]]);
    expect(meetings[0]!.blobs.map((b) => b.kind)).toEqual(['summary']);
    expect(meetings[1]!.blobs).toEqual([]);
    expect(res.body.nextAfter).toBeNull();
  });

  it('refuses ids alongside paging, and a malformed or empty id list', async () => {
    expect((await batch({ kinds: ['manifest'], ids: [ids[0]], after: ids[0] })).status).toBe(400);
    expect((await batch({ kinds: ['manifest'], ids: [ids[0]], limit: 1 })).status).toBe(400);
    expect((await batch({ kinds: ['manifest'], ids: ['nope'] })).status).toBe(400);
    expect((await batch({ kinds: ['manifest'], ids: [] })).status).toBe(400);
  });

  it('answers a signed-in browser too', async () => {
    const browser = new VaultClient(h.app);
    await browser.login({ password: owner.password, secretKey: owner.secretKey });
    expect((await batch({ kinds: ['manifest'] }, browser.asSession())).status).toBe(200);
  });

  it('refuses no token and a malformed body', async () => {
    const res = await request(h.app)
      .post('/api/v1/meetings/blobs')
      .send({ kinds: ['manifest'] });
    expect(res.status).toBe(401);
    expect((await batch({ kinds: [] })).status).toBe(400);
    expect((await batch({ kinds: ['manifest'], after: 'nope' })).status).toBe(400);
    expect((await batch({ kinds: ['manifest'], limit: 201 })).status).toBe(400);
  });

  it('leaves out a deleted meeting', async () => {
    const del = await request(h.app)
      .delete(`/api/v1/meetings/${ids[2]}`)
      .set('Authorization', `Bearer ${owner.deviceToken}`);
    expect(del.status).toBe(204);
    const res = await batch({ kinds: ['manifest'] });
    expect((res.body.meetings as Entry[]).map((m) => m.id)).toEqual(ids.slice(0, 2));
    expect((await batch({ kinds: ['manifest'], ids: [ids[2]] })).body.meetings).toEqual([]);
  });
});
